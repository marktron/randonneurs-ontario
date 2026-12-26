/**
 * A stored track check as the admin screens read it: the row shape, and the
 * pure rules for how it is shown. No I/O, safe in client components.
 * See docs/finish-validator.md, "How results get checked".
 */
import type { ValidationResult } from './types'

export type TrackCheckVerdict = 'validated' | 'review' | 'unreadable' | 'unavailable'

/** What the file said about itself, kept beside the engine's result. */
export interface TrackMeta {
  format: string
  name: string | null
  creator: string | null
  warnings: string[]
}

/**
 * What a ride was judged against, kept in the report so that a later change
 * to the event (its start, its controls, its route) can be seen.
 */
export interface CheckBasis {
  /** The start of the rider's clock, epoch ms. */
  startAt: number
  /** How many controls were saved on the event; 0 when they were read live or there were none. */
  savedControls: number
  /** `sourceRefFor` of the event's route, e.g. `route:4711`. */
  routeRef: string | null
}

/** The same facts about the event as it is now, read from the database only. */
export interface EventNow {
  /** Null when the event no longer has a usable start. */
  startAt: number | null
  savedControls: number
  /** The latest `created_at` / `updated_at` of the event's controls, ISO; null with none. */
  controlsChangedAt: string | null
  routeRef: string | null
}

/** `result_track_checks.report`: the engine's whole result, or only a reason when no check ran. */
export type StoredTrackReport =
  (ValidationResult & { track?: TrackMeta; basis?: CheckBasis }) | { reason: string }

export interface ResultTrackCheck {
  resultId: string
  verdict: TrackCheckVerdict
  summary: string
  elapsedMinutes: number | null
  report: StoredTrackReport
  source: 'file' | 'link'
  /** The `gpx_file_path` or `gpx_url` that was checked. */
  trackRef: string | null
  routeSource: string | null
  validatorVersion: string
  checkedAt: string
  /**
   * Set by the admin loader: the event's start, controls or route are not
   * what this check judged the ride against (`eventChangedSince`).
   */
  eventChanged?: boolean
}

/** A `result_track_checks` row as the database returns it. */
export interface ResultTrackCheckRow {
  result_id: string
  verdict: string
  summary: string
  elapsed_minutes: number | null
  report: unknown
  source: string
  track_ref: string | null
  route_source: string | null
  validator_version: string
  checked_at: string
}

export function toResultTrackCheck(row: ResultTrackCheckRow): ResultTrackCheck {
  return {
    resultId: row.result_id,
    verdict: row.verdict as TrackCheckVerdict,
    summary: row.summary,
    elapsedMinutes: row.elapsed_minutes,
    report: (row.report ?? { reason: row.summary }) as StoredTrackReport,
    source: row.source === 'link' ? 'link' : 'file',
    trackRef: row.track_ref,
    routeSource: row.route_source,
    validatorVersion: row.validator_version,
    checkedAt: row.checked_at,
  }
}

/** True when the report is the engine's result and not only a reason. */
export function isValidationReport(
  report: StoredTrackReport
): report is ValidationResult & { track?: TrackMeta } {
  return Array.isArray((report as ValidationResult).passages)
}

/** The track a result carries now: the uploaded file first, else the pasted link. */
export function trackRefOf(result: {
  gpx_file_path: string | null
  gpx_url: string | null
}): string | null {
  return result.gpx_file_path || result.gpx_url || null
}

/** A check is stale once the rider has replaced the track it was run on. */
export function isTrackCheckStale(check: ResultTrackCheck, currentRef: string | null): boolean {
  return (check.trackRef ?? null) !== (currentRef ?? null)
}

/**
 * True when the event is no longer what the check judged the ride against:
 * the start of the clock moved, the controls were edited, added or removed,
 * or another route was linked. A verdict from before such a change says
 * nothing about the ride as the event now stands. Checks that stored no
 * basis (they never ran) are left alone: their reason already says what to do.
 */
export function eventChangedSince(check: ResultTrackCheck, now: EventNow): boolean {
  const basis = isValidationReport(check.report) ? check.report.basis : undefined
  if (!basis) return false
  if (basis.startAt !== now.startAt) return true
  if ((basis.routeRef ?? null) !== (now.routeRef ?? null)) return true
  if (basis.savedControls !== now.savedControls) return true
  if (now.controlsChangedAt) {
    const changed = new Date(now.controlsChangedAt).getTime()
    const checked = new Date(check.checkedAt).getTime()
    if (Number.isFinite(changed) && Number.isFinite(checked) && changed > checked) return true
  }
  return false
}

/** "10:26" from 626 minutes. */
export function formatElapsed(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

export type TrackCheckTone = 'ok' | 'attention' | 'muted' | 'stale'

export interface TrackCheckPill {
  tone: TrackCheckTone
  /** Short text on the pill. Carries the meaning without the colour. */
  label: string
}

/** How a check appears in the results list. */
export function describeTrackCheck(
  check: ResultTrackCheck,
  currentRef: string | null
): TrackCheckPill {
  if (isTrackCheckStale(check, currentRef)) {
    return { tone: 'stale', label: 'Track changed, check again' }
  }
  if (check.eventChanged) {
    return { tone: 'stale', label: 'Event changed, check again' }
  }
  if (check.verdict === 'validated') {
    return {
      tone: 'ok',
      label:
        check.elapsedMinutes != null
          ? `Track OK ${formatElapsed(check.elapsedMinutes)}`
          : 'Track OK',
    }
  }
  if (check.verdict === 'review') {
    const blockers = isValidationReport(check.report)
      ? check.report.exceptions.filter((e) => e.severity === 'blocker').length
      : 0
    return {
      tone: 'attention',
      label:
        blockers > 0
          ? `Check: ${blockers} ${blockers === 1 ? 'exception' : 'exceptions'}`
          : 'Check',
    }
  }
  if (check.verdict === 'unreadable') return { tone: 'muted', label: 'Unreadable' }
  return { tone: 'muted', label: 'No track data' }
}

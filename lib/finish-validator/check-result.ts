/**
 * Runs the finish validator on the track a rider submitted with a result and
 * stores the outcome in `result_track_checks`. Server only.
 *
 * The outcome is advice for the organizer. This module never writes to
 * `results`: see AUTO_FINALIZE_VALIDATED_RESULTS below and
 * docs/finish-validator.md, "How results get checked".
 */
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { parseFinishTimeToMinutes } from '@/lib/utils'
import { parseTrackFile } from './parse-track'
import { fetchTrackFromLink } from './track-link'
import { loadRideSpecForEvent } from './ride-spec'
import { validateRide, VALIDATOR_VERSION } from './validate'
import {
  toResultTrackCheck,
  type ResultTrackCheck,
  type ResultTrackCheckRow,
  type StoredTrackReport,
  type TrackCheckVerdict,
} from './track-check'
import type { ParsedTrack } from './types'
import type { Json } from '@/types/supabase'

/**
 * Whether a 'validated' verdict may make a result final without a person.
 *
 * OFF, and nothing reads it yet: that is a club decision that has not been
 * made. Today a check only informs the organizer, who still sets the status
 * and time. If the club decides a clean ride may be final by itself, this is
 * the switch to build that behind; until then `checkResultTrack` must not
 * touch `results.status` or `results.finish_time`.
 */
export const AUTO_FINALIZE_VALIDATED_RESULTS = false

export const RIDER_SUBMISSIONS_BUCKET = 'rider-submissions'

export type CheckResultOutcome =
  | { ok: true; check: ResultTrackCheck }
  | {
      ok: false
      /** `no_track`: the result has no file and no link, so any old check was removed. */
      reason: 'result_not_found' | 'no_track' | 'store_failed'
      message: string
    }

interface ResultRow {
  id: string
  event_id: string
  rider_id: string
  finish_time: string | null
  gpx_file_path: string | null
  gpx_url: string | null
}

interface CheckToStore {
  verdict: TrackCheckVerdict
  summary: string
  elapsedMinutes: number | null
  report: StoredTrackReport
  routeSource: string | null
}

const notRun = (verdict: 'unreadable' | 'unavailable', reason: string): CheckToStore => ({
  verdict,
  summary: reason,
  elapsedMinutes: null,
  report: { reason },
  routeSource: null,
})

async function readUploadedTrack(
  path: string
): Promise<{ ok: true; track: ParsedTrack } | { ok: false; check: CheckToStore }> {
  const { data, error } = await getSupabaseAdmin()
    .storage.from(RIDER_SUBMISSIONS_BUCKET)
    .download(path)
  if (error || !data) {
    return {
      ok: false,
      check: notRun(
        'unavailable',
        'The file the rider uploaded could not be opened from storage. Check again, and if it still fails ask the rider to upload it again.'
      ),
    }
  }
  try {
    const bytes = new Uint8Array(await data.arrayBuffer())
    return { ok: true, track: parseTrackFile(bytes, path) }
  } catch (err) {
    // parseTrackFile throws plain sentences meant for the person reading them.
    const said = err instanceof Error && err.message ? err.message : ''
    return {
      ok: false,
      check: notRun(
        'unreadable',
        said || 'The file the rider uploaded could not be read as a ride recording.'
      ),
    }
  }
}

async function runCheck(
  result: ResultRow
): Promise<{ source: 'file' | 'link'; check: CheckToStore }> {
  const source: 'file' | 'link' = result.gpx_file_path ? 'file' : 'link'

  let track: ParsedTrack
  if (result.gpx_file_path) {
    const read = await readUploadedTrack(result.gpx_file_path)
    if (!read.ok) return { source, check: read.check }
    track = read.track
  } else {
    const fetched = await fetchTrackFromLink(result.gpx_url as string)
    if (!fetched.ok) return { source, check: notRun('unavailable', fetched.reason) }
    track = fetched.track
  }

  const ride = await loadRideSpecForEvent(result.event_id, {
    submittedElapsedMin: parseFinishTimeToMinutes(result.finish_time),
    riderId: result.rider_id,
  })
  if (!ride.ok) return { source, check: notRun('unavailable', ride.reason) }

  try {
    const validation = validateRide(track, ride.spec)
    return {
      source,
      check: {
        verdict: validation.verdict,
        summary: validation.summary,
        elapsedMinutes:
          validation.elapsedMin != null && validation.elapsedMin >= 0
            ? Math.round(validation.elapsedMin)
            : null,
        report: {
          ...validation,
          track: {
            format: track.format,
            name: track.name,
            creator: track.creator,
            warnings: track.warnings,
          },
          // What the ride was judged against: see `eventChangedSince`.
          basis: {
            startAt: ride.spec.startAt,
            savedControls: ride.controlsSource === 'event_controls' ? ride.spec.controls.length : 0,
            routeRef: ride.routeRef,
          },
        },
        routeSource: ride.routeSource,
      },
    }
  } catch (err) {
    logError(err, { operation: 'checkResultTrack.validate', context: { resultId: result.id } })
    return {
      source,
      check: notRun(
        'unavailable',
        'The check stopped on an unexpected error, so this ride needs a person. Check again later.'
      ),
    }
  }
}

/**
 * Check the track of one result and store the outcome, replacing any earlier
 * check. The uploaded file is used when there is one, else the pasted link.
 *
 * Every way the check can fail to run is stored as an 'unavailable' or
 * 'unreadable' row with a plain reason, so the organizer sees why. A result
 * with no track at all has its old check removed. Never throws, and never
 * changes the result itself.
 */
export async function checkResultTrack(resultId: string): Promise<CheckResultOutcome> {
  try {
    const supabase = getSupabaseAdmin()
    const { data, error } = await supabase
      .from('results')
      .select('id, event_id, rider_id, finish_time, gpx_file_path, gpx_url')
      .eq('id', resultId)
      .single()
    if (error || !data) {
      return { ok: false, reason: 'result_not_found', message: 'Result not found' }
    }
    const result = data as unknown as ResultRow

    if (!result.gpx_file_path && !result.gpx_url) {
      await supabase.from('result_track_checks').delete().eq('result_id', resultId)
      return {
        ok: false,
        reason: 'no_track',
        message: 'This result has no GPS file or link to check.',
      }
    }

    const { source, check } = await runCheck(result)

    const { data: stored, error: storeError } = await supabase
      .from('result_track_checks')
      .upsert(
        {
          result_id: resultId,
          verdict: check.verdict,
          summary: check.summary,
          elapsed_minutes: check.elapsedMinutes,
          report: check.report as unknown as Json,
          source,
          track_ref: result.gpx_file_path || result.gpx_url,
          route_source: check.routeSource,
          validator_version: VALIDATOR_VERSION,
          checked_at: new Date().toISOString(),
        },
        { onConflict: 'result_id' }
      )
      .select(
        'result_id, verdict, summary, elapsed_minutes, report, source, track_ref, route_source, validator_version, checked_at'
      )
      .single()
    if (storeError || !stored) {
      logError(storeError ?? new Error('No row returned'), {
        operation: 'checkResultTrack.store',
        context: { resultId },
      })
      return { ok: false, reason: 'store_failed', message: 'The check could not be saved.' }
    }
    return { ok: true, check: toResultTrackCheck(stored as unknown as ResultTrackCheckRow) }
  } catch (err) {
    logError(err, { operation: 'checkResultTrack', context: { resultId } })
    return { ok: false, reason: 'store_failed', message: 'The check could not be run.' }
  }
}

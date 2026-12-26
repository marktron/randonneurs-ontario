/**
 * Scoring the finish validator against organizers' rulings: the status
 * mapping, the confusion table and the three pass marks. Pure: no files, no
 * network. The script that feeds it is scripts/finish-validator/score.ts.
 * See docs/finish-validator-scoring.md.
 */
import type { DatasetCheckin, DatasetRide, DatasetRuling, RulingBasis } from './dataset'
import { parseTrackFile } from './parse-track'
import type { ExceptionCode, ValidationResult, ValidatorOptions } from './types'
import { validateRide } from './validate'

/** The proposed floor for pass mark 3: 8 in 10 approved rides clear with no human. */
export const CLEAR_RATE_FLOOR = 0.8

export type OrganizerClass =
  /** Final status `finished`: the organizer accepted the ride. */
  | 'approved'
  /** Final status `dnf`, `otl` or `dq`: the ride is not a finish. Validating it is a false validation. */
  | 'refused'
  /** `dns`: nobody claims a ride happened. Left out of the score. */
  | 'not_a_claim'
  /** `pending`, or a rider's own entry no organizer has ruled on yet. Left out of the score. */
  | 'not_final'

/**
 * How a refused ride came to be refused, as far as the row can say.
 * 'organizer': `otl` or `dq` (a rider cannot set those), or a `dnf` an organizer wrote.
 * 'rider_dnf': a `dnf` the rider reported and no organizer changed.
 */
export type RefusedKind = 'organizer' | 'rider_dnf'

export interface RulingClass {
  organizer: OrganizerClass
  refusedKind?: RefusedKind
}

/** True when the row is the organizer's last word. */
export function rulingIsFinal(
  ruling: Pick<DatasetRuling, 'organizerEdited' | 'eventSubmitted'>
): boolean {
  return ruling.organizerEdited || ruling.eventSubmitted
}

/** The status mapping. Documented in docs/finish-validator-scoring.md; change both together. */
export function classifyRuling(ruling: DatasetRuling): RulingClass {
  const status = (ruling.status || 'pending').toLowerCase()
  if (status === 'dns') return { organizer: 'not_a_claim' }
  if (status === 'pending') return { organizer: 'not_final' }
  if (status === 'otl' || status === 'dq') return { organizer: 'refused', refusedKind: 'organizer' }
  if (!rulingIsFinal(ruling)) return { organizer: 'not_final' }
  if (status === 'finished') return { organizer: 'approved' }
  if (status === 'dnf') {
    return { organizer: 'refused', refusedKind: ruling.organizerEdited ? 'organizer' : 'rider_dnf' }
  }
  // A status this code does not know is never counted as approved.
  return { organizer: 'refused', refusedKind: 'organizer' }
}

/** The columns of `results` (and of its event) that say whose word a row is. */
export interface ResultOwnershipRow {
  status: string | null
  submitted_at: string | null
  prefilled_at: string | null
  organizer_edited_at: string | null
  /** `events.status === 'submitted'`. */
  eventSubmitted: boolean
  /** An admin 'update' of this result in the audit log, later than the rider's submission. */
  auditedAfterSubmission: boolean
}

/**
 * Whose word a `results` row is. `organizer_edited_at` only exists since
 * 2026-12-23, so older rows are read from the other markers: a row the rider
 * never submitted and the card never pre-filled was typed by an organizer
 * (the same rule as `riderMaySubmit` in lib/actions/rider-results.ts), and an
 * audit-log update after the rider's submission is an organizer's edit.
 */
export function rulingOwnership(row: ResultOwnershipRow): {
  organizerEdited: boolean
  riderSubmitted: boolean
  basis: RulingBasis
} {
  const status = row.status ?? 'pending'
  const riderSubmitted = !!row.submitted_at
  let basis: RulingBasis = 'none'
  if (status !== 'pending') {
    if (row.organizer_edited_at) basis = 'organizer_stamp'
    else if (!row.submitted_at && !row.prefilled_at) basis = 'organizer_entered'
    else if (row.auditedAfterSubmission) basis = 'audit_log'
  }
  const organizerEdited = basis !== 'none'
  if (!organizerEdited && row.eventSubmitted) basis = 'event_submitted'
  return { organizerEdited, riderSubmitted, basis }
}

/** What the validator did with a ride. 'unavailable': there was no file or no route to check against. */
export type ValidatorOutcome = 'validated' | 'review' | 'unreadable' | 'unavailable'

export const OUTCOMES: ValidatorOutcome[] = ['validated', 'review', 'unreadable', 'unavailable']

/** One ride after the validator ran, reduced to what the totals need. No ride detail. */
export interface RideOutcome {
  rideId: string
  organizer: OrganizerClass
  refusedKind?: RefusedKind
  outcome: ValidatorOutcome
  /** Blocker and note codes of the verdict (or 'file_rejected' / 'no_track' / 'no_route'). */
  exceptions: { code: ExceptionCode | string; severity: 'blocker' | 'note' }[]
  /** Seconds spent reading the file and validating. Null when nothing ran. */
  seconds: number | null
  /** Minutes between each digital check-in and the stay the validator saw at that control. */
  checkinDiffsMin: number[]
  /** Validator's elapsed time minus the organizer's finish time, minutes. Null when either is missing. */
  elapsedDiffMin: number | null
}

/**
 * How far a check-in is from the time the track shows the rider at that
 * control: 0 when it falls inside the stay (arrival to departure), otherwise
 * minutes to the nearer end. A rider checks in some time during the stop, so
 * the stay, not one instant, is what the check-in can confirm.
 */
export function checkinDiffsMin(
  result: ValidationResult,
  checkins: DatasetCheckin[] | undefined
): number[] {
  const out: number[] = []
  // A check-in names its control by its place in `spec.controls`. The report
  // is in ride order and may have a start or finish the spec did not list,
  // so go by each passage's `sourceIndex`. Reports from before passages
  // carried one are read by position, as they were written.
  const bySource = result.passages.some((p) => p.sourceIndex !== undefined)
  for (const c of checkins ?? []) {
    const p = bySource
      ? result.passages.find((q) => q.sourceIndex === c.controlIndex)
      : result.passages[c.controlIndex]
    if (!p) continue
    const from = p.arrivedAt ?? p.passageAt
    const to = p.departedAt ?? p.passageAt
    if (from == null || to == null) continue
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)
    const ms = c.at < lo ? lo - c.at : c.at > hi ? c.at - hi : 0
    out.push(ms / 60_000)
  }
  return out
}

/** Elapsed "H:MM" / "HHH:MM" to minutes. Kept here too so this module needs nothing from Node. */
function elapsedMin(text: string | null): number | null {
  const m = text ? /^\s*(\d{1,3}):([0-5]\d)(?::([0-5]\d))?\s*$/.exec(text) : null
  return m ? Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0) : null
}

export interface RideRun {
  outcome: RideOutcome
  /** The full verdict, when the validator ran. Ride detail: never printed for a held-out ride. */
  result: ValidationResult | null
  /** Why nothing ran, or why the file was rejected. */
  reason: string | null
}

/**
 * Runs the validator on one dataset ride exactly as the app would: read the
 * file as submitted, then validate against the stored route and controls.
 * `bytes` is the ride's track file, null when the dataset has none.
 */
export function runRide(
  ride: DatasetRide,
  bytes: Uint8Array | null,
  options: Partial<ValidatorOptions> = {}
): RideRun {
  const { organizer, refusedKind } = classifyRuling(ride.ruling)
  const base = {
    rideId: ride.rideId,
    organizer,
    refusedKind,
    checkinDiffsMin: [],
    elapsedDiffMin: null,
  }
  const unavailable = (code: string, reason: string): RideRun => ({
    outcome: {
      ...base,
      outcome: 'unavailable',
      exceptions: [{ code, severity: 'blocker' }],
      seconds: null,
    },
    result: null,
    reason,
  })
  if (!ride.spec)
    return unavailable('no_route', ride.specError ?? 'No route could be built for this ride.')
  if (!bytes)
    return unavailable(
      'no_track',
      ride.track.unavailableReason ?? 'The track file is not in the dataset.'
    )

  const started = performance.now()
  let result: ValidationResult
  try {
    const track = parseTrackFile(bytes, ride.track.file ?? undefined)
    const spec =
      ride.spec.submittedElapsedMin === undefined
        ? { ...ride.spec, submittedElapsedMin: ride.submittedElapsedMin }
        : ride.spec
    result = validateRide(track, spec, options)
  } catch (err) {
    return {
      outcome: {
        ...base,
        outcome: 'unreadable',
        exceptions: [{ code: 'file_rejected', severity: 'blocker' }],
        seconds: (performance.now() - started) / 1000,
      },
      result: null,
      reason: err instanceof Error ? err.message : String(err),
    }
  }
  const seconds = (performance.now() - started) / 1000
  const organizerMin = elapsedMin(ride.ruling.finishTime)
  return {
    outcome: {
      ...base,
      outcome: result.verdict,
      exceptions: result.exceptions.map((e) => ({ code: e.code, severity: e.severity })),
      seconds,
      checkinDiffsMin: checkinDiffsMin(result, ride.checkins),
      elapsedDiffMin:
        result.elapsedMin != null && organizerMin != null ? result.elapsedMin - organizerMin : null,
    },
    result,
    reason: null,
  }
}

export interface ConfusionRow {
  validated: number
  review: number
  unreadable: number
  unavailable: number
  total: number
}

export interface Spread {
  n: number
  median: number | null
  worst: number | null
}

export interface ScoreTotals {
  rides: number
  table: Record<OrganizerClass, ConfusionRow>
  /** Refused rides by how they were refused, and how many of each the validator passed. */
  refusedKinds: Record<RefusedKind, { total: number; validated: number }>
  falseValidations: number
  approved: number
  approvedUsable: number
  approvedValidated: number
  /** validated ÷ all approved rides. Null with no approved ride. */
  clearRateAll: number | null
  /** validated ÷ approved rides that had a file and a route to check. */
  clearRateUsable: number | null
  /** Rides needing a person among approved + refused, i.e. the organizer's review queue. */
  exceptionsRides: number
  /** Blocker codes over approved + refused rides: [code, rides carrying it], most common first. */
  blockerCodes: [string, number][]
  /** The same, counted only on approved rides: each one cost an organizer a look at a good ride. */
  blockerCodesOnApproved: [string, number][]
  noteCodes: [string, number][]
  checkins: Spread & {
    ridesWithCheckins: number
    within2: number
    within5: number
    within10: number
  }
  elapsed: Spread & { within2: number; within5: number; within10: number }
  seconds: Spread
  passMarks: {
    noFalseValidations: 'PASS' | 'FAIL'
    /** False when the set has no refused ride: the pass is then empty. */
    noFalseValidationsTested: boolean
    clearRate: 'PASS' | 'FAIL' | 'NO DATA'
  }
}

function emptyRow(): ConfusionRow {
  return { validated: 0, review: 0, unreadable: 0, unavailable: 0, total: 0 }
}

function spread(values: number[]): Spread {
  if (values.length === 0) return { n: 0, median: null, worst: null }
  const sorted = values.map(Math.abs).sort((a, b) => a - b)
  const mid = sorted.length >> 1
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return { n: sorted.length, median, worst: sorted[sorted.length - 1] }
}

function countCodes(map: Map<string, number>): [string, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

export function scoreRides(
  outcomes: RideOutcome[],
  clearRateFloor = CLEAR_RATE_FLOOR
): ScoreTotals {
  const table: Record<OrganizerClass, ConfusionRow> = {
    approved: emptyRow(),
    refused: emptyRow(),
    not_a_claim: emptyRow(),
    not_final: emptyRow(),
  }
  const refusedKinds: ScoreTotals['refusedKinds'] = {
    organizer: { total: 0, validated: 0 },
    rider_dnf: { total: 0, validated: 0 },
  }
  const blockers = new Map<string, number>()
  const blockersOnApproved = new Map<string, number>()
  const notes = new Map<string, number>()
  const checkinDiffs: number[] = []
  const elapsedDiffs: number[] = []
  const seconds: number[] = []
  let ridesWithCheckins = 0
  let exceptionsRides = 0

  for (const o of outcomes) {
    const row = table[o.organizer]
    row[o.outcome]++
    row.total++
    if (o.seconds != null) seconds.push(o.seconds)
    if (o.organizer !== 'approved' && o.organizer !== 'refused') continue

    if (o.organizer === 'refused') {
      const kind = refusedKinds[o.refusedKind ?? 'organizer']
      kind.total++
      if (o.outcome === 'validated') kind.validated++
    }
    if (o.outcome !== 'validated') exceptionsRides++
    // Count each code once per ride: the question is how many rides it sends to a person.
    const seen = new Set<string>()
    for (const e of o.exceptions) {
      const key = `${e.severity}:${e.code}`
      if (seen.has(key)) continue
      seen.add(key)
      if (e.severity === 'blocker') {
        blockers.set(e.code, (blockers.get(e.code) ?? 0) + 1)
        if (o.organizer === 'approved') {
          blockersOnApproved.set(e.code, (blockersOnApproved.get(e.code) ?? 0) + 1)
        }
      } else {
        notes.set(e.code, (notes.get(e.code) ?? 0) + 1)
      }
    }
    if (o.checkinDiffsMin.length) {
      ridesWithCheckins++
      checkinDiffs.push(...o.checkinDiffsMin)
    }
    if (o.organizer === 'approved' && o.elapsedDiffMin != null) elapsedDiffs.push(o.elapsedDiffMin)
  }

  const within = (values: number[], min: number) => values.filter((v) => Math.abs(v) <= min).length
  const approved = table.approved.total
  const approvedUsable = approved - table.approved.unavailable
  const approvedValidated = table.approved.validated
  const falseValidations = table.refused.validated
  const clearRateAll = approved ? approvedValidated / approved : null
  const clearRateUsable = approvedUsable ? approvedValidated / approvedUsable : null

  return {
    rides: outcomes.length,
    table,
    refusedKinds,
    falseValidations,
    approved,
    approvedUsable,
    approvedValidated,
    clearRateAll,
    clearRateUsable,
    exceptionsRides,
    blockerCodes: countCodes(blockers),
    blockerCodesOnApproved: countCodes(blockersOnApproved),
    noteCodes: countCodes(notes),
    checkins: {
      ...spread(checkinDiffs),
      ridesWithCheckins,
      within2: within(checkinDiffs, 2),
      within5: within(checkinDiffs, 5),
      within10: within(checkinDiffs, 10),
    },
    elapsed: {
      ...spread(elapsedDiffs),
      within2: within(elapsedDiffs, 2),
      within5: within(elapsedDiffs, 5),
      within10: within(elapsedDiffs, 10),
    },
    seconds: spread(seconds),
    passMarks: {
      noFalseValidations: falseValidations === 0 ? 'PASS' : 'FAIL',
      noFalseValidationsTested: table.refused.total > 0,
      clearRate:
        clearRateAll == null ? 'NO DATA' : clearRateAll >= clearRateFloor ? 'PASS' : 'FAIL',
    },
  }
}

export interface TotalsHeader {
  kind: 'real' | 'synthetic'
  split: 'dev' | 'heldout'
  season: number | null
  validatorVersion: string
  /** Names of the options changed from the defaults, e.g. "corridorM=200". Empty: defaults. */
  optionOverrides: string[]
}

const pct = (v: number | null) => (v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`)
const num = (v: number | null, digits = 1) => (v == null ? 'n/a' : v.toFixed(digits))

export const SYNTHETIC_BANNER = 'SYNTHETIC DATA: not a score'

/**
 * The totals block: counts and rates only, nothing that identifies a ride.
 * This is the text sent back from a held-out run, verbatim.
 */
export function formatTotals(
  t: ScoreTotals,
  header: TotalsHeader,
  clearRateFloor = CLEAR_RATE_FLOOR
): string {
  const L: string[] = []
  const line = '='.repeat(72)
  L.push(line)
  if (header.kind === 'synthetic') {
    L.push(`*** ${SYNTHETIC_BANNER} ***`)
    L.push('*** These rides are invented. They find bugs; they measure nothing. ***')
    L.push(line)
  }
  L.push('FINISH VALIDATOR SCORE (totals only)')
  L.push(
    `data: ${header.kind}, split ${header.split}, season ${header.season ?? 'n/a'}, ${t.rides} rides` +
      `   validator ${header.validatorVersion}`
  )
  L.push(
    `options: ${header.optionOverrides.length ? header.optionOverrides.join(', ') : 'defaults'}`
  )
  L.push('')
  L.push('Organizer ruling x validator verdict')
  const cols = ['validated', 'review', 'unreadable', 'unavailable', 'total'] as const
  const pad = (s: string | number, w: number) => String(s).padStart(w)
  L.push(`${'organizer'.padEnd(22)}${cols.map((c) => pad(c, 12)).join('')}`)
  const rows: [OrganizerClass, string][] = [
    ['approved', 'approved (finished)'],
    ['refused', 'refused (dnf/otl/dq)'],
  ]
  for (const [key, label] of rows) {
    L.push(`${label.padEnd(22)}${cols.map((c) => pad(t.table[key][c], 12)).join('')}`)
  }
  L.push(
    `left out of the score: ${t.table.not_a_claim.total} dns (not a claim), ` +
      `${t.table.not_final.total} with no final ruling ` +
      `(of which the validator validated ${t.table.not_a_claim.validated + t.table.not_final.validated})`
  )
  L.push(
    `refused rides: ${t.refusedKinds.organizer.total} by an organizer (otl, dq, or a dnf the organizer wrote), ` +
      `${t.refusedKinds.rider_dnf.total} dnf reported by the rider`
  )
  L.push('')
  L.push('Pass marks')
  const fv = t.passMarks.noFalseValidations
  L.push(
    `1. Zero false validations: ${fv}  (${t.falseValidations} of ${t.table.refused.total} refused rides validated` +
      (t.falseValidations
        ? `: ${t.refusedKinds.organizer.validated} refused by an organizer, ${t.refusedKinds.rider_dnf.validated} rider dnf)`
        : ')')
  )
  if (!t.passMarks.noFalseValidationsTested) {
    L.push('   WARNING: this set has no refused ride, so pass mark 1 was not tested here.')
  }
  L.push(
    `2. Every exception has a true reason: NOT MACHINE-SCORED. ${t.exceptionsRides} rides need a person; ` +
      `sample them by code below.`
  )
  L.push(
    `3. At least ${Math.round(clearRateFloor * 100)}% of approved rides clear with no human: ${t.passMarks.clearRate}  ` +
      `(${t.approvedValidated} of ${t.approved} approved = ${pct(t.clearRateAll)})`
  )
  L.push(
    `   of approved rides with a usable track and route: ${t.approvedValidated} of ${t.approvedUsable} = ${pct(t.clearRateUsable)}`
  )
  L.push('')
  const codeBlock = (title: string, codes: [string, number][]) => {
    L.push(title)
    if (codes.length === 0) L.push('  (none)')
    for (const [code, n] of codes) L.push(`  ${code.padEnd(30)}${pad(n, 6)}`)
  }
  codeBlock('Blocking exceptions, rides carrying each code (approved + refused)', t.blockerCodes)
  codeBlock(
    '  of which on organizer-approved rides (a person had to look at a good ride)',
    t.blockerCodesOnApproved
  )
  codeBlock('Notes (do not block), rides carrying each code', t.noteCodes)
  L.push('')
  L.push('Passage times against digital check-ins (minutes outside the stay seen at the control)')
  L.push(
    `  ${t.checkins.n} check-ins on ${t.checkins.ridesWithCheckins} rides: median ${num(t.checkins.median)}, ` +
      `worst ${num(t.checkins.worst)}; within 2 min ${t.checkins.within2}, 5 min ${t.checkins.within5}, 10 min ${t.checkins.within10}`
  )
  L.push("Elapsed time against the organizer's finish time (approved rides, minutes)")
  L.push(
    `  ${t.elapsed.n} rides: within 2 min ${t.elapsed.within2}, 5 min ${t.elapsed.within5}, 10 min ${t.elapsed.within10}; ` +
      `median ${num(t.elapsed.median)}, worst ${num(t.elapsed.worst)}`
  )
  L.push('Time per ride (read the file + validate, seconds)')
  L.push(
    `  ${t.seconds.n} rides: median ${num(t.seconds.median, 2)}, worst ${num(t.seconds.worst, 2)}`
  )
  if (header.kind === 'synthetic') {
    L.push(line)
    L.push(`*** ${SYNTHETIC_BANNER} ***`)
  }
  L.push(line)
  return L.join('\n')
}

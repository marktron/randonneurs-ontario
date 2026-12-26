import { describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import type { DatasetRide, DatasetRuling } from '@/lib/finish-validator/dataset'
import {
  checkinDiffsMin,
  classifyRuling,
  formatTotals,
  rulingOwnership,
  runRide,
  scoreRides,
  SYNTHETIC_BANNER,
  type OrganizerClass,
  type RideOutcome,
  type ValidatorOutcome,
} from '@/lib/finish-validator/scoring'
import { controlsAlong, makeLoopRoute, simulateRide, toGpx } from '@/lib/finish-validator/simulate'
import type { ValidationResult } from '@/lib/finish-validator/types'

const ruling = (over: Partial<DatasetRuling> = {}): DatasetRuling => ({
  status: 'finished',
  finishTime: '09:50',
  organizerEdited: false,
  eventSubmitted: true,
  riderSubmitted: true,
  basis: 'event_submitted',
  ...over,
})

describe('classifyRuling (the status mapping)', () => {
  it('counts a finish as approved only once an organizer or the ACP submission stands behind it', () => {
    expect(classifyRuling(ruling())).toEqual({ organizer: 'approved' })
    expect(classifyRuling(ruling({ eventSubmitted: false, organizerEdited: true }))).toEqual({
      organizer: 'approved',
    })
    expect(
      classifyRuling(ruling({ eventSubmitted: false, organizerEdited: false, basis: 'none' }))
    ).toEqual({
      organizer: 'not_final',
    })
  })

  it('counts otl and dq as refused by an organizer whatever the other markers say', () => {
    for (const status of ['otl', 'dq', 'OTL']) {
      expect(
        classifyRuling(ruling({ status, eventSubmitted: false, organizerEdited: false }))
      ).toEqual({
        organizer: 'refused',
        refusedKind: 'organizer',
      })
    }
  })

  it('tells a dnf the organizer wrote from one the rider reported', () => {
    expect(classifyRuling(ruling({ status: 'dnf', organizerEdited: true }))).toEqual({
      organizer: 'refused',
      refusedKind: 'organizer',
    })
    expect(classifyRuling(ruling({ status: 'dnf' }))).toEqual({
      organizer: 'refused',
      refusedKind: 'rider_dnf',
    })
    expect(classifyRuling(ruling({ status: 'dnf', eventSubmitted: false }))).toEqual({
      organizer: 'not_final',
    })
  })

  it('leaves dns and pending out, and never approves a status it does not know', () => {
    expect(classifyRuling(ruling({ status: 'dns' }))).toEqual({ organizer: 'not_a_claim' })
    expect(classifyRuling(ruling({ status: 'pending' }))).toEqual({ organizer: 'not_final' })
    expect(classifyRuling(ruling({ status: '' }))).toEqual({ organizer: 'not_final' })
    expect(classifyRuling(ruling({ status: 'abandoned' })).organizer).toBe('refused')
  })
})

describe('rulingOwnership', () => {
  const row = {
    status: 'finished',
    submitted_at: '2026-06-01T12:00:00Z',
    prefilled_at: null,
    organizer_edited_at: null,
    eventSubmitted: false,
    auditedAfterSubmission: false,
  }

  it('reads the organizer stamp first', () => {
    expect(rulingOwnership({ ...row, organizer_edited_at: '2026-12-24T00:00:00Z' })).toEqual({
      organizerEdited: true,
      riderSubmitted: true,
      basis: 'organizer_stamp',
    })
  })

  it('treats a row nobody submitted or pre-filled as typed by an organizer', () => {
    expect(rulingOwnership({ ...row, submitted_at: null })).toMatchObject({
      organizerEdited: true,
      riderSubmitted: false,
      basis: 'organizer_entered',
    })
    expect(
      rulingOwnership({ ...row, submitted_at: null, prefilled_at: '2026-06-01T12:00:00Z' })
    ).toMatchObject({
      organizerEdited: false,
      basis: 'none',
    })
  })

  it('falls back to the audit log, then to the ACP submission, then to nothing', () => {
    expect(rulingOwnership({ ...row, auditedAfterSubmission: true })).toMatchObject({
      organizerEdited: true,
      basis: 'audit_log',
    })
    expect(rulingOwnership({ ...row, eventSubmitted: true })).toMatchObject({
      organizerEdited: false,
      basis: 'event_submitted',
    })
    expect(rulingOwnership(row)).toMatchObject({ organizerEdited: false, basis: 'none' })
    expect(rulingOwnership({ ...row, status: 'pending', submitted_at: null })).toMatchObject({
      organizerEdited: false,
      basis: 'none',
    })
  })
})

function outcome(
  organizer: OrganizerClass,
  o: ValidatorOutcome,
  over: Partial<RideOutcome> = {}
): RideOutcome {
  return {
    rideId: `${organizer}-${o}-${Math.random()}`,
    organizer,
    ...(organizer === 'refused' ? { refusedKind: 'organizer' as const } : {}),
    outcome: o,
    exceptions: [],
    seconds: 0.5,
    checkinDiffsMin: [],
    elapsedDiffMin: null,
    ...over,
  }
}

describe('scoreRides', () => {
  it('builds the confusion table and passes both machine-scored marks on a good set', () => {
    const t = scoreRides([
      ...Array.from({ length: 8 }, () => outcome('approved', 'validated', { elapsedDiffMin: -1 })),
      outcome('approved', 'review', {
        exceptions: [{ code: 'route_gap_unrecorded', severity: 'blocker' }],
      }),
      outcome('approved', 'unavailable', {
        seconds: null,
        exceptions: [{ code: 'no_track', severity: 'blocker' }],
      }),
      outcome('refused', 'review', {
        exceptions: [{ code: 'over_time_limit', severity: 'blocker' }],
      }),
      outcome('refused', 'unreadable', { refusedKind: 'rider_dnf' }),
      outcome('not_a_claim', 'validated'),
      outcome('not_final', 'review'),
    ])
    expect(t.table.approved).toEqual({
      validated: 8,
      review: 1,
      unreadable: 0,
      unavailable: 1,
      total: 10,
    })
    expect(t.table.refused).toEqual({
      validated: 0,
      review: 1,
      unreadable: 1,
      unavailable: 0,
      total: 2,
    })
    expect(t.falseValidations).toBe(0)
    expect(t.passMarks).toEqual({
      noFalseValidations: 'PASS',
      noFalseValidationsTested: true,
      clearRate: 'PASS',
    })
    expect(t.clearRateAll).toBeCloseTo(0.8)
    expect(t.clearRateUsable).toBeCloseTo(8 / 9)
    expect(t.exceptionsRides).toBe(4)
    expect(t.blockerCodes).toEqual([
      ['no_track', 1],
      ['over_time_limit', 1],
      ['route_gap_unrecorded', 1],
    ])
    expect(t.blockerCodesOnApproved).toEqual([
      ['no_track', 1],
      ['route_gap_unrecorded', 1],
    ])
    expect(t.refusedKinds).toEqual({
      organizer: { total: 1, validated: 0 },
      rider_dnf: { total: 1, validated: 0 },
    })
    expect(t.elapsed).toMatchObject({ n: 8, within2: 8, median: 1, worst: 1 })
    expect(t.seconds.n).toBe(13)
  })

  it('fails pass mark 1 on a single refused ride that was validated', () => {
    const t = scoreRides([
      ...Array.from({ length: 20 }, () => outcome('approved', 'validated')),
      outcome('refused', 'validated', { refusedKind: 'rider_dnf' }),
    ])
    expect(t.falseValidations).toBe(1)
    expect(t.passMarks.noFalseValidations).toBe('FAIL')
    expect(t.refusedKinds.rider_dnf).toEqual({ total: 1, validated: 1 })
    expect(formatTotals(t, header)).toContain(
      '1. Zero false validations: FAIL  (1 of 1 refused rides validated'
    )
  })

  it('does not count a validated dns or unruled ride as a false validation', () => {
    const t = scoreRides([outcome('not_a_claim', 'validated'), outcome('not_final', 'validated')])
    expect(t.falseValidations).toBe(0)
    expect(t.passMarks).toEqual({
      noFalseValidations: 'PASS',
      noFalseValidationsTested: false,
      clearRate: 'NO DATA',
    })
    expect(formatTotals(t, header)).toContain('no refused ride, so pass mark 1 was not tested')
  })

  it('fails the clear rate below the floor, counting unusable tracks against it', () => {
    const t = scoreRides([
      ...Array.from({ length: 7 }, () => outcome('approved', 'validated')),
      ...Array.from({ length: 3 }, () => outcome('approved', 'unavailable')),
    ])
    expect(t.clearRateAll).toBeCloseTo(0.7)
    expect(t.clearRateUsable).toBe(1)
    expect(t.passMarks.clearRate).toBe('FAIL')
    expect(scoreRides([outcome('approved', 'validated')], 1).passMarks.clearRate).toBe('PASS')
  })

  it('counts a code once per ride and summarises check-in and elapsed agreement', () => {
    const t = scoreRides([
      outcome('approved', 'review', {
        exceptions: [
          { code: 'control_missed', severity: 'blocker' },
          { code: 'control_missed', severity: 'blocker' },
          { code: 'small_gaps', severity: 'note' },
        ],
        checkinDiffsMin: [0, 1, 12],
        elapsedDiffMin: 6,
      }),
      outcome('approved', 'validated', { checkinDiffsMin: [3], elapsedDiffMin: -2 }),
    ])
    expect(t.blockerCodes).toEqual([['control_missed', 1]])
    expect(t.noteCodes).toEqual([['small_gaps', 1]])
    expect(t.checkins).toEqual({
      n: 4,
      median: 2,
      worst: 12,
      ridesWithCheckins: 2,
      within2: 2,
      within5: 3,
      within10: 3,
    })
    expect(t.elapsed).toEqual({ n: 2, median: 4, worst: 6, within2: 1, within5: 1, within10: 2 })
  })
})

const header = {
  kind: 'real' as const,
  split: 'heldout' as const,
  season: 2026,
  validatorVersion: 'x',
  optionOverrides: [],
}

describe('formatTotals', () => {
  it('prints totals and no ride id', () => {
    const outcomes = [outcome('approved', 'validated'), outcome('refused', 'review')]
    const text = formatTotals(scoreRides(outcomes), header)
    expect(text).toContain('1. Zero false validations: PASS  (0 of 1 refused rides validated)')
    expect(text).toContain(
      '3. At least 80% of approved rides clear with no human: PASS  (1 of 1 approved = 100.0%)'
    )
    expect(text).toContain('NOT MACHINE-SCORED')
    expect(text).not.toContain(SYNTHETIC_BANNER)
    for (const o of outcomes) expect(text).not.toContain(o.rideId)
  })

  it('shouts when the data is synthetic', () => {
    const text = formatTotals(scoreRides([]), { ...header, kind: 'synthetic' })
    expect(text.split(SYNTHETIC_BANNER).length - 1).toBe(2)
  })
})

describe('checkinDiffsMin', () => {
  const MIN = 60_000
  const result = {
    passages: [
      { arrivedAt: null, departedAt: 100 * MIN, passageAt: 100 * MIN },
      { arrivedAt: 200 * MIN, departedAt: 220 * MIN, passageAt: 200 * MIN },
      { arrivedAt: null, departedAt: null, passageAt: null },
    ],
  } as unknown as ValidationResult

  it('is zero inside the stay and the distance to its nearer end outside', () => {
    const diffs = checkinDiffsMin(result, [
      { controlIndex: 0, at: 97 * MIN, method: 'gps' },
      { controlIndex: 1, at: 210 * MIN, method: 'gps' },
      { controlIndex: 1, at: 225 * MIN, method: 'manual' },
      { controlIndex: 2, at: 300 * MIN, method: 'gps' },
      { controlIndex: 9, at: 300 * MIN, method: 'gps' },
    ])
    expect(diffs).toEqual([3, 0, 5])
    expect(checkinDiffsMin(result, undefined)).toEqual([])
  })

  it("matches a check-in to its control by the control's place in the spec, not in the report", () => {
    // The engine added a start the spec did not list, so every passage sits one further on.
    const shifted = {
      passages: [
        { arrivedAt: null, departedAt: 10 * MIN, passageAt: 10 * MIN, sourceIndex: null },
        { arrivedAt: 200 * MIN, departedAt: 220 * MIN, passageAt: 200 * MIN, sourceIndex: 0 },
        { arrivedAt: 400 * MIN, departedAt: 400 * MIN, passageAt: 400 * MIN, sourceIndex: 1 },
      ],
    } as unknown as ValidationResult
    const diffs = checkinDiffsMin(shifted, [
      { controlIndex: 0, at: 210 * MIN, method: 'gps' },
      { controlIndex: 1, at: 403 * MIN, method: 'gps' },
      { controlIndex: 2, at: 500 * MIN, method: 'gps' },
    ])
    expect(diffs).toEqual([0, 3])
  })
})

describe('runRide', () => {
  const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
  const loop = makeLoopRoute(44.1, -79.6, 203, 3)
  const base: DatasetRide = {
    rideId: 'r1',
    split: 'dev',
    event: {
      type: 'brevet',
      nominalKm: 200,
      routeKm: 203,
      startAt,
      direction: 'as_posted',
      startOffsetKm: null,
    },
    spec: { startAt, nominalKm: 200, routeKm: 203, route: loop, controls: controlsAlong(loop, 5) },
    routeSource: 'synthetic',
    track: { file: 'tracks/r1.gpx', link: null },
    submittedElapsedMin: null,
    ruling: ruling({ finishTime: '09:14' }),
  }
  const gpx = (over = {}) =>
    new TextEncoder().encode(toGpx(simulateRide(loop, { startAt, intervalS: 20, ...over })))

  it('validates a clean ride and compares its time with the organizer’s', () => {
    const run = runRide(base, gpx())
    expect(run.outcome).toMatchObject({ organizer: 'approved', outcome: 'validated' })
    // 203 km at 22 km/h is 9:14.
    expect(Math.abs(run.outcome.elapsedDiffMin!)).toBeLessThanOrEqual(2)
    expect(run.outcome.seconds).toBeGreaterThan(0)
    expect(run.result?.verdict).toBe('validated')
  })

  it('sends a short cut on a refused ride to review, with its code', () => {
    const run = runRide(
      { ...base, ruling: ruling({ status: 'dq', organizerEdited: true }) },
      gpx({ cuts: [{ fromKm: 60, toKm: 90 }] })
    )
    expect(run.outcome).toMatchObject({
      organizer: 'refused',
      refusedKind: 'organizer',
      outcome: 'review',
    })
    expect(run.outcome.exceptions.map((e) => e.code)).toContain('route_gap_shortcut')
  })

  it('reports a ride with no file or no route as unavailable, and a bad file as unreadable', () => {
    const noTrack = runRide(
      {
        ...base,
        track: { file: null, link: 'strava_activity', unavailableReason: 'Needs a login.' },
      },
      null
    )
    expect(noTrack.outcome).toMatchObject({ outcome: 'unavailable', seconds: null })
    expect(noTrack.outcome.exceptions).toEqual([{ code: 'no_track', severity: 'blocker' }])
    expect(noTrack.reason).toBe('Needs a login.')

    const noRoute = runRide({ ...base, spec: null, specError: 'No route.' }, gpx())
    expect(noRoute.outcome.exceptions).toEqual([{ code: 'no_route', severity: 'blocker' }])

    const bad = runRide(base, new TextEncoder().encode('<html><body>Sign in</body></html>'))
    expect(bad.outcome.outcome).toBe('unreadable')
    expect(bad.outcome.exceptions).toEqual([{ code: 'file_rejected', severity: 'blocker' }])
    expect(bad.reason).toMatch(/web page/)
  })
})

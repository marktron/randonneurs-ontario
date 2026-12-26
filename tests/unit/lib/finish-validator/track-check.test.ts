import { describe, it, expect } from 'vitest'
import {
  describeTrackCheck,
  eventChangedSince,
  formatElapsed,
  isTrackCheckStale,
  isValidationReport,
  toResultTrackCheck,
  trackRefOf,
  type ResultTrackCheck,
} from '@/lib/finish-validator/track-check'
import type { ValidationResult } from '@/lib/finish-validator/types'

const REF = 'event-1/rider-1/gpx-1.fit'

function report(exceptions: ValidationResult['exceptions'] = []): ValidationResult {
  return {
    verdict: exceptions.some((e) => e.severity === 'blocker') ? 'review' : 'validated',
    summary: 'summary',
    elapsedMin: 626,
    finishAt: 0,
    limitMin: 810,
    passages: [],
    exceptions,
    stats: {
      points: 10,
      timedPoints: 10,
      trackKm: 204,
      coveredKm: 204,
      routeKm: 204.5,
      maxOffRouteM: 30,
      longestSilenceMin: 1,
      firstPointAt: 0,
      lastPointAt: 1,
    },
    validatorVersion: 'test',
  }
}

function check(overrides: Partial<ResultTrackCheck> = {}): ResultTrackCheck {
  return {
    resultId: 'result-1',
    verdict: 'validated',
    summary: 'Validated',
    elapsedMinutes: 626,
    report: report(),
    source: 'file',
    trackRef: REF,
    routeSource: 'rwgps',
    validatorVersion: 'test',
    checkedAt: '2026-06-14T01:00:00Z',
    ...overrides,
  }
}

describe('describeTrackCheck', () => {
  it('shows a clean ride with its time', () => {
    expect(describeTrackCheck(check(), REF)).toEqual({ tone: 'ok', label: 'Track OK 10:26' })
  })

  it('shows a clean ride without a time when none was measured', () => {
    expect(describeTrackCheck(check({ elapsedMinutes: null }), REF)).toEqual({
      tone: 'ok',
      label: 'Track OK',
    })
  })

  it('counts the exceptions that need a decision, not the notes', () => {
    const three = report([
      { code: 'control_missed', severity: 'blocker', message: 'a' },
      { code: 'route_gap_shortcut', severity: 'blocker', message: 'b' },
      { code: 'small_gaps', severity: 'note', message: 'c' },
    ])
    expect(describeTrackCheck(check({ verdict: 'review', report: three }), REF)).toEqual({
      tone: 'attention',
      label: 'Check: 2 exceptions',
    })

    const one = report([{ code: 'control_late', severity: 'blocker', message: 'a' }])
    expect(describeTrackCheck(check({ verdict: 'review', report: one }), REF).label).toBe(
      'Check: 1 exception'
    )
  })

  it('shows an unreadable file and a check that could not run, both muted', () => {
    expect(
      describeTrackCheck(check({ verdict: 'unreadable', report: { reason: 'x' } }), REF)
    ).toEqual({ tone: 'muted', label: 'Unreadable' })
    expect(
      describeTrackCheck(check({ verdict: 'unavailable', report: { reason: 'x' } }), REF)
    ).toEqual({ tone: 'muted', label: 'No track data' })
  })

  it('says the track changed, whatever the old verdict was', () => {
    const stale = { tone: 'stale', label: 'Track changed, check again' }
    expect(describeTrackCheck(check(), 'event-1/rider-1/gpx-2.fit')).toEqual(stale)
    expect(describeTrackCheck(check({ verdict: 'review' }), null)).toEqual(stale)
  })
})

describe('staleness and the current track', () => {
  it('prefers the uploaded file to the pasted link, as the check does', () => {
    expect(trackRefOf({ gpx_file_path: REF, gpx_url: 'https://strava.com/activities/1' })).toBe(REF)
    expect(trackRefOf({ gpx_file_path: null, gpx_url: 'https://ridewithgps.com/trips/1' })).toBe(
      'https://ridewithgps.com/trips/1'
    )
    expect(trackRefOf({ gpx_file_path: null, gpx_url: null })).toBeNull()
    expect(trackRefOf({ gpx_file_path: '', gpx_url: '' })).toBeNull()
  })

  it('is stale only when the checked track is no longer the current one', () => {
    expect(isTrackCheckStale(check(), REF)).toBe(false)
    expect(isTrackCheckStale(check(), 'other')).toBe(true)
    expect(isTrackCheckStale(check(), null)).toBe(true)
    expect(isTrackCheckStale(check({ trackRef: null }), null)).toBe(false)
  })
})

describe('row mapping', () => {
  it('maps a database row', () => {
    const mapped = toResultTrackCheck({
      result_id: 'result-1',
      verdict: 'unavailable',
      summary: 'No route',
      elapsed_minutes: null,
      report: { reason: 'No route' },
      source: 'link',
      track_ref: 'https://www.strava.com/activities/1',
      route_source: null,
      validator_version: '2026.12.1',
      checked_at: '2026-06-14T01:00:00Z',
    })

    expect(mapped).toEqual({
      resultId: 'result-1',
      verdict: 'unavailable',
      summary: 'No route',
      elapsedMinutes: null,
      report: { reason: 'No route' },
      source: 'link',
      trackRef: 'https://www.strava.com/activities/1',
      routeSource: null,
      validatorVersion: '2026.12.1',
      checkedAt: '2026-06-14T01:00:00Z',
    })
    expect(isValidationReport(mapped.report)).toBe(false)
    expect(isValidationReport(report())).toBe(true)
  })
})

describe('formatElapsed', () => {
  it('writes minutes as H:MM', () => {
    expect(formatElapsed(626)).toBe('10:26')
    expect(formatElapsed(65)).toBe('1:05')
    expect(formatElapsed(5400)).toBe('90:00')
    expect(formatElapsed(0)).toBe('0:00')
  })
})

describe('eventChangedSince', () => {
  const basis = { startAt: 1_000, savedControls: 3, routeRef: 'route:4711' }
  const checked = (b: typeof basis | null = basis) =>
    check({ report: { ...report(), ...(b ? { basis: b } : {}) } })
  const now = {
    startAt: 1_000,
    savedControls: 3,
    controlsChangedAt: '2026-06-01T00:00:00Z',
    routeRef: 'route:4711',
  }

  it('is false while the event is as it was checked', () => {
    expect(eventChangedSince(checked(), now)).toBe(false)
  })

  it('sees a moved start, which moves every control window', () => {
    expect(eventChangedSince(checked(), { ...now, startAt: 2_000 })).toBe(true)
    expect(eventChangedSince(checked(), { ...now, startAt: null })).toBe(true)
  })

  it('sees controls edited, added or removed after the check', () => {
    expect(
      eventChangedSince(checked(), { ...now, controlsChangedAt: '2026-06-14T01:00:01Z' })
    ).toBe(true)
    expect(eventChangedSince(checked(), { ...now, savedControls: 2 })).toBe(true)
  })

  it('sees another route linked to the event', () => {
    expect(eventChangedSince(checked(), { ...now, routeRef: 'route:9' })).toBe(true)
  })

  it('says nothing about a check that stored no basis, or that never ran', () => {
    expect(eventChangedSince(checked(null), { ...now, startAt: 2_000 })).toBe(false)
    expect(
      eventChangedSince(check({ verdict: 'unavailable', report: { reason: 'x' } }), {
        ...now,
        startAt: 2_000,
      })
    ).toBe(false)
  })

  it('shows on the pill, in words, and outranks the verdict', () => {
    expect(describeTrackCheck(check({ eventChanged: true }), REF)).toEqual({
      tone: 'stale',
      label: 'Event changed, check again',
    })
  })
})

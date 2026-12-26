import { describe, it, expect } from 'vitest'
import {
  describeTrackCheck,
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

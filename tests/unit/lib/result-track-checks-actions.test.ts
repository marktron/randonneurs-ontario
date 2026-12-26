import { describe, it, expect, vi, beforeEach } from 'vitest'

type Response = { data: unknown; error: unknown }
let tables: Record<string, Response> = {}
const inFilters: { table: string; column: string; values: unknown[] }[] = []

const mockFrom = vi.fn((table: string) => {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    not: () => builder,
    single: () => builder,
    in: (column: string, values: unknown[]) => {
      inFilters.push({ table, column, values })
      return builder
    },
    then: (resolve: (value: Response) => unknown) =>
      Promise.resolve(tables[table] ?? { data: [], error: null }).then(resolve),
  }
  return builder
})
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: vi.fn(() => ({ from: mockFrom })),
}))

const mockRequireAdmin = vi.fn(async () => ({ id: 'admin-1', role: 'admin' }))
vi.mock('@/lib/auth/get-admin', () => ({
  requireAdmin: () => mockRequireAdmin(),
}))

const mockCheckResultTrack = vi.fn()
vi.mock('@/lib/finish-validator/check-result', () => ({
  checkResultTrack: (...args: unknown[]) => mockCheckResultTrack(...args),
}))

import { getEventTrackChecksForAdmin, recheckResultTrack } from '@/lib/actions/result-track-checks'

const row = (resultId: string, verdict = 'validated') => ({
  result_id: resultId,
  verdict,
  summary: `${verdict} summary`,
  elapsed_minutes: verdict === 'validated' ? 626 : null,
  report: { reason: 'x' },
  source: 'file',
  track_ref: `event-1/rider/${resultId}.fit`,
  route_source: 'rwgps',
  validator_version: '2026.12.1',
  checked_at: '2026-06-14T01:00:00Z',
})

const check = {
  resultId: 'result-1',
  verdict: 'validated',
  summary: 'Validated',
  elapsedMinutes: 626,
  report: { reason: 'x' },
  source: 'file',
  trackRef: 'a.fit',
  routeSource: 'rwgps',
  validatorVersion: '2026.12.1',
  checkedAt: '2026-06-14T01:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  inFilters.length = 0
  tables = {}
  mockRequireAdmin.mockResolvedValue({ id: 'admin-1', role: 'admin' })
})

describe('getEventTrackChecksForAdmin', () => {
  it('returns the checks of the event’s results, keyed by result', async () => {
    tables.results = {
      data: [{ id: 'result-1' }, { id: 'result-2' }, { id: 'result-3' }],
      error: null,
    }
    tables.result_track_checks = {
      data: [row('result-1'), row('result-3', 'review')],
      error: null,
    }
    tables.events = { data: null, error: { message: 'gone' } }

    const res = await getEventTrackChecksForAdmin('event-1')

    expect(res.success).toBe(true)
    expect(Object.keys(res.data ?? {})).toEqual(['result-1', 'result-3'])
    expect(res.data?.['result-1']).toMatchObject({
      resultId: 'result-1',
      verdict: 'validated',
      elapsedMinutes: 626,
      trackRef: 'event-1/rider/result-1.fit',
    })
    expect(res.data?.['result-3'].verdict).toBe('review')
    // Only this event's results are asked for.
    expect(inFilters).toEqual([
      {
        table: 'result_track_checks',
        column: 'result_id',
        values: ['result-1', 'result-2', 'result-3'],
      },
    ])
  })

  it('flags a check run before the event start was moved, and uses each rider’s own start', async () => {
    const basis = (startAt: number) => ({
      passages: [],
      basis: { startAt, savedControls: 0, routeRef: 'route:4711' },
    })
    const eventStart = Date.parse('2026-06-13T11:00:00Z') // 07:00 Toronto
    const preRideStart = Date.parse('2026-06-06T10:30:00Z') // 06:30 Toronto
    tables.results = {
      data: [
        { id: 'result-1', rider_id: 'rider-1' },
        { id: 'result-2', rider_id: 'rider-2' },
        { id: 'result-3', rider_id: 'rider-3' },
      ],
      error: null,
    }
    tables.result_track_checks = {
      data: [
        { ...row('result-1'), report: basis(eventStart) },
        // Checked when the event started an hour earlier.
        { ...row('result-2'), report: basis(eventStart - 3_600_000) },
        { ...row('result-3'), report: basis(preRideStart) },
      ],
      error: null,
    }
    tables.events = {
      data: {
        event_date: '2026-06-13',
        start_time: '07:00:00',
        routes: { rwgps_id: '4711', rwgps_collection_id: null },
      },
      error: null,
    }
    tables.registrations = {
      data: [{ rider_id: 'rider-3', pre_ride_date: '2026-06-06', pre_ride_start_time: '06:30:00' }],
      error: null,
    }
    tables.event_controls = { data: [], error: null }

    const res = await getEventTrackChecksForAdmin('event-1')

    expect(res.data?.['result-1'].eventChanged).toBe(false)
    expect(res.data?.['result-2'].eventChanged).toBe(true)
    expect(res.data?.['result-3'].eventChanged).toBe(false)
  })

  it('returns nothing, without a second query, for an event with no results', async () => {
    tables.results = { data: [], error: null }

    const res = await getEventTrackChecksForAdmin('event-1')

    expect(res).toEqual({ success: true, data: {} })
    expect(mockFrom).toHaveBeenCalledTimes(1)
  })

  it('reports a failed read', async () => {
    tables.results = { data: [{ id: 'result-1' }], error: null }
    tables.result_track_checks = { data: null, error: { code: '42501', message: 'denied' } }

    const res = await getEventTrackChecksForAdmin('event-1')

    expect(res.success).toBe(false)
    expect(res.error).toBeTruthy()
  })

  it('is refused to anyone who is not an admin', async () => {
    mockRequireAdmin.mockRejectedValue(new Error('NEXT_REDIRECT'))

    await expect(getEventTrackChecksForAdmin('event-1')).rejects.toThrow('NEXT_REDIRECT')
    expect(mockFrom).not.toHaveBeenCalled()
  })
})

describe('recheckResultTrack', () => {
  it('runs the check and returns what was stored', async () => {
    mockCheckResultTrack.mockResolvedValue({ ok: true, check })

    const res = await recheckResultTrack('result-1')

    expect(mockCheckResultTrack).toHaveBeenCalledWith('result-1')
    expect(res).toEqual({ success: true, data: check })
  })

  it('returns no check when the result no longer has a track', async () => {
    mockCheckResultTrack.mockResolvedValue({ ok: false, reason: 'no_track', message: 'none' })

    const res = await recheckResultTrack('result-1')

    expect(res.success).toBe(true)
    expect(res.data).toBeNull()
  })

  it('reports a check that could not be run', async () => {
    mockCheckResultTrack.mockResolvedValue({
      ok: false,
      reason: 'store_failed',
      message: 'The check could not be saved.',
    })

    const res = await recheckResultTrack('result-1')

    expect(res).toEqual({ success: false, error: 'The check could not be saved.' })
  })

  it('is refused to anyone who is not an admin, before any check runs', async () => {
    mockRequireAdmin.mockRejectedValue(new Error('NEXT_REDIRECT'))

    await expect(recheckResultTrack('result-1')).rejects.toThrow('NEXT_REDIRECT')
    expect(mockCheckResultTrack).not.toHaveBeenCalled()
  })

  it('refuses an empty result id', async () => {
    const res = await recheckResultTrack('')

    expect(res.success).toBe(false)
    expect(mockCheckResultTrack).not.toHaveBeenCalled()
  })
})

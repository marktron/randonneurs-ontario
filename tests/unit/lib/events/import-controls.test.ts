import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================================
// Supabase mock: a thenable query builder that records each statement.
// Mirrors tests/unit/lib/event-controls-actions.test.ts.
// ============================================================================

type Call = { table: string; ops: string[]; insertPayload?: unknown; eqArgs: unknown[][] }
const calls: Call[] = []

interface TableState {
  single?: { data: unknown; error: unknown }
  count?: { count: number | null; error: unknown }
  insert?: { data: unknown; error: unknown }
}
let tables: Record<string, TableState> = {}

const mockFrom = vi.fn((table: string) => {
  const call: Call = { table, ops: [], eqArgs: [] }
  calls.push(call)
  const state = tables[table] ?? {}
  const builder: Record<string, unknown> = {
    select: vi.fn(() => (call.ops.push('select'), builder)),
    eq: vi.fn((...args: unknown[]) => (call.ops.push('eq'), call.eqArgs.push(args), builder)),
    single: vi.fn(() => (call.ops.push('single'), builder)),
    insert: vi.fn((payload: unknown) => {
      call.ops.push('insert')
      call.insertPayload = payload
      return builder
    }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      const response = call.ops.includes('insert')
        ? (state.insert ?? { data: null, error: null })
        : call.ops.includes('single')
          ? (state.single ?? { data: null, error: null })
          : (state.count ?? { count: 0, error: null })
      return Promise.resolve(response).then(resolve, reject)
    },
  }
  return builder
})

vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: vi.fn(() => ({ from: mockFrom })),
}))

const mockLogError = vi.fn()
vi.mock('@/lib/errors', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/errors')>()),
  logError: (...args: unknown[]) => mockLogError(...args),
}))

type RouteImport = {
  controls: {
    name: string
    distance: string
    lat: number | null
    lng: number | null
    notes: string | null
  }[]
  totalKm: number
  points: { lat: number; lng: number; km: number }[]
}
const mockFetchRwgpsRouteForImport = vi.fn(async (_rwgpsId: string): Promise<RouteImport> => ({
  controls: [],
  totalKm: 0,
  points: [],
}))
vi.mock('@/lib/rwgps', () => ({
  fetchRwgpsRouteForImport: (rwgpsId: string) => mockFetchRwgpsRouteForImport(rwgpsId),
}))

import { autoImportEventControls } from '@/lib/events/import-controls'
import { DEFAULT_CONTROL_RADIUS_M } from '@/lib/brevet-card'
import { START_OFF_TRACK_WARNING } from '@/lib/controlPoints'

// A 20 km out-and-back loop along a line of longitude, points every ~111 m.
const loopPoints = Array.from({ length: 181 }, (_, i) => ({
  lat: 44 + (i <= 90 ? i : 180 - i) * 0.001,
  lng: -79,
  km: i * 0.1112,
}))
const loopControls = [
  { name: ' Start ', distance: '0.0', lat: 44, lng: -79, notes: '  Sign in  ' },
  { name: 'Turnaround', distance: '10.0', lat: 44.09, lng: -79, notes: '' },
  { name: 'Finish', distance: '20.0', lat: 44, lng: -79, notes: null },
]

function setupEvent(
  ride: {
    direction?: string
    start_offset_km?: number | null
    start_lat?: number | null
    start_lng?: number | null
    start_location?: string | null
  } = {},
  rwgpsId: string | null = '12345'
) {
  tables.events = {
    single: {
      data: {
        id: 'event-1',
        name: 'Loop',
        distance_km: 20,
        direction: 'as_posted',
        start_offset_km: null,
        start_lat: null,
        start_lng: null,
        start_location: null,
        ...ride,
        routes: { rwgps_id: rwgpsId },
      },
      error: null,
    },
  }
  tables.event_controls = { count: { count: 0, error: null } }
}

function inserted() {
  const insert = calls.find((c) => c.table === 'event_controls' && c.ops.includes('insert'))
  return insert?.insertPayload as Record<string, unknown>[] | undefined
}

describe('autoImportEventControls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    calls.length = 0
    tables = {}
    mockFetchRwgpsRouteForImport.mockResolvedValue({
      controls: loopControls,
      totalKm: 20.016,
      points: loopPoints,
    })
  })

  it('saves the route controls in order with the default radius, one batched insert', async () => {
    setupEvent()

    expect(await autoImportEventControls('event-1')).toBe('saved')

    expect(mockFetchRwgpsRouteForImport).toHaveBeenCalledWith('12345')
    expect(inserted()).toEqual([
      {
        event_id: 'event-1',
        position: 1,
        name: 'Start',
        distance_km: 0,
        lat: 44,
        lng: -79,
        radius_m: DEFAULT_CONTROL_RADIUS_M,
        notes: 'Sign in',
        leg_rwgps_id: null,
        leg_name: null,
      },
      {
        event_id: 'event-1',
        position: 2,
        name: 'Turnaround',
        distance_km: 10,
        lat: 44.09,
        lng: -79,
        radius_m: DEFAULT_CONTROL_RADIUS_M,
        notes: null,
        leg_rwgps_id: null,
        leg_name: null,
      },
      {
        event_id: 'event-1',
        position: 3,
        name: 'Finish',
        distance_km: 20,
        lat: 44,
        lng: -79,
        radius_m: DEFAULT_CONTROL_RADIUS_M,
        notes: null,
        leg_rwgps_id: null,
        leg_name: null,
      },
    ])
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it('gives every inserted row the same keys', async () => {
    setupEvent()
    await autoImportEventControls('event-1')
    const keys = inserted()!.map((row) => Object.keys(row).sort().join(','))
    expect(new Set(keys).size).toBe(1)
  })

  it('saves reversed controls for a reversed ride', async () => {
    setupEvent({ direction: 'reversed' })
    mockFetchRwgpsRouteForImport.mockResolvedValue({
      controls: [
        { name: 'Start', distance: '0.0', lat: 43.6, lng: -79.4, notes: null },
        { name: 'Mid', distance: '49.9', lat: 44, lng: -79, notes: null },
        { name: 'Finish', distance: '200.0', lat: 45, lng: -78, notes: null },
      ],
      totalKm: 200,
      points: [],
    })

    expect(await autoImportEventControls('event-1')).toBe('saved')
    expect(inserted()!.map((r) => [r.position, r.name, r.distance_km])).toEqual([
      [1, 'Finish', 0],
      [2, 'Mid', 150.1],
      [3, 'Start', 200],
    ])
  })

  it('saves controls rotated around the rider-chosen start', async () => {
    setupEvent({
      start_offset_km: 5,
      start_lat: 44.045,
      start_lng: -79,
      start_location: 'Tim Hortons',
    })

    expect(await autoImportEventControls('event-1')).toBe('saved')
    expect(inserted()!.map((r) => [r.position, r.name, r.distance_km])).toEqual([
      [1, 'Tim Hortons', 0],
      [2, 'Turnaround', 5],
      [3, 'Start', 15],
      [4, 'Tim Hortons', 20],
    ])
    expect(inserted()![0]).toMatchObject({ lat: 44.045, lng: -79 })
  })

  it('still saves, and logs the warning, when the stored start is off the track', async () => {
    setupEvent({
      start_offset_km: 5,
      start_lat: 44.3,
      start_lng: -79,
      start_location: 'Tim Hortons',
    })

    expect(await autoImportEventControls('event-1')).toBe('saved')
    expect(inserted()![0]).toMatchObject({ name: 'Tim Hortons', distance_km: 0 })
    expect(mockLogError).toHaveBeenCalledTimes(1)
    expect(String(mockLogError.mock.calls[0][0])).toContain(START_OFF_TRACK_WARNING)
  })

  it('leaves an event that already has controls alone, without calling RWGPS', async () => {
    setupEvent()
    tables.event_controls = { count: { count: 2, error: null } }

    expect(await autoImportEventControls('event-1')).toBe('skipped')
    expect(mockFetchRwgpsRouteForImport).not.toHaveBeenCalled()
    expect(inserted()).toBeUndefined()
  })

  it('does nothing when it cannot tell whether controls exist', async () => {
    setupEvent()
    tables.event_controls = { count: { count: null, error: { code: '500', message: 'boom' } } }

    expect(await autoImportEventControls('event-1')).toBe('failed')
    expect(mockFetchRwgpsRouteForImport).not.toHaveBeenCalled()
    expect(inserted()).toBeUndefined()
    expect(mockLogError).toHaveBeenCalled()
  })

  it('skips quietly when the route has no RideWithGPS id', async () => {
    setupEvent({}, null)

    expect(await autoImportEventControls('event-1')).toBe('skipped')
    expect(mockFetchRwgpsRouteForImport).not.toHaveBeenCalled()
    expect(inserted()).toBeUndefined()
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it('logs and returns when RWGPS fails, without throwing or writing', async () => {
    setupEvent()
    mockFetchRwgpsRouteForImport.mockRejectedValue(new Error('No control points found'))

    expect(await autoImportEventControls('event-1')).toBe('failed')
    expect(inserted()).toBeUndefined()
    expect(mockLogError).toHaveBeenCalledTimes(1)
    expect(mockLogError.mock.calls[0][1]).toMatchObject({
      operation: 'autoImportEventControls',
      context: { eventId: 'event-1' },
    })
  })

  it('gives up, logs and returns when RWGPS does not answer in time', async () => {
    setupEvent()
    mockFetchRwgpsRouteForImport.mockReturnValue(new Promise<RouteImport>(() => {}))

    expect(await autoImportEventControls('event-1', 20)).toBe('failed')
    expect(inserted()).toBeUndefined()
    expect(mockLogError).toHaveBeenCalledTimes(1)
    expect(mockLogError.mock.calls[0][1]).toMatchObject({
      operation: 'autoImportEventControls',
      context: { eventId: 'event-1', step: 'timeout' },
    })
  })

  it('logs and returns when the insert fails', async () => {
    setupEvent()
    tables.event_controls.insert = { data: null, error: { code: '23514', message: 'check' } }

    expect(await autoImportEventControls('event-1')).toBe('failed')
    expect(mockLogError).toHaveBeenCalledTimes(1)
  })

  it('treats a concurrent insert of the same controls as done, without logging', async () => {
    setupEvent()
    tables.event_controls.insert = { data: null, error: { code: '23505', message: 'dup' } }

    expect(await autoImportEventControls('event-1')).toBe('skipped')
    expect(mockLogError).not.toHaveBeenCalled()
  })
})

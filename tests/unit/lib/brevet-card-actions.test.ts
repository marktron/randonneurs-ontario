import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computeControlWindow, computeEventStart } from '@/lib/brevet-card'

type FromCall = {
  table: string
  ops: string[]
  insertPayload?: unknown
  updatePayload?: unknown
  eqArgs: Array<[string, unknown]>
  gteArgs: Array<[string, unknown]>
}
const fromCalls: FromCall[] = []

interface TableState {
  /** Response for `.single()` on a select chain. */
  singleResponse?: { data: unknown; error: unknown }
  /** Response for `.maybeSingle()` on a select chain. */
  maybeSingleResponse?: { data: unknown; error: unknown }
  /**
   * Response when the builder itself is awaited (list queries). A function
   * receives the call so a table queried twice in one action (e.g.
   * control_checkins for the rider's own rows and for the roster) can
   * answer each differently.
   */
  listResponse?:
    { data: unknown; error: unknown } | ((call: FromCall) => { data: unknown; error: unknown })
  /** Response for `.single()` after `.insert()`. */
  insertResponse?: { data: unknown; error: unknown }
  /** Response for `.maybeSingle()` after `.update()`. */
  updateResponse?: { data: unknown; error: unknown }
  /** Response when a `.delete()` chain is awaited. */
  deleteResponse?: { data: unknown; error: unknown }
}

let tables: Record<string, TableState> = {}

const mockFrom = vi.fn((table: string) => {
  const call: FromCall = { table, ops: [], eqArgs: [], gteArgs: [] }
  fromCalls.push(call)
  const state = tables[table] ?? {}
  let inserted = false
  let updated = false
  let deleted = false

  const builder = {
    select: vi.fn(() => {
      call.ops.push('select')
      return builder
    }),
    eq: vi.fn((column: string, value: unknown) => {
      call.ops.push('eq')
      call.eqArgs.push([column, value])
      return builder
    }),
    gte: vi.fn((column: string, value: unknown) => {
      call.ops.push('gte')
      call.gteArgs.push([column, value])
      return builder
    }),
    order: vi.fn(() => {
      call.ops.push('order')
      return builder
    }),
    limit: vi.fn(() => {
      call.ops.push('limit')
      return builder
    }),
    insert: vi.fn((payload: unknown) => {
      call.ops.push('insert')
      call.insertPayload = payload
      inserted = true
      return builder
    }),
    update: vi.fn((payload: unknown) => {
      call.ops.push('update')
      call.updatePayload = payload
      updated = true
      return builder
    }),
    delete: vi.fn(() => {
      call.ops.push('delete')
      deleted = true
      return builder
    }),
    single: vi.fn(() => {
      call.ops.push('single')
      const response = inserted ? state.insertResponse : state.singleResponse
      return Promise.resolve(response ?? { data: null, error: null })
    }),
    maybeSingle: vi.fn(() => {
      call.ops.push('maybeSingle')
      const response = updated ? state.updateResponse : state.maybeSingleResponse
      return Promise.resolve(response ?? { data: null, error: null })
    }),
    // Supabase query builders are thenables: awaiting the builder directly
    // runs the list query (controls/check-ins reads) or a delete chain.
    then: (
      resolve: (value: { data: unknown; error: unknown }) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      const response = deleted
        ? (state.deleteResponse ?? { data: null, error: null })
        : updated
          ? (state.updateResponse ?? { data: null, error: null })
          : typeof state.listResponse === 'function'
            ? state.listResponse(call)
            : (state.listResponse ?? { data: [], error: null })
      return Promise.resolve(response).then(resolve, reject)
    },
  }
  return builder
})

vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: vi.fn(() => ({ from: mockFrom })),
}))

const mockIsRateLimited = vi.fn(() => false)
vi.mock('@/lib/rate-limit', () => ({
  isRateLimited: (...args: unknown[]) => mockIsRateLimited(...(args as [])),
}))

const { mockHandleFinish, mockRevertFinish } = vi.hoisted(() => ({
  mockHandleFinish: vi.fn(),
  mockRevertFinish: vi.fn(),
}))

vi.mock('@/lib/events/finish-result', () => ({
  handleFinishIfFinalControl: mockHandleFinish,
  revertFinishIfFinalControl: mockRevertFinish,
}))

import {
  checkInAtControl,
  getBrevetCardByToken,
  getCheckinRoster,
  setCheckinSharing,
  undoCheckin,
} from '@/lib/actions/brevet-card'
import { RIDER_UNDO_WINDOW_MS } from '@/lib/brevet-card'

const TOKEN = 'test-token'

/**
 * Toronto-local calendar date and wall time for `now + offsetMs`, so the
 * seeded event is "happening now" regardless of the machine's timezone.
 * Never hardcode dates in fixtures.
 */
function torontoNowParts(offsetMs: number): { date: string; time: string } {
  const d = new Date(Date.now() + offsetMs)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Toronto',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  }
}

// Event started one hour ago — the check-in acceptance window is open.
const started = torontoNowParts(-60 * 60 * 1000)
const eventStart = computeEventStart(started.date, started.time)

function makeRegistration() {
  return {
    id: 'reg-1',
    status: 'registered',
    rider_id: 'rider-1',
    pre_ride_date: null as string | null,
    pre_ride_start_time: null as string | null,
    events: {
      id: 'evt-1',
      slug: 'test-200',
      name: 'Test 200',
      status: 'scheduled',
      event_type: 'brevet',
      event_date: started.date,
      start_time: started.time,
      distance_km: 200,
      chapters: { name: 'Toronto', slug: 'toronto' },
    },
    riders: { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' },
  }
}

function makeControlRow() {
  return {
    id: 'ctrl-1',
    event_id: 'evt-1',
    name: 'Start',
    position: 1,
    distance_km: 0,
    lat: 43.65,
    lng: -79.38,
    radius_m: 500,
    leg_name: null,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  fromCalls.length = 0
  tables = {}
  mockIsRateLimited.mockReturnValue(false)
})

describe('checkInAtControl input validation', () => {
  it('marks a rate-limited rejection as retryable', async () => {
    mockIsRateLimited.mockReturnValue(true)

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/too many/i)
    expect(result.retryable).toBe(true)
  })

  it('does not mark validation rejections as retryable', async () => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: 'not-a-date',
    })

    expect(result.success).toBe(false)
    expect(result.retryable).toBeUndefined()
  })

  it.each([
    ['NaN latitude', { lat: NaN, lng: -79.38 }],
    ['NaN longitude', { lat: 43.65, lng: NaN }],
    ['Infinity latitude', { lat: Infinity, lng: -79.38 }],
    ['Infinity longitude', { lat: 43.65, lng: -Infinity }],
  ])('rejects %s before touching the database', async (_label, coords) => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      ...coords,
    } as never)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/invalid gps coordinates/i)
    expect(fromCalls).toEqual([])
  })

  it.each([
    ['latitude only', { lat: 43.65 }],
    ['longitude only', { lng: -79.38 }],
  ])('rejects %s before touching the database', async (_label, coords) => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      ...coords,
    } as never)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/provided together/i)
    expect(fromCalls).toEqual([])
  })

  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['negative', -5],
    ['absurdly large (over 100 km)', 100_001],
  ])('rejects %s GPS accuracy before touching the database', async (_label, accuracyM) => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      accuracyM,
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/invalid gps accuracy/i)
    expect(fromCalls).toEqual([])
  })

  it('rejects GPS accuracy without coordinates', async () => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      accuracyM: 12,
    } as never)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/accuracy requires latitude and longitude/i)
    expect(fromCalls).toEqual([])
  })

  it('rejects a manual-row identity without GPS coordinates', async () => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      expectedManualReceivedAt: new Date().toISOString(),
    } as never)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/requires gps coordinates/i)
    expect(fromCalls).toEqual([])
  })

  it('rejects an invalid manual-row identity', async () => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      expectedManualReceivedAt: 'not-a-date',
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/invalid manual check-in identity/i)
    expect(fromCalls).toEqual([])
  })

  it.each([
    ['unknown reason', { reason: 'other', stage: 'quick', elapsedMs: 100, context: 'browser' }],
    ['unknown stage', { reason: 'timeout', stage: 'other', elapsedMs: 100, context: 'browser' }],
    ['unknown context', { reason: 'timeout', stage: 'quick', elapsedMs: 100, context: 'other' }],
    [
      'negative elapsed time',
      { reason: 'timeout', stage: 'quick', elapsedMs: -1, context: 'browser' },
    ],
    [
      'elapsed time above the bound',
      { reason: 'timeout', stage: 'quick', elapsedMs: 120_001, context: 'browser' },
    ],
    [
      'fractional elapsed time',
      { reason: 'timeout', stage: 'quick', elapsedMs: 100.5, context: 'browser' },
    ],
    ['partial diagnostic', { reason: 'timeout', stage: 'quick', elapsedMs: 100 }],
  ])('rejects an invalid location diagnostic: %s', async (_label, locationFailure) => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      locationFailure: locationFailure as never,
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/invalid location failure details/i)
    expect(fromCalls).toEqual([])
  })

  it('rejects location failure diagnostics on a GPS check-in', async () => {
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      locationFailure: {
        reason: 'timeout',
        stage: 'high_accuracy',
        elapsedMs: 45_000,
        context: 'browser',
      },
    } as never)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/require a manual check-in/i)
    expect(fromCalls).toEqual([])
  })

  it('persists a bounded diagnostic with a manual check-in', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'manual',
          distance_to_control_m: null,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      locationFailure: {
        reason: 'timeout',
        stage: 'high_accuracy',
        elapsedMs: 45_000,
        context: 'embedded',
      },
    })

    expect(result.success).toBe(true)
    const insert = fromCalls.find(
      (call) => call.table === 'control_checkins' && call.ops.includes('insert')
    )
    expect(insert?.insertPayload).toMatchObject({
      method: 'manual',
      lat: null,
      lng: null,
      accuracy_m: null,
      location_failure_reason: 'timeout',
      location_failure_stage: 'high_accuracy',
      location_failure_elapsed_ms: 45_000,
      location_failure_context: 'embedded',
    })
  })

  it('rejects a checkedInAt backdated before the acceptance window opened', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }

    // Three hours before the start — an hour before the window opens.
    const backdated = new Date(eventStart.getTime() - 3 * 60 * 60 * 1000)
    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: backdated.toISOString(),
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/before check-in opened/i)
    // Rejected before the control is even looked up.
    expect(fromCalls.find((c) => c.table === 'event_controls')).toBeUndefined()
  })

  describe('offline taps that sync after check-ins have closed (issue #161)', () => {
    // A 200 started 30 hours ago. Its acceptance window (13h30 + 6h) closed
    // more than ten hours ago.
    const longAgo = torontoNowParts(-30 * 60 * 60 * 1000)
    const oldStart = computeEventStart(longAgo.date, longAgo.time)

    function makeFinishedRideRegistration() {
      const registration = makeRegistration()
      registration.events.event_date = longAgo.date
      registration.events.start_time = longAgo.time
      registration.events.status = 'completed'
      return registration
    }

    it('keeps a tap made during the ride', async () => {
      tables.registrations = {
        singleResponse: { data: makeFinishedRideRegistration(), error: null },
      }
      tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
      // Tapped five hours into the ride, with no signal until the next day.
      const tappedAt = new Date(oldStart.getTime() + 5 * 60 * 60 * 1000).toISOString()
      const receivedAt = new Date().toISOString()
      tables.control_checkins = {
        insertResponse: {
          data: {
            control_id: 'ctrl-1',
            checked_in_at: tappedAt,
            received_at: receivedAt,
            method: 'manual',
            distance_to_control_m: null,
          },
          error: null,
        },
      }

      const result = await checkInAtControl(TOKEN, { controlId: 'ctrl-1', checkedInAt: tappedAt })

      expect(result.error).toBeUndefined()
      expect(result.success).toBe(true)
      const insert = fromCalls.find(
        (call) => call.table === 'control_checkins' && call.ops.includes('insert')
      )
      expect(insert?.insertPayload).toMatchObject({ checked_in_at: tappedAt })
      // The organizer sees it flagged as a late sync.
      expect(result.data!.checkin.flags.lateSync).toBe(true)
    })

    it('rejects a tap made after check-ins closed', async () => {
      tables.registrations = {
        singleResponse: { data: makeFinishedRideRegistration(), error: null },
      }

      const result = await checkInAtControl(TOKEN, {
        controlId: 'ctrl-1',
        checkedInAt: new Date().toISOString(),
      })

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/after check-ins closed/i)
      expect(fromCalls.find((c) => c.table === 'control_checkins')).toBeUndefined()
    })

    it('rejects any tap while the event is still more than two hours away', async () => {
      const upcoming = torontoNowParts(5 * 60 * 60 * 1000)
      const registration = makeRegistration()
      registration.events.event_date = upcoming.date
      registration.events.start_time = upcoming.time
      tables.registrations = { singleResponse: { data: registration, error: null } }

      const result = await checkInAtControl(TOKEN, {
        controlId: 'ctrl-1',
        checkedInAt: new Date().toISOString(),
      })

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/only accepted/i)
    })
  })

  it('accepts a checkedInAt inside the acceptance window (happy path)', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 12,
    })

    expect(result.success).toBe(true)
    expect(result.data!.checkin.controlId).toBe('ctrl-1')
    const insertCall = fromCalls.find((c) => c.table === 'control_checkins')
    expect(insertCall?.insertPayload).toMatchObject({ control_id: 'ctrl-1', method: 'gps' })
  })

  it('hands a successful check-in to the finish flow with elapsed time', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 12,
    })

    expect(result.success).toBe(true)
    expect(mockHandleFinish).toHaveBeenCalledTimes(1)
    const call = mockHandleFinish.mock.calls[0][0]
    expect(call.managementToken).toBe(TOKEN)
    expect(call.finishTime).toMatch(/^\d{1,3}:\d{2}$/)
    expect(call.rider.id).toBe('rider-1')
  })

  it('still calls the finish flow when the check-in already existed (idempotent retry)', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      maybeSingleResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
    })

    expect(result.success).toBe(true)
    expect(result.data!.alreadyExisted).toBe(true)
    expect(result.data!.upgradedFromManual).toBe(false)
    expect(mockHandleFinish).toHaveBeenCalledTimes(1)
  })

  it('reports "Failed to record check-in" when a 23505 conflict\'s row has vanished by the time of the fallback fetch', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      maybeSingleResponse: { data: null, error: null },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
    })

    expect(result.success).toBe(false)
    expect((result as { error?: string }).error).toBe('Failed to record check-in')
    expect(result.retryable).toBe(true)
  })

  it('atomically upgrades a recent manual check-in without replacing its timestamps', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const originalCheckedInAt = new Date(Date.now() - 30_000).toISOString()
    const originalReceivedAt = new Date(Date.now() - 20_000).toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      updateResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: originalCheckedInAt,
          received_at: originalReceivedAt,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      accuracyM: 8,
      expectedManualReceivedAt: originalReceivedAt,
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      alreadyExisted: true,
      upgradedFromManual: true,
      checkin: {
        checkedInAt: originalCheckedInAt,
        receivedAt: originalReceivedAt,
        method: 'gps',
      },
    })

    const update = fromCalls.find(
      (call) => call.table === 'control_checkins' && call.ops.includes('update')
    )
    expect(update?.eqArgs).toEqual(
      expect.arrayContaining([
        ['registration_id', 'reg-1'],
        ['control_id', 'ctrl-1'],
        ['method', 'manual'],
        ['received_at', originalReceivedAt],
      ])
    )
    expect(update?.gteArgs[0]?.[0]).toBe('received_at')
    expect(update?.updatePayload).toMatchObject({
      method: 'gps',
      lat: 43.65,
      lng: -79.38,
      accuracy_m: 8,
      location_failure_reason: null,
      location_failure_stage: null,
      location_failure_elapsed_ms: null,
      location_failure_context: null,
    })
    expect(update?.updatePayload).not.toHaveProperty('checked_in_at')
    expect(update?.updatePayload).not.toHaveProperty('received_at')
    // No INSERT or refetch is needed after the conditional UPDATE returns a row.
    expect(
      fromCalls.filter((call) => call.table === 'control_checkins' && call.ops.includes('single'))
    ).toHaveLength(0)
  })

  it('upgrades a pre-start first-control row whose recorded time is still ahead', async () => {
    // Riders tap the start control when they arrive, so the row's recorded
    // time is the official start — genuinely in the future while they wait.
    // A GPS retry echoes that server-issued time back and must not be
    // mistaken for a device clock claiming to be from the future.
    const soon = torontoNowParts(30 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = soon.date
    reg.events.start_time = soon.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }

    const recordedStart = computeEventStart(soon.date, soon.time).toISOString()
    const originalReceivedAt = new Date(Date.now() - 20_000).toISOString()
    tables.control_checkins = {
      updateResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: recordedStart,
          received_at: originalReceivedAt,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: recordedStart,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 8,
      expectedManualReceivedAt: originalReceivedAt,
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      upgradedFromManual: true,
      checkin: { checkedInAt: recordedStart, method: 'gps' },
    })
  })

  it('still rejects a first check-in claiming a time from the future', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      lat: 43.65,
      lng: -79.38,
    })

    expect(result.success).toBe(false)
    expect((result as { error?: string }).error).toBe('Check-in time is in the future')
  })

  it('does not let a stale GPS retry upgrade a replacement manual row', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const staleReceivedAt = new Date(Date.now() - 60_000).toISOString()
    const replacementReceivedAt = new Date(Date.now() - 10_000).toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      updateResponse: { data: null, error: null },
      maybeSingleResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: replacementReceivedAt,
          received_at: replacementReceivedAt,
          method: 'manual',
          distance_to_control_m: null,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      expectedManualReceivedAt: staleReceivedAt,
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      alreadyExisted: true,
      upgradedFromManual: false,
      checkin: { method: 'manual', receivedAt: replacementReceivedAt },
    })
    const update = fromCalls.find(
      (call) => call.table === 'control_checkins' && call.ops.includes('update')
    )
    expect(update?.eqArgs).toContainEqual(['received_at', staleReceivedAt])
  })

  it('does not recreate a manual row removed before a delayed GPS retry arrives', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const removedReceivedAt = new Date(Date.now() - 10_000).toISOString()
    tables.control_checkins = {
      updateResponse: { data: null, error: null },
      maybeSingleResponse: { data: null, error: null },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      expectedManualReceivedAt: removedReceivedAt,
    })

    expect(result.success).toBe(false)
    expect(result.retryable).toBeUndefined()
    expect(result.error).toMatch(/removed before gps could be added/i)
    expect(
      fromCalls.find((call) => call.table === 'control_checkins' && call.ops.includes('insert'))
    ).toBeUndefined()
  })

  it('does not upgrade a manual check-in after the rider window', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const oldReceivedAt = new Date(Date.now() - RIDER_UNDO_WINDOW_MS - 60_000).toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      updateResponse: { data: null, error: null },
      maybeSingleResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: oldReceivedAt,
          received_at: oldReceivedAt,
          method: 'manual',
          distance_to_control_m: null,
        },
        error: null,
      },
    }
    const before = Date.now()

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      expectedManualReceivedAt: oldReceivedAt,
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      alreadyExisted: true,
      upgradedFromManual: false,
      checkin: { method: 'manual', receivedAt: oldReceivedAt },
    })
    const update = fromCalls.find(
      (call) => call.table === 'control_checkins' && call.ops.includes('update')
    )
    const cutoff = new Date(update!.gteArgs[0][1] as string).getTime()
    expect(cutoff).toBeGreaterThanOrEqual(before - RIDER_UNDO_WINDOW_MS)
    expect(cutoff).toBeLessThanOrEqual(Date.now() - RIDER_UNDO_WINDOW_MS)
  })

  it('never downgrades an existing GPS check-in with a manual retry', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const original = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      maybeSingleResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: original,
          received_at: original,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      locationFailure: {
        reason: 'timeout',
        stage: 'high_accuracy',
        elapsedMs: 60_000,
        context: 'browser',
      },
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      alreadyExisted: true,
      upgradedFromManual: false,
      checkin: { method: 'gps' },
    })
    expect(
      fromCalls.find((call) => call.table === 'control_checkins' && call.ops.includes('update'))
    ).toBeUndefined()
  })

  it('never replaces an organizer check-in with a GPS retry', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = { singleResponse: { data: makeControlRow(), error: null } }
    const original = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: { data: null, error: { code: '23505' } },
      updateResponse: { data: null, error: null },
      maybeSingleResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: original,
          received_at: original,
          method: 'admin',
          distance_to_control_m: null,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      expectedManualReceivedAt: original,
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      alreadyExisted: true,
      upgradedFromManual: false,
      checkin: { method: 'admin' },
    })
    const update = fromCalls.find(
      (call) => call.table === 'control_checkins' && call.ops.includes('update')
    )
    expect(update?.eqArgs).toContainEqual(['method', 'manual'])
  })

  it('does not call the finish flow when the check-in fails', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    // Control belongs to a different event than the registration's.
    tables.event_controls = {
      singleResponse: { data: { ...makeControlRow(), event_id: 'other-evt' }, error: null },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
    })

    expect(result.success).toBe(false)
    expect(mockHandleFinish).not.toHaveBeenCalled()
  })

  it('treats an unreadable max control position as not-final but still records the check-in', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = {
      singleResponse: { data: makeControlRow(), error: null },
      // The event control-list query (run in parallel with the control
      // lookup, and the source of the max position) fails — same fallback
      // the old sequential query used: not final.
      listResponse: { data: null, error: { message: 'boom' } },
    }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
    })

    expect(result.success).toBe(true)
    expect(mockHandleFinish).toHaveBeenCalledTimes(1)
    expect(mockHandleFinish.mock.calls[0][0].isFinalControl).toBe(false)
  })
})

describe('checkInAtControl leg-control flags', () => {
  // Event started 3 hours ago. Leg 2's stored distances restart at 0 km, so
  // the window comes from the cumulative event distance: leg 1 tops out at
  // 40 km, making the leg-2 start control's window a 40 km one (closes 2h40m
  // in) and the next leg-2 control a 90 km one (opens 2h39m in, closes 6h in).
  function seedLegEvent() {
    const past = torontoNowParts(-3 * 60 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = past.date
    reg.events.start_time = past.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    return computeEventStart(past.date, past.time)
  }

  const legControlList = [
    { id: 'ctrl-l1a', position: 1, distance_km: 0, leg_rwgps_id: '101', leg_name: 'Leg 1: Base' },
    { id: 'ctrl-l1b', position: 2, distance_km: 40, leg_rwgps_id: '101', leg_name: 'Leg 1: Base' },
    {
      id: 'ctrl-l2',
      position: 3,
      distance_km: 0,
      leg_rwgps_id: '102',
      leg_name: 'Leg 2: Haliburton',
    },
    {
      id: 'ctrl-l2b',
      position: 4,
      distance_km: 50,
      leg_rwgps_id: '102',
      leg_name: 'Leg 2: Haliburton',
    },
  ]

  function seedLegCheckin(controlId: string, at: string) {
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: controlId,
          checked_in_at: at,
          received_at: at,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }
  }

  it('flags a leg-tagged check-in late against its cumulative-distance window', async () => {
    seedLegEvent()
    tables.event_controls = {
      singleResponse: {
        data: {
          ...makeControlRow(),
          id: 'ctrl-l2',
          position: 3,
          distance_km: 0,
          leg_name: 'Leg 2: Haliburton',
        },
        error: null,
      },
      listResponse: { data: legControlList, error: null },
    }
    const nowIso = new Date().toISOString()
    seedLegCheckin('ctrl-l2', nowIso)

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-l2',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 10,
    })

    expect(result.success).toBe(true)
    expect(result.data!.checkin.flags.late).toBe(true)
    expect(result.data!.checkin.flags.early).toBe(false)
  })

  it('leaves a leg-tagged check-in inside its cumulative-distance window unflagged', async () => {
    seedLegEvent()
    tables.event_controls = {
      singleResponse: {
        data: {
          ...makeControlRow(),
          id: 'ctrl-l2b',
          position: 4,
          distance_km: 50,
          leg_name: 'Leg 2: Haliburton',
        },
        error: null,
      },
      listResponse: { data: legControlList, error: null },
    }
    const nowIso = new Date().toISOString()
    seedLegCheckin('ctrl-l2b', nowIso)

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-l2b',
      checkedInAt: nowIso,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 10,
    })

    expect(result.success).toBe(true)
    expect(result.data!.checkin.flags.late).toBe(false)
    expect(result.data!.checkin.flags.early).toBe(false)
  })
})

describe('checkInAtControl first-control start-time clamp', () => {
  it('records a pre-start first-control check-in at the event start time', async () => {
    // Event starts 30 minutes from now — inside the 2h acceptance window.
    const soon = torontoNowParts(30 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = soon.date
    reg.events.start_time = soon.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    tables.event_controls = {
      singleResponse: { data: makeControlRow(), error: null }, // position 1, 0 km
      listResponse: { data: [{ ...makeControlRow(), position: 3 }], error: null },
    }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(), // tap: now, before the start
      lat: 43.65,
      lng: -79.38,
      accuracyM: 10,
    })

    expect(result.success).toBe(true)
    const insert = fromCalls.find((c) => c.table === 'control_checkins' && c.ops.includes('insert'))
    const expectedStart = computeEventStart(soon.date, soon.time)
    expect((insert!.insertPayload as { checked_in_at: string }).checked_in_at).toBe(
      expectedStart.toISOString()
    )
  })

  it('does not clamp a pre-start check-in at a later control', async () => {
    const soon = torontoNowParts(30 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = soon.date
    reg.events.start_time = soon.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    tables.event_controls = {
      singleResponse: {
        data: { ...makeControlRow(), id: 'ctrl-2', position: 2, distance_km: 100 },
        error: null,
      },
      listResponse: { data: [{ ...makeControlRow(), position: 3 }], error: null },
    }
    const tap = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-2',
          checked_in_at: tap,
          received_at: tap,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-2',
      checkedInAt: tap,
      lat: 43.65,
      lng: -79.38,
      accuracyM: 10,
    })

    expect(result.success).toBe(true)
    const insert = fromCalls.find((c) => c.table === 'control_checkins' && c.ops.includes('insert'))
    expect((insert!.insertPayload as { checked_in_at: string }).checked_in_at).toBe(tap)
  })

  it('clamps a pre-ride first-control check-in to the pre-ride start', async () => {
    const soon = torontoNowParts(45 * 60 * 1000)
    const reg = makeRegistration() // event itself started an hour ago
    reg.pre_ride_date = soon.date
    reg.pre_ride_start_time = `${soon.time}:00`
    tables.registrations = { singleResponse: { data: reg, error: null } }
    tables.event_controls = {
      singleResponse: { data: makeControlRow(), error: null },
      listResponse: { data: [{ ...makeControlRow(), position: 3 }], error: null },
    }
    const nowIso = new Date().toISOString()
    tables.control_checkins = {
      insertResponse: {
        data: {
          control_id: 'ctrl-1',
          checked_in_at: nowIso,
          received_at: nowIso,
          method: 'gps',
          distance_to_control_m: 0,
        },
        error: null,
      },
    }

    const result = await checkInAtControl(TOKEN, {
      controlId: 'ctrl-1',
      checkedInAt: new Date().toISOString(),
      lat: 43.65,
      lng: -79.38,
      accuracyM: 10,
    })

    expect(result.success).toBe(true)
    const insert = fromCalls.find((c) => c.table === 'control_checkins' && c.ops.includes('insert'))
    const expectedStart = computeEventStart(soon.date, soon.time)
    expect((insert!.insertPayload as { checked_in_at: string }).checked_in_at).toBe(
      expectedStart.toISOString()
    )
  })
})

describe('getBrevetCardByToken', () => {
  function seedHappyTables() {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = {
      listResponse: {
        data: [{ ...makeControlRow(), position: 1, notes: null }],
        error: null,
      },
    }
    tables.control_checkins = { listResponse: { data: [], error: null } }
  }

  it('returns the card when both queries succeed', async () => {
    seedHappyTables()

    const card = await getBrevetCardByToken(TOKEN)

    expect(card).not.toBeNull()
    expect(card!.controls.map((c) => c.id)).toEqual(['ctrl-1'])
    expect(card!.checkins).toEqual([])
  })

  it('throws (fails loud) when the controls query errors', async () => {
    seedHappyTables()
    tables.event_controls = { listResponse: { data: null, error: { message: 'boom' } } }

    await expect(getBrevetCardByToken(TOKEN)).rejects.toThrow()
  })

  it('throws (fails loud) when the check-ins query errors', async () => {
    seedHappyTables()
    tables.control_checkins = { listResponse: { data: null, error: { message: 'boom' } } }

    await expect(getBrevetCardByToken(TOKEN)).rejects.toThrow()
  })

  it('carries leg_name into the payload as legName', async () => {
    seedHappyTables()
    tables.event_controls = {
      listResponse: {
        data: [{ ...makeControlRow(), position: 1, notes: null, leg_name: 'Leg 1: Gravenhurst' }],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.controls[0].legName).toBe('Leg 1: Gravenhurst')
  })

  it('returns legName null for single-route controls', async () => {
    seedHappyTables()

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.controls[0].legName).toBeNull()
  })

  it("offsets leg-tagged control distances by previous legs' totals (cumulative event km)", async () => {
    seedHappyTables()
    tables.event_controls = {
      listResponse: {
        data: [
          {
            ...makeControlRow(),
            id: 'c1',
            position: 1,
            notes: null,
            distance_km: 0,
            leg_rwgps_id: '101',
            leg_name: 'Day 1',
          },
          {
            ...makeControlRow(),
            id: 'c2',
            position: 2,
            notes: null,
            distance_km: 205.3,
            leg_rwgps_id: '101',
            leg_name: 'Day 1',
          },
          {
            ...makeControlRow(),
            id: 'c3',
            position: 3,
            notes: null,
            distance_km: 0,
            leg_rwgps_id: '102',
            leg_name: 'Day 2',
          },
          {
            ...makeControlRow(),
            id: 'c4',
            position: 4,
            notes: null,
            distance_km: 96.9,
            leg_rwgps_id: '102',
            leg_name: 'Day 2',
          },
        ],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    // Route (per-leg) distances pass through; the cumulative event distance
    // rides alongside, only on legs 2+ (leg 1's would be identical).
    expect(card!.controls.map((c) => c.distanceKm)).toEqual([0, 205.3, 0, 96.9])
    expect(card!.controls.map((c) => c.overallDistanceKm)).toEqual([null, null, 205.3, 302.2])
  })

  it('passes single-route control distances through unchanged', async () => {
    seedHappyTables()
    tables.event_controls = {
      listResponse: {
        data: [{ ...makeControlRow(), position: 1, notes: null, distance_km: 55.5 }],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.controls[0].distanceKm).toBe(55.5)
    expect(card!.controls[0].overallDistanceKm).toBeNull()
  })

  it('computes leg-tagged control windows from the cumulative event distance', async () => {
    seedHappyTables()
    tables.event_controls = {
      listResponse: {
        data: [
          {
            ...makeControlRow(),
            id: 'c1',
            position: 1,
            notes: null,
            distance_km: 0,
            leg_rwgps_id: '101',
            leg_name: 'Day 1',
          },
          {
            ...makeControlRow(),
            id: 'c2',
            position: 2,
            notes: null,
            distance_km: 100.4,
            leg_rwgps_id: '101',
            leg_name: 'Day 1',
          },
          {
            ...makeControlRow(),
            id: 'c3',
            position: 3,
            notes: null,
            distance_km: 40,
            leg_rwgps_id: '102',
            leg_name: 'Day 2',
          },
        ],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    // The event runs on one clock from the start, so the leg-2 control's
    // window is the 140.4 km one, not the 40 km one its stored distance
    // would give.
    const expected = computeControlWindow(eventStart, 140.4, 200)
    expect(card!.controls[2].opensAt).toBe(expected.openAt.toISOString())
    expect(card!.controls[2].closesAt).toBe(expected.closeAt.toISOString())
  })

  it('keeps the computed window for single-route controls', async () => {
    seedHappyTables()

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.controls[0].opensAt).toEqual(expect.any(String))
    expect(card!.controls[0].closesAt).toEqual(expect.any(String))
  })

  it('derives late/early flags for leg-tagged taps from the cumulative window', async () => {
    // Event started 3 hours ago. Leg 1 tops out at 40 km, so leg 2's 0 km
    // start control carries a 40 km window (closed 2h40m in — the tap is
    // late) and its 50 km control a 90 km one (open 2h39m in, closing at
    // 6h — the tap is inside it).
    const past = torontoNowParts(-3 * 60 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = past.date
    reg.events.start_time = past.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    const nowIso = new Date().toISOString()
    tables.event_controls = {
      listResponse: {
        data: [
          {
            ...makeControlRow(),
            id: 'ctrl-l1a',
            position: 1,
            notes: null,
            distance_km: 0,
            leg_rwgps_id: '101',
            leg_name: 'Leg 1: Base',
          },
          {
            ...makeControlRow(),
            id: 'ctrl-l1b',
            position: 2,
            notes: null,
            distance_km: 40,
            leg_rwgps_id: '101',
            leg_name: 'Leg 1: Base',
          },
          {
            ...makeControlRow(),
            id: 'ctrl-l2',
            position: 3,
            notes: null,
            distance_km: 0,
            leg_rwgps_id: '102',
            leg_name: 'Leg 2: Haliburton',
          },
          {
            ...makeControlRow(),
            id: 'ctrl-l2b',
            position: 4,
            notes: null,
            distance_km: 50,
            leg_rwgps_id: '102',
            leg_name: 'Leg 2: Haliburton',
          },
        ],
        error: null,
      },
    }
    tables.control_checkins = {
      listResponse: {
        data: [
          {
            control_id: 'ctrl-l2',
            checked_in_at: nowIso,
            received_at: nowIso,
            method: 'gps',
            distance_to_control_m: 0,
          },
          {
            control_id: 'ctrl-l2b',
            checked_in_at: nowIso,
            received_at: nowIso,
            method: 'gps',
            distance_to_control_m: 0,
          },
        ],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.checkins).toHaveLength(2)
    expect(card!.checkins[0].flags).toMatchObject({ late: true, early: false })
    expect(card!.checkins[1].flags).toMatchObject({ late: false, early: false })
  })

  it('still derives the late flag for the same tap on a single-route control (non-vacuous)', async () => {
    // Identical setup to the leg test above but with leg_name null: the
    // window applies and the tap 3 hours after a 0 km control's start is late.
    const past = torontoNowParts(-3 * 60 * 60 * 1000)
    const reg = makeRegistration()
    reg.events.event_date = past.date
    reg.events.start_time = past.time
    tables.registrations = { singleResponse: { data: reg, error: null } }
    const nowIso = new Date().toISOString()
    tables.event_controls = {
      listResponse: {
        data: [{ ...makeControlRow(), position: 1, distance_km: 0, notes: null, leg_name: null }],
        error: null,
      },
    }
    tables.control_checkins = {
      listResponse: {
        data: [
          {
            control_id: 'ctrl-1',
            checked_in_at: nowIso,
            received_at: nowIso,
            method: 'gps',
            distance_to_control_m: 0,
          },
        ],
        error: null,
      },
    }

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.checkins[0].flags.late).toBe(true)
  })

  it('still returns null for an unknown token', async () => {
    tables.registrations = {
      singleResponse: { data: null, error: { code: 'PGRST116', message: 'not found' } },
    }

    expect(await getBrevetCardByToken(TOKEN)).toBeNull()
  })
})

describe('undoCheckin', () => {
  function seedFoundCheckin(over?: { method?: string; receivedAt?: string }) {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.control_checkins = {
      maybeSingleResponse: {
        data: {
          id: 'checkin-1',
          method: over?.method ?? 'gps',
          received_at: over?.receivedAt ?? new Date().toISOString(),
        },
        error: null,
      },
      deleteResponse: { data: null, error: null },
    }
  }

  it('deletes a recent, rider-recorded check-in', async () => {
    seedFoundCheckin()

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(true)
    const deleteCall = fromCalls.find(
      (c) => c.table === 'control_checkins' && c.ops.includes('delete')
    )
    expect(deleteCall).toBeDefined()
  })

  it('undo hands off to revertFinishIfFinalControl after a successful delete', async () => {
    seedFoundCheckin()
    // The undone control is the event's only (and thus final) control.
    tables.event_controls = {
      singleResponse: { data: { position: 1 }, error: null },
      maybeSingleResponse: { data: { position: 1 }, error: null },
    }

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(true)
    expect(mockRevertFinish).toHaveBeenCalledWith({
      eventId: 'evt-1',
      riderId: 'rider-1',
      isFinalControl: true,
    })
  })

  it('treats an unreadable max control position as not-final but still undoes', async () => {
    seedFoundCheckin()
    tables.event_controls = {
      singleResponse: { data: { position: 1 }, error: null },
      // The max-position query (run in parallel with the delete) fails —
      // same fallback the old sequential query used: not final.
      maybeSingleResponse: { data: null, error: { message: 'boom' } },
    }

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(true)
    expect(mockRevertFinish).toHaveBeenCalledWith(
      expect.objectContaining({ isFinalControl: false })
    )
  })

  it('undo does not call revert when the delete is rejected', async () => {
    seedFoundCheckin({
      receivedAt: new Date(Date.now() - RIDER_UNDO_WINDOW_MS - 60_000).toISOString(),
    })

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(mockRevertFinish).not.toHaveBeenCalled()
  })

  it('rejects when no check-in exists for the control', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.control_checkins = { maybeSingleResponse: { data: null, error: null } }

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/check-in not found/i)
  })

  it('refuses to remove an organizer (admin) check-in', async () => {
    seedFoundCheckin({ method: 'admin' })

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/organizer/i)
  })

  it('rejects once the undo window has passed (based on received_at)', async () => {
    seedFoundCheckin({
      receivedAt: new Date(Date.now() - RIDER_UNDO_WINDOW_MS - 60_000).toISOString(),
    })

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/undo window has passed/i)
  })

  it('rejects when the event is frozen (results submitted)', async () => {
    const reg = makeRegistration()
    reg.events.status = 'submitted'
    tables.registrations = { singleResponse: { data: reg, error: null } }
    tables.control_checkins = {
      maybeSingleResponse: {
        data: { id: 'checkin-1', method: 'gps', received_at: new Date().toISOString() },
        error: null,
      },
    }

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/submitted/i)
    // Frozen check is reached before the check-in is even looked up.
    expect(fromCalls.find((c) => c.table === 'control_checkins')).toBeUndefined()
  })

  it('rejects an unknown token', async () => {
    tables.registrations = {
      singleResponse: { data: null, error: { code: 'PGRST116', message: 'not found' } },
    }

    const result = await undoCheckin(TOKEN, { controlId: 'ctrl-1' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })
})

// ============================================================================
// Other riders' check-ins (roster) and the sharing preference
// ============================================================================

/** Is this from() call the roster query (filtered by event) rather than the rider's own rows? */
function isRosterCall(call: FromCall): boolean {
  return call.eqArgs.some(([column]) => column === 'event_controls.event_id')
}

function rosterRow(over: {
  registrationId: string
  controlId?: string
  minutesAgo: number
  firstName: string
  lastName?: string
  status?: string | null
  shareCheckins?: boolean | null
  hidden?: boolean | null
}) {
  return {
    control_id: over.controlId ?? 'ctrl-1',
    registration_id: over.registrationId,
    checked_in_at: new Date(Date.now() - over.minutesAgo * 60 * 1000).toISOString(),
    registrations: {
      status: over.status === undefined ? 'registered' : over.status,
      share_checkins: over.shareCheckins === undefined ? true : over.shareCheckins,
      riders: {
        first_name: over.firstName,
        last_name: over.lastName ?? 'Rider',
        hidden: over.hidden ?? false,
      },
    },
  }
}

describe('getBrevetCardByToken roster', () => {
  function seedCard(rosterRows: unknown[], own: unknown[] = []) {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = {
      listResponse: {
        data: [{ ...makeControlRow(), position: 1, notes: null }],
        error: null,
      },
    }
    tables.control_checkins = {
      listResponse: (call) =>
        isRosterCall(call) ? { data: rosterRows, error: null } : { data: own, error: null },
    }
  }

  it("lists other riders' shared check-ins in order of arrival, never the viewer's own", async () => {
    seedCard([
      rosterRow({ registrationId: 'reg-3', minutesAgo: 10, firstName: 'Alan', lastName: 'Turing' }),
      rosterRow({
        registrationId: 'reg-1',
        minutesAgo: 30,
        firstName: 'Ada',
        lastName: 'Lovelace',
      }),
      rosterRow({
        registrationId: 'reg-2',
        minutesAgo: 20,
        firstName: 'Grace',
        lastName: 'Hopper',
      }),
    ])

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.roster.map((entry) => entry.riderName)).toEqual(['Grace Hopper', 'Alan Turing'])
    expect(card!.roster.every((entry) => entry.controlId === 'ctrl-1')).toBe(true)
  })

  it('asks the database for registered, sharing, non-hidden riders on this event only', async () => {
    seedCard([])

    await getBrevetCardByToken(TOKEN)

    const rosterCall = fromCalls.find((c) => c.table === 'control_checkins' && isRosterCall(c))
    expect(rosterCall).toBeDefined()
    expect(rosterCall!.eqArgs).toEqual(
      expect.arrayContaining([
        ['event_controls.event_id', 'evt-1'],
        ['registrations.status', 'registered'],
        ['registrations.share_checkins', true],
        ['registrations.riders.hidden', false],
      ])
    )
  })

  it('still drops rows the sharing rules exclude, even if the query returned them', async () => {
    seedCard([
      rosterRow({
        registrationId: 'reg-2',
        minutesAgo: 5,
        firstName: 'Opted',
        shareCheckins: false,
      }),
      rosterRow({ registrationId: 'reg-3', minutesAgo: 5, firstName: 'Hidden', hidden: true }),
      rosterRow({ registrationId: 'reg-4', minutesAgo: 5, firstName: 'Gone', status: 'cancelled' }),
      rosterRow({
        registrationId: 'reg-5',
        minutesAgo: 5,
        firstName: 'Unset',
        shareCheckins: null,
      }),
      // A row without the embedded registration (older mock shape) has no
      // one to attribute it to.
      { control_id: 'ctrl-1', registration_id: 'reg-6', checked_in_at: new Date().toISOString() },
      rosterRow({ registrationId: 'reg-7', minutesAgo: 5, firstName: 'Shown' }),
    ])

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.roster.map((entry) => entry.riderName)).toEqual(['Shown Rider'])
  })

  it('drops roster rows for controls that are no longer on the event', async () => {
    seedCard([
      rosterRow({ registrationId: 'reg-2', minutesAgo: 5, firstName: 'Kept' }),
      rosterRow({
        registrationId: 'reg-3',
        minutesAgo: 5,
        firstName: 'Orphan',
        controlId: 'ctrl-gone',
      }),
    ])

    const card = await getBrevetCardByToken(TOKEN)

    expect(card!.roster.map((entry) => entry.riderName)).toEqual(['Kept Rider'])
  })

  it('renders the card without other riders when the roster query fails', async () => {
    tables.registrations = { singleResponse: { data: makeRegistration(), error: null } }
    tables.event_controls = {
      listResponse: { data: [{ ...makeControlRow(), position: 1, notes: null }], error: null },
    }
    tables.control_checkins = {
      listResponse: (call) =>
        isRosterCall(call)
          ? { data: null, error: { message: 'boom', code: '57014' } }
          : { data: [], error: null },
    }

    const card = await getBrevetCardByToken(TOKEN)

    expect(card).not.toBeNull()
    expect(card!.roster).toEqual([])
    expect(card!.controls).toHaveLength(1)
  })

  it('reports the sharing preference and whether the rider may share at all', async () => {
    seedCard([])
    const card = await getBrevetCardByToken(TOKEN)
    expect(card!.registration.shareCheckins).toBe(true)
    expect(card!.rider.canShareCheckins).toBe(true)

    const reg = makeRegistration() as ReturnType<typeof makeRegistration> & {
      share_checkins?: boolean
      riders: { hidden?: boolean }
    }
    reg.share_checkins = false
    reg.riders.hidden = true
    tables.registrations = { singleResponse: { data: reg, error: null } }
    const optedOut = await getBrevetCardByToken(TOKEN)
    expect(optedOut!.registration.shareCheckins).toBe(false)
    expect(optedOut!.rider.canShareCheckins).toBe(false)
  })
})

describe('getCheckinRoster', () => {
  it("returns the other riders' shared check-ins for the token's event", async () => {
    tables.registrations = {
      singleResponse: { data: { id: 'reg-1', events: { id: 'evt-1' } }, error: null },
    }
    tables.control_checkins = {
      listResponse: {
        data: [
          rosterRow({
            registrationId: 'reg-1',
            minutesAgo: 9,
            firstName: 'Ada',
            lastName: 'Lovelace',
          }),
          rosterRow({
            registrationId: 'reg-2',
            minutesAgo: 3,
            firstName: 'Grace',
            lastName: 'Hopper',
          }),
        ],
        error: null,
      },
    }

    const result = await getCheckinRoster(TOKEN)

    expect(result.success).toBe(true)
    expect(result.data!.map((entry) => entry.riderName)).toEqual(['Grace Hopper'])
    const rosterCall = fromCalls.find((c) => c.table === 'control_checkins')
    expect(rosterCall!.eqArgs).toEqual(
      expect.arrayContaining([
        ['event_controls.event_id', 'evt-1'],
        ['registrations.share_checkins', true],
      ])
    )
  })

  it('rejects an unknown token without touching check-ins', async () => {
    tables.registrations = { singleResponse: { data: null, error: { code: 'PGRST116' } } }

    const result = await getCheckinRoster('nope')

    expect(result.success).toBe(false)
    expect(fromCalls.some((c) => c.table === 'control_checkins')).toBe(false)
  })

  it('is rate limited per token', async () => {
    mockIsRateLimited.mockReturnValue(true)

    const result = await getCheckinRoster(TOKEN)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/too many/i)
    expect(fromCalls).toHaveLength(0)
  })
})

describe('setCheckinSharing', () => {
  it('writes the preference to the registration found by token', async () => {
    tables.registrations = {
      singleResponse: { data: { id: 'reg-1' }, error: null },
      updateResponse: { data: null, error: null },
    }

    const result = await setCheckinSharing(TOKEN, { share: false })

    expect(result.success).toBe(true)
    const update = fromCalls.find((c) => c.table === 'registrations' && c.ops.includes('update'))
    expect(update).toBeDefined()
    expect(update!.updatePayload).toEqual({ share_checkins: false })
    expect(update!.eqArgs).toEqual([['id', 'reg-1']])
  })

  it('rejects anything but a boolean', async () => {
    const result = await setCheckinSharing(TOKEN, { share: 'yes' as unknown as boolean })

    expect(result.success).toBe(false)
    expect(fromCalls).toHaveLength(0)
  })

  it('rejects an unknown token', async () => {
    tables.registrations = { singleResponse: { data: null, error: { code: 'PGRST116' } } }

    const result = await setCheckinSharing('nope', { share: true })

    expect(result.success).toBe(false)
    expect(fromCalls.some((c) => c.ops.includes('update'))).toBe(false)
  })

  it('reports a failed write', async () => {
    tables.registrations = {
      singleResponse: { data: { id: 'reg-1' }, error: null },
      updateResponse: { data: null, error: { message: 'boom', code: '57014' } },
    }

    const result = await setCheckinSharing(TOKEN, { share: true })

    expect(result.success).toBe(false)
  })

  it('is rate limited per token', async () => {
    mockIsRateLimited.mockReturnValue(true)

    const result = await setCheckinSharing(TOKEN, { share: true })

    expect(result.success).toBe(false)
    expect(fromCalls).toHaveLength(0)
  })
})

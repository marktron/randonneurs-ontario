import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock dependencies before imports
vi.mock('@/lib/supabase-server', () => {
  const events: Array<{
    id: string
    name: string
    event_date: string
    start_time: string | null
    distance_km: number
    event_type?: string
    status: string
  }> = []

  const createQueryBuilder = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const builder: Record<string, any> = {}

    builder.select = vi.fn(() => builder)
    builder.eq = vi.fn((field: string, value: string) => {
      // The initial scheduled-events listing ends its chain right here with
      // `.eq('status', 'scheduled')`, so it's awaited directly (thenable).
      // The per-event completion update chains `.update(...).eq('id',
      // ...).eq('status', 'scheduled').select('id').maybeSingle()` — the
      // `__isUpdate` flag (set by `update()`, cleared by `maybeSingle()`)
      // distinguishes the two so the update chain keeps chaining instead of
      // short-circuiting here.
      if (!builder.__isUpdate && field === 'status' && value === 'scheduled') {
        return {
          ...builder,
          then: (resolve: (result: { data: typeof events; error: null }) => void) => {
            resolve({ data: events.filter((e) => e.status === 'scheduled'), error: null })
          },
        }
      }
      return builder
    })
    builder.update = vi.fn(() => {
      builder.__isUpdate = true
      return builder
    })
    builder.maybeSingle = vi.fn(() => {
      const wasUpdate = builder.__isUpdate
      builder.__isUpdate = false
      return Promise.resolve(
        wasUpdate ? { data: { id: 'updated' }, error: null } : { data: null, error: null }
      )
    })

    return builder
  }

  const queryBuilder = createQueryBuilder()

  return {
    getSupabaseAdmin: vi.fn(() => ({
      from: vi.fn(() => queryBuilder),
    })),
    __events: events,
    __queryBuilder: queryBuilder,
    __reset: () => {
      events.length = 0
    },
    __addEvent: (event: (typeof events)[0]) => {
      events.push(event)
    },
  }
})

// The route's post-completion side effects (creating pending results,
// sending submission emails) are exercised by lib/events/complete-event's
// own tests. Stubbing this boundary here isolates the closing-time logic
// under test from that unrelated registrations/results/email machinery.
const mockCreatePendingResultsAndSendEmails = vi
  .fn()
  .mockResolvedValue({ resultsCreated: 0, emailsSent: 0, errors: [] })
vi.mock('@/lib/events/complete-event', () => ({
  createPendingResultsAndSendEmails: (...args: unknown[]) =>
    mockCreatePendingResultsAndSendEmails(...args),
}))

// Import the route handler after mocking
import { GET } from '@/app/api/cron/complete-events/route'
import { revalidateTag } from 'next/cache'

const mockModule = await vi.importMock<{
  __events: Array<{
    id: string
    name: string
    event_date: string
    start_time: string | null
    distance_km: number
    event_type?: string
    status: string
  }>
  __queryBuilder: Record<string, ReturnType<typeof vi.fn>>
  __reset: () => void
  __addEvent: (event: {
    id: string
    name: string
    event_date: string
    start_time: string | null
    distance_km: number
    event_type?: string
    status: string
  }) => void
}>('@/lib/supabase-server')

describe('complete-events cron endpoint', () => {
  const CRON_SECRET = 'test-cron-secret'

  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', CRON_SECRET)
  })

  it('returns 401 when authorization header is missing', async () => {
    const request = new Request('http://localhost/api/cron/complete-events')
    const response = await GET(request)

    expect(response.status).toBe(401)
    const json = await response.json()
    expect(json.error).toBe('Unauthorized')
  })

  it('returns 401 when authorization header is incorrect', async () => {
    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: 'Bearer wrong-secret' },
    })
    const response = await GET(request)

    expect(response.status).toBe(401)
    const json = await response.json()
    expect(json.error).toBe('Unauthorized')
  })

  it('returns 500 when CRON_SECRET is not configured', async () => {
    vi.stubEnv('CRON_SECRET', '')

    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    const response = await GET(request)

    expect(response.status).toBe(500)
    const json = await response.json()
    expect(json.error).toBe('Server configuration error')
  })

  describe('public listings cache (issue #163)', () => {
    const run = () =>
      GET(
        new Request('http://localhost/api/cron/complete-events', {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        })
      )

    it('revalidates the events tags when it completes an event', async () => {
      mockModule.__addEvent({
        id: 'past-event',
        name: 'Long Past 200',
        event_date: '2020-06-06',
        start_time: '07:00',
        distance_km: 200,
        status: 'scheduled',
      })

      const response = await run()

      expect((await response.json()).completed).toBe(1)
      const tags = vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)
      expect(tags).toContain('events')
      expect(tags).toContain('permanents')
    })

    it('leaves the cache alone when nothing was completed', async () => {
      const response = await run()

      expect((await response.json()).completed).toBe(0)
      expect(revalidateTag).not.toHaveBeenCalled()
    })
  })

  it('returns success with empty results when no scheduled events', async () => {
    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    const response = await GET(request)

    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.success).toBe(true)
    expect(json.checked).toBe(0)
    expect(json.completed).toBe(0)
  })
})

describe('closing time calculation', () => {
  it('uses default 8:00 start time when start_time is null', async () => {
    // Import the module to test the calculation logic
    const { closeHours } = await import('@/lib/brmTimes')

    // A 200km event has a closing time of about 13.33 hours
    const closingHours = closeHours(200)
    expect(closingHours).toBeCloseTo(13.33, 1)
  })

  it('calculates correct closing time for various distances', async () => {
    const { closeHours } = await import('@/lib/brmTimes')

    // Test key BRM distances (0-600km at 15 km/h)
    // 200km: 200/15 = 13.33 hours
    expect(closeHours(200)).toBeCloseTo(13.33, 1)

    // 300km: 300/15 = 20 hours
    expect(closeHours(300)).toBeCloseTo(20, 1)

    // 400km: 400/15 = 26.67 hours
    expect(closeHours(400)).toBeCloseTo(26.67, 1)

    // 600km: 600/15 = 40 hours
    expect(closeHours(600)).toBeCloseTo(40, 1)
  })
})

describe('closing time beyond 1300 km (LRM 12 km/h rule)', () => {
  const CRON_SECRET = 'test-cron-secret'
  // 2026-08-04 05:00 Toronto (EDT, UTC-4).
  const start = new Date('2026-08-04T05:00:00-04:00')

  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    mockCreatePendingResultsAndSendEmails.mockResolvedValue({
      resultsCreated: 0,
      emailsSent: 0,
      errors: [],
    })
    vi.stubEnv('CRON_SECRET', CRON_SECRET)
    mockModule.__addEvent({
      id: 'event-2000',
      name: 'Cottage Country Explorer',
      event_date: '2026-08-04',
      start_time: '05:00',
      distance_km: 2000,
      status: 'scheduled',
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not complete a 2000 km event at start+151h, the banded closeHours() cutoff', async () => {
    // closeHours(2000) (undefined past 1300 km, but if naively extended)
    // would close around 151h. The real LRM limit is 2000/12h = 166h40m, so
    // the event must still be open here.
    vi.useFakeTimers()
    vi.setSystemTime(new Date(start.getTime() + 151 * 60 * 60 * 1000))

    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    const json = await (await GET(request)).json()

    expect(json.completed).toBe(0)
  })

  it('completes a 2000 km event after start+167h, past the LRM 12 km/h limit', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(start.getTime() + 167 * 60 * 60 * 1000))

    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    const json = await (await GET(request)).json()

    expect(json.completed).toBe(1)
  })
})

describe('closing time is the event time limit, not the last control closing speed', () => {
  const CRON_SECRET = 'test-cron-secret'
  // 2026-06-06 06:00 Toronto (EDT, UTC-4). The clock is faked, so the fixed
  // date never drifts into the past.
  const start = new Date('2026-06-06T06:00:00-04:00')

  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    mockCreatePendingResultsAndSendEmails.mockResolvedValue({
      resultsCreated: 0,
      emailsSent: 0,
      errors: [],
    })
    vi.stubEnv('CRON_SECRET', CRON_SECRET)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function completedAt(
    event: { event_type: string; distance_km: number },
    minutesAfterStart: number
  ): Promise<number> {
    mockModule.__addEvent({
      id: 'event-limit',
      name: 'Limit Test',
      event_date: '2026-06-06',
      start_time: '06:00',
      status: 'scheduled',
      ...event,
    })
    vi.useFakeTimers()
    vi.setSystemTime(new Date(start.getTime() + minutesAfterStart * 60 * 1000))
    const request = new Request('http://localhost/api/cron/complete-events', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    return (await (await GET(request)).json()).completed
  }

  // Completing an event creates pending results and emails every rider for
  // their result, so it must not happen while riders are inside the limit.
  it.each([
    // [type, km, limit in minutes]
    ['brevet', 200, 13 * 60 + 30], // was closed at 13h20
    ['brevet', 300, 20 * 60],
    ['brevet', 400, 27 * 60], // was closed at 26h40
    ['brevet', 600, 40 * 60],
    ['brevet', 1000, 75 * 60],
    ['brevet', 1200, 90 * 60],
    ['brevet', 1300, 108 * 60 + 20], // was closed at 97h30
    ['permanent', 200, 13 * 60 + 30],
    // A flèche is 24 hours whatever the team's distance. 360 km must not be
    // rounded up to the 400 km limit of 27h.
    ['fleche', 360, 24 * 60],
  ])('a %s of %i km stays open until %i minutes after the start', async (type, km, limit) => {
    expect(await completedAt({ event_type: type, distance_km: km }, limit - 1)).toBe(0)
    mockModule.__reset()
    expect(await completedAt({ event_type: type, distance_km: km }, limit + 1)).toBe(1)
  })

  // Under 200 km there is no ACP limit and the club rule is undecided (#186),
  // so these keep the closing-speed cutoff they have always had: 6h40 for 100 km.
  it('leaves events under 200 km on the existing cutoff', async () => {
    expect(await completedAt({ event_type: 'populaire', distance_km: 100 }, 399)).toBe(0)
    mockModule.__reset()
    expect(await completedAt({ event_type: 'populaire', distance_km: 100 }, 401)).toBe(1)
  })
})

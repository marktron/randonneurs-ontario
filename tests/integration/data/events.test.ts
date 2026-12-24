import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Integration tests for event data fetching functions.
 *
 * These tests focus on:
 * 1. Data transformation
 * 2. Error handling with graceful degradation
 * 3. Empty state handling
 * 4. Query building logic
 */

// Shared query builder + client mocks, hoisted so both the `@/lib/supabase`
// and `@/lib/supabase-server` mock factories (and the test bodies below) can
// reference the same instances. Draft-preview reads swap between the anon
// (`getSupabase`) and admin (`getSupabaseAdmin`) client depending on the
// flag, but both return the same builder here, so assertions on the builder
// work regardless of which client served the call; assertions on the two
// client mocks themselves confirm which one was actually used.
const { queryBuilder, rpcMock, getSupabaseMock, getSupabaseAdminMock } = vi.hoisted(() => {
  const createQueryBuilder = () => {
    const builder: Record<string, ReturnType<typeof vi.fn>> = {}
    // Include ALL methods that might be called in query chains
    const methods = [
      'select',
      'eq',
      'neq',
      'gte',
      'lte',
      'gt',
      'lt',
      'not',
      'or',
      'in',
      'order',
      'limit',
      'range',
      'single',
      'maybeSingle',
      'insert',
      'update',
      'delete',
    ]

    methods.forEach((method) => {
      builder[method] = vi.fn(() => builder)
    })

    builder.then = vi.fn((resolve) => {
      resolve({ data: [], error: null })
    })
    builder.single = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } })

    return builder
  }

  const queryBuilder = createQueryBuilder()
  // Shared RPC mock - created once and reused
  const rpcMock = vi.fn().mockResolvedValue({ data: [], error: null })
  const getSupabaseMock = vi.fn(() => ({
    from: vi.fn(() => queryBuilder),
    rpc: rpcMock,
  }))
  const getSupabaseAdminMock = vi.fn(() => ({
    from: vi.fn(() => queryBuilder),
    rpc: rpcMock,
  }))

  return { queryBuilder, rpcMock, getSupabaseMock, getSupabaseAdminMock }
})

// Mock dependencies before imports
vi.mock('@/lib/supabase', () => {
  return {
    getSupabase: getSupabaseMock,
    __queryBuilder: queryBuilder,
    __rpcMock: rpcMock,
    __reset: () => {
      // Use mockReset to clear implementation queue, then set default
      queryBuilder.then.mockReset()
      queryBuilder.then.mockImplementation((resolve) => {
        resolve({ data: [], error: null })
      })
      queryBuilder.single.mockReset()
      queryBuilder.single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
      rpcMock.mockReset()
      rpcMock.mockResolvedValue({ data: [], error: null })
      getSupabaseMock.mockClear()
      getSupabaseAdminMock.mockClear()
    },
    __mockEventsFound: (events: unknown[]) => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: events, error: null })
      })
    },
    __mockEventsEmpty: () => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: [], error: null })
      })
    },
    __mockEventFound: (event: unknown) => {
      queryBuilder.single.mockResolvedValueOnce({ data: event, error: null })
    },
    __mockEventNotFound: () => {
      queryBuilder.single.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    },
    __mockQueryError: (error: unknown) => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: null, error })
      })
    },
    __mockRpcResponse: (data: unknown) => {
      rpcMock.mockResolvedValueOnce({ data, error: null })
    },
    __mockRpcError: (error: unknown) => {
      rpcMock.mockResolvedValueOnce({ data: null, error })
    },
  }
})

// Admin (service-role) client used by the draft-preview reads when
// SHOW_DRAFT_EVENTS is enabled. Returns the same queryBuilder as the anon
// client above so assertions on the builder don't need to know which client
// served the call.
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}))

vi.mock('react', () => ({
  cache: vi.fn((fn) => fn),
}))

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn) => fn),
}))

vi.mock('@/lib/chapter-config', () => ({
  getDbSlug: vi.fn((slug: string) => {
    const mapping: Record<string, string> = {
      toronto: 'toronto',
      'simcoe-muskoka': 'simcoe',
      ottawa: 'ottawa',
      huron: 'huron',
    }
    return mapping[slug] || null
  }),
  getUrlSlugFromDbSlug: vi.fn((slug: string) => {
    const mapping: Record<string, string> = {
      toronto: 'toronto',
      simcoe: 'simcoe-muskoka',
      ottawa: 'ottawa',
      huron: 'huron',
    }
    return mapping[slug] || slug
  }),
  getChapterInfo: vi.fn((slug: string) => ({ name: 'Test Chapter', slug })),
  getAllChapterSlugs: vi.fn(() => ['toronto', 'ottawa', 'simcoe-muskoka', 'huron']),
}))

vi.mock('@/lib/utils', () => ({
  formatEventType: vi.fn((type: string) => {
    const mapping: Record<string, string> = {
      brevet: 'Brevet',
      populaire: 'Populaire',
      fleche: 'Fleche',
      permanent: 'Permanent',
    }
    return mapping[type] || type
  }),
}))

vi.mock('@/lib/errors', () => ({
  handleDataError: vi.fn((error, context, fallback) => fallback),
}))

// Import after mocks
import {
  getEventsByChapter,
  getAllUpcomingEvents,
  getPermanentEvents,
  getEventBySlug,
  getRegisteredRiders,
} from '@/lib/data/events'
import { unstable_cache } from 'next/cache'

const mockModule = await vi.importMock<{
  __queryBuilder: Record<string, ReturnType<typeof vi.fn>>
  __rpcMock: ReturnType<typeof vi.fn>
  __reset: () => void
  __mockEventsFound: (events: unknown[]) => void
  __mockEventsEmpty: () => void
  __mockEventFound: (event: unknown) => void
  __mockEventNotFound: () => void
  __mockQueryError: (error: unknown) => void
  __mockRpcResponse: (data: unknown) => void
  __mockRpcError: (error: unknown) => void
}>('@/lib/supabase')

describe('getEventsByChapter', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    // Pin the flag off explicitly - see the "draft preview flag" describe
    // below for why an ambient SHOW_DRAFT_EVENTS=true would otherwise
    // break the "filters for scheduled and cancelled events" assertion.
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns empty array for invalid chapter slug', async () => {
    const result = await getEventsByChapter('invalid-chapter')

    expect(result).toEqual([])
  })

  it('returns empty array when no events found', async () => {
    mockModule.__mockEventsEmpty()

    const result = await getEventsByChapter('toronto')

    expect(result).toEqual([])
  })

  it('transforms events correctly', async () => {
    const mockEvents = [
      {
        id: 'event-1',
        slug: 'spring-200-2025',
        event_date: '2025-05-15',
        name: 'Spring 200',
        event_type: 'brevet',
        distance_km: 200,
        start_location: 'Toronto',
        start_time: '08:00',
        public_registrations: [{ count: 5 }],
        routes: { rwgps_id: null, rwgps_collection_id: '8387874' },
      },
    ]

    mockModule.__mockEventsFound(mockEvents)

    const result = await getEventsByChapter('toronto')

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('event-1')
    expect(result[0].name).toBe('Spring 200')
    expect(result[0].type).toBe('Brevet')
    expect(result[0].distance).toBe('200')
    expect(result[0].registeredCount).toBe(5)
    expect(result[0].rwgpsCollectionId).toBe('8387874')
  })

  it('handles missing optional fields', async () => {
    const mockEvents = [
      {
        id: 'event-1',
        slug: 'spring-200-2025',
        event_date: '2025-05-15',
        name: 'Spring 200',
        event_type: 'brevet',
        distance_km: 200,
        start_location: null,
        start_time: null,
        public_registrations: [],
      },
    ]

    mockModule.__mockEventsFound(mockEvents)

    const result = await getEventsByChapter('toronto')

    expect(result[0].startLocation).toBe('')
    expect(result[0].startTime).toBe('08:00')
    expect(result[0].registeredCount).toBe(0)
    expect(result[0].rwgpsCollectionId).toBeNull()
  })

  it('handles query errors gracefully', async () => {
    mockModule.__mockQueryError({
      message: 'Database error',
    })

    const result = await getEventsByChapter('toronto')

    expect(result).toEqual([])
  })

  it('filters for scheduled and cancelled events', async () => {
    mockModule.__mockEventsEmpty()

    await getEventsByChapter('toronto')

    // Verify query filters include both scheduled and cancelled
    expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', ['scheduled', 'cancelled'])
  })

  it('excludes permanent events', async () => {
    mockModule.__mockEventsEmpty()

    await getEventsByChapter('toronto')

    // Verify permanent events are excluded
    expect(mockModule.__queryBuilder.neq).toHaveBeenCalledWith('event_type', 'permanent')
  })

  it('includes fleche events from all chapters', async () => {
    // First query: chapter events
    mockModule.__mockEventsFound([
      {
        id: 'event-1',
        slug: 'spring-200-2025',
        event_date: '2025-05-15',
        name: 'Spring 200',
        event_type: 'brevet',
        distance_km: 200,
        start_location: 'Toronto',
        start_time: '08:00',
        public_registrations: [{ count: 3 }],
      },
    ])
    // Second query: fleche events
    mockModule.__mockEventsFound([
      {
        id: 'fleche-1',
        slug: 'fleche-2025',
        event_date: '2025-04-19',
        name: 'Flèche',
        event_type: 'fleche',
        distance_km: 360,
        start_location: 'Various',
        start_time: '06:00',
        public_registrations: [{ count: 8 }],
      },
    ])

    const result = await getEventsByChapter('toronto')

    expect(result).toHaveLength(2)
    // Sorted by date: fleche (April) before brevet (May)
    expect(result[0].id).toBe('fleche-1')
    expect(result[0].type).toBe('Fleche')
    expect(result[1].id).toBe('event-1')
    expect(result[1].type).toBe('Brevet')
  })
})

describe('getAllUpcomingEvents', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    // Pin the flag off explicitly - see the "draft preview flag" describe
    // below for why an ambient SHOW_DRAFT_EVENTS=true would otherwise
    // break the "filters for scheduled and cancelled events" assertion.
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('filters for scheduled and cancelled events', async () => {
    mockModule.__mockEventsEmpty()

    await getAllUpcomingEvents()

    // Verify query filters include both scheduled and cancelled
    expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', ['scheduled', 'cancelled'])
  })
})

describe('getPermanentEvents', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns empty array when no permanent events found', async () => {
    mockModule.__mockEventsEmpty()

    const result = await getPermanentEvents()

    expect(result).toEqual([])
  })

  it('transforms permanent events correctly', async () => {
    const mockEvents = [
      {
        id: 'event-1',
        slug: 'permanent-200',
        event_date: '2025-06-01',
        name: 'Permanent 200',
        event_type: 'permanent',
        distance_km: 200,
        start_location: 'Toronto',
        start_time: '09:00',
        public_registrations: [{ count: 2 }],
      },
    ]

    mockModule.__mockEventsFound(mockEvents)

    const result = await getPermanentEvents()

    expect(result).toHaveLength(1)
    expect(result[0].type).toBe('Permanent')
  })

  it('filters for permanent event type', async () => {
    mockModule.__mockEventsEmpty()

    await getPermanentEvents()

    expect(mockModule.__queryBuilder.eq).toHaveBeenCalledWith('event_type', 'permanent')
  })

  it('filters for scheduled and cancelled events', async () => {
    mockModule.__mockEventsEmpty()

    await getPermanentEvents()

    // Verify query filters include both scheduled and cancelled
    expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', ['scheduled', 'cancelled'])
  })
})

describe('getEventBySlug', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    // Pin the flag off explicitly - see the "draft preview flag" describe
    // below for why an ambient SHOW_DRAFT_EVENTS=true would otherwise
    // break the "excludes draft events" assertion below.
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns null when event not found', async () => {
    mockModule.__mockEventNotFound()

    const result = await getEventBySlug('non-existent-event')

    expect(result).toBeNull()
  })

  it('excludes draft events from the slug lookup', async () => {
    mockModule.__mockEventNotFound()

    await getEventBySlug('some-draft-slug')

    expect(mockModule.__queryBuilder.neq).toHaveBeenCalledWith('status', 'draft')
  })

  it('returns event details with relations', async () => {
    const mockEvent = {
      id: 'event-1',
      slug: 'spring-200-2025',
      name: 'Spring 200',
      event_date: '2025-05-15',
      start_time: '08:00',
      start_location: 'Toronto',
      distance_km: 200,
      event_type: 'brevet',
      description: 'Test description',
      image_url: 'https://example.com/image.jpg',
      chapters: {
        name: 'Toronto',
        slug: 'toronto',
      },
      routes: {
        slug: 'toronto-200',
        rwgps_id: '12345678',
        cue_sheet_url: 'https://example.com/cue.pdf',
      },
    }

    mockModule.__mockEventFound(mockEvent)

    const result = await getEventBySlug('spring-200-2025')

    expect(result).not.toBeNull()
    if (result) {
      expect(result.name).toBe('Spring 200')
      expect(result.chapterName).toBe('Toronto')
      expect(result.rwgpsId).toBe('12345678')
      expect(result.routeSlug).toBe('toronto-200')
    }
  })

  it('handles missing optional relations', async () => {
    const mockEvent = {
      id: 'event-1',
      slug: 'spring-200-2025',
      name: 'Spring 200',
      event_date: '2025-05-15',
      start_time: null,
      start_location: null,
      distance_km: 200,
      event_type: 'brevet',
      description: null,
      image_url: null,
      chapters: null,
      routes: null,
    }

    mockModule.__mockEventFound(mockEvent)

    const result = await getEventBySlug('spring-200-2025')

    expect(result).not.toBeNull()
    if (result) {
      expect(result.startTime).toBe('08:00')
      expect(result.startLocation).toBe('')
      expect(result.rwgpsId).toBeNull()
      expect(result.routeSlug).toBeNull()
    }
  })
})

describe('getRegisteredRiders', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns empty array when no riders registered', async () => {
    mockModule.__mockRpcResponse([])

    const result = await getRegisteredRiders('event-1')

    expect(result).toEqual([])
  })

  it('transforms registered riders correctly', async () => {
    const mockRiders = [
      {
        first_name: 'John',
        last_name: 'Doe',
        share_registration: true,
        slug: 'john-doe',
      },
      {
        first_name: 'Jane',
        last_name: 'Smith',
        share_registration: false,
        slug: 'jane-smith',
      },
    ]

    mockModule.__mockRpcResponse(mockRiders)

    const result = await getRegisteredRiders('event-1')

    expect(result).toHaveLength(2)
    expect(result[0].name).toBe('John Doe')
    expect(result[0].slug).toBe('john-doe')
    expect(result[1].name).toBe('Anonymous')
    // Anonymous riders must never carry a slug, even if the RPC row had one
    expect(result[1]).toEqual({ name: 'Anonymous' })
  })

  it('returns a null slug when a shared rider has no slug', async () => {
    mockModule.__mockRpcResponse([
      { first_name: 'Sam', last_name: 'Lee', share_registration: true, slug: null },
    ])

    const result = await getRegisteredRiders('event-1')

    expect(result).toEqual([{ name: 'Sam Lee', slug: null }])
  })

  it('handles RPC errors gracefully', async () => {
    mockModule.__mockRpcError({ message: 'RPC error' })

    const result = await getRegisteredRiders('event-1')

    expect(result).toEqual([])
  })
})

describe('draft preview flag (SHOW_DRAFT_EVENTS)', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    // Pin the flag off explicitly - a developer's shell may already export
    // SHOW_DRAFT_EVENTS=true, which would otherwise make the "when
    // disabled (default)" assertions below fail depending on the
    // environment this suite runs in. The "when enabled" block's own
    // beforeEach overrides this with 'true'.
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('when disabled (default)', () => {
    it('getEventsByChapter keeps the scheduled/cancelled filter and the public client', async () => {
      mockModule.__mockEventsEmpty()

      await getEventsByChapter('toronto')

      expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', [
        'scheduled',
        'cancelled',
      ])
      expect(getSupabaseMock).toHaveBeenCalled()
      expect(getSupabaseAdminMock).not.toHaveBeenCalled()
    })

    it('getAllUpcomingEvents keeps the scheduled/cancelled filter and the public client', async () => {
      mockModule.__mockEventsEmpty()

      await getAllUpcomingEvents()

      expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', [
        'scheduled',
        'cancelled',
      ])
      expect(getSupabaseMock).toHaveBeenCalled()
      expect(getSupabaseAdminMock).not.toHaveBeenCalled()
    })

    it('getEventBySlug still excludes drafts and uses the public client', async () => {
      mockModule.__mockEventNotFound()

      await getEventBySlug('some-draft-slug')

      expect(mockModule.__queryBuilder.neq).toHaveBeenCalledWith('status', 'draft')
      expect(getSupabaseMock).toHaveBeenCalled()
      expect(getSupabaseAdminMock).not.toHaveBeenCalled()
    })
  })

  describe('when enabled', () => {
    beforeEach(() => {
      vi.stubEnv('SHOW_DRAFT_EVENTS', 'true')
    })

    it('getEventsByChapter includes drafts and uses the admin client', async () => {
      mockModule.__mockEventsEmpty()

      await getEventsByChapter('toronto')

      expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', [
        'scheduled',
        'cancelled',
        'draft',
      ])
      expect(getSupabaseAdminMock).toHaveBeenCalled()
    })

    it('getAllUpcomingEvents includes drafts and uses the admin client', async () => {
      mockModule.__mockEventsEmpty()

      await getAllUpcomingEvents()

      expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', [
        'scheduled',
        'cancelled',
        'draft',
      ])
      expect(getSupabaseAdminMock).toHaveBeenCalled()
    })

    it('getEventBySlug does not exclude drafts and uses the admin client', async () => {
      mockModule.__mockEventNotFound()

      await getEventBySlug('some-draft-slug')

      expect(mockModule.__queryBuilder.neq).not.toHaveBeenCalledWith('status', 'draft')
      expect(getSupabaseAdminMock).toHaveBeenCalled()
    })

    it('getEventBySlug returns status "draft" for a draft event', async () => {
      mockModule.__mockEventFound({
        id: 'event-1',
        slug: 'draft-event',
        name: 'Draft Event',
        event_date: '2025-05-15',
        start_time: '08:00',
        start_location: 'Toronto',
        distance_km: 200,
        event_type: 'brevet',
        description: null,
        image_url: null,
        chapters: { name: 'Toronto', slug: 'toronto' },
        routes: null,
        status: 'draft',
      })

      const result = await getEventBySlug('draft-event')

      expect(result).not.toBeNull()
      expect(result?.status).toBe('draft')
    })

    it('getPermanentEvents is unaffected: keeps the scheduled/cancelled filter and the public client', async () => {
      // Permanents are always self-scheduled (never drafts) and
      // /calendar/permanents has no draft notice, so this read stays on
      // the plain public client regardless of the flag - see
      // docs/guide.md -> "Previewing drafts on the public site".
      mockModule.__mockEventsEmpty()

      await getPermanentEvents()

      expect(mockModule.__queryBuilder.in).toHaveBeenCalledWith('status', [
        'scheduled',
        'cancelled',
      ])
      expect(getSupabaseMock).toHaveBeenCalled()
      expect(getSupabaseAdminMock).not.toHaveBeenCalled()
    })
  })
})

describe('upcoming listings do not go stale (issue #163)', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
    // 21:30 on June 5 in Toronto, already June 6 in UTC.
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-06-06T01:30:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  const cases = [
    ['getEventsByChapter', () => getEventsByChapter('toronto')],
    ['getAllUpcomingEvents', () => getAllUpcomingEvents()],
    ['getPermanentEvents', () => getPermanentEvents()],
  ] as const

  it.each(cases)('%s keeps the evening rides of the Toronto day', async (_name, load) => {
    mockModule.__mockEventsEmpty()

    await load()

    const dates = mockModule.__queryBuilder.gte.mock.calls
      .filter(([column]) => column === 'event_date')
      .map(([, value]) => value)
    expect(dates.length).toBeGreaterThan(0)
    expect(new Set(dates)).toEqual(new Set(['2027-06-05']))
  })

  it.each(cases)('%s expires its cache entry within the hour', async (_name, load) => {
    mockModule.__mockEventsEmpty()

    await load()

    const calls = vi.mocked(unstable_cache).mock.calls
    const options = calls[calls.length - 1][2]
    expect(options?.revalidate).toBeGreaterThan(0)
    expect(options?.revalidate).toBeLessThanOrEqual(3600)
  })
})

describe('unstable_cache keys fold in the draft-preview flag state', () => {
  // Regression coverage for the Data Cache persisting across deployments:
  // if these wrappers' cache keys didn't vary with the flag, flipping
  // SHOW_DRAFT_EVENTS and redeploying could keep serving a stale
  // pre-flip cache entry indefinitely. unstable_cache is mocked as a
  // pass-through (`vi.fn((fn) => fn)`) above, so we assert directly on
  // the mock's call arguments rather than on caching behaviour.
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
    vi.stubEnv('SHOW_DRAFT_EVENTS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const lastCacheKeyParts = (): unknown[] => {
    const calls = vi.mocked(unstable_cache).mock.calls
    const [, keyParts] = calls[calls.length - 1]
    return keyParts as unknown[]
  }

  it('getEventsByChapter keys with no-drafts when the flag is off', async () => {
    mockModule.__mockEventsEmpty()

    await getEventsByChapter('toronto')

    expect(lastCacheKeyParts()).toContain('no-drafts')
  })

  it('getEventsByChapter keys with with-drafts when the flag is on', async () => {
    vi.stubEnv('SHOW_DRAFT_EVENTS', 'true')
    mockModule.__mockEventsEmpty()

    await getEventsByChapter('toronto')

    expect(lastCacheKeyParts()).toContain('with-drafts')
  })

  it('getAllUpcomingEvents keys with no-drafts when the flag is off', async () => {
    mockModule.__mockEventsEmpty()

    await getAllUpcomingEvents()

    expect(lastCacheKeyParts()).toContain('no-drafts')
  })

  it('getAllUpcomingEvents keys with with-drafts when the flag is on', async () => {
    vi.stubEnv('SHOW_DRAFT_EVENTS', 'true')
    mockModule.__mockEventsEmpty()

    await getAllUpcomingEvents()

    expect(lastCacheKeyParts()).toContain('with-drafts')
  })

  it('getEventBySlug keys with no-drafts when the flag is off', async () => {
    mockModule.__mockEventNotFound()

    await getEventBySlug('some-slug')

    expect(lastCacheKeyParts()).toContain('no-drafts')
  })

  it('getEventBySlug keys with with-drafts when the flag is on', async () => {
    vi.stubEnv('SHOW_DRAFT_EVENTS', 'true')
    mockModule.__mockEventNotFound()

    await getEventBySlug('some-slug')

    expect(lastCacheKeyParts()).toContain('with-drafts')
  })

  it('getPermanentEvents is not keyed on the draft flag (not a gated read)', async () => {
    mockModule.__mockEventsEmpty()

    await getPermanentEvents()

    expect(lastCacheKeyParts()).not.toContain('no-drafts')
    expect(lastCacheKeyParts()).not.toContain('with-drafts')
  })
})

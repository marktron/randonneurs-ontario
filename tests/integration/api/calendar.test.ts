import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Integration tests for calendar API route (iCal generation).
 *
 * These tests verify:
 * 1. iCal format correctness
 * 2. Chapter filtering
 * 3. Date range handling
 * 4. Error responses
 */

// Mock dependencies before imports
vi.mock('@/lib/supabase', () => {
  const createQueryBuilder = () => {
    const builder: Record<string, ReturnType<typeof vi.fn>> = {}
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

    builder.single = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
    builder.then = vi.fn((resolve) => {
      resolve({ data: [], error: null })
    })

    return builder
  }

  const queryBuilder = createQueryBuilder()

  return {
    getSupabase: vi.fn(() => ({
      from: vi.fn(() => queryBuilder),
    })),
    __queryBuilder: queryBuilder,
    __reset: () => {
      queryBuilder.single.mockReset()
      queryBuilder.single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
      queryBuilder.then.mockReset()
      queryBuilder.then.mockImplementation((resolve) => {
        resolve({ data: [], error: null })
      })
    },
    __mockChapterFound: (chapter: unknown) => {
      queryBuilder.single.mockResolvedValueOnce({ data: chapter, error: null })
    },
    __mockChapterNotFound: () => {
      queryBuilder.single.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    },
    __mockEventsFound: (events: unknown[]) => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: events, error: null })
      })
    },
  }
})

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn) => fn),
}))

vi.mock('@/lib/chapter-config', () => ({
  getDbSlug: vi.fn((slug: string) => {
    const mapping: Record<string, string | null> = {
      toronto: 'toronto',
      'simcoe-muskoka': 'simcoe',
      ottawa: 'ottawa',
      huron: 'huron',
    }
    return mapping[slug] ?? null
  }),
  getChapterInfo: vi.fn((slug: string) => {
    const validChapters = ['toronto', 'simcoe-muskoka', 'ottawa', 'huron']
    if (validChapters.includes(slug)) {
      return { name: 'Test Chapter', slug }
    }
    return null
  }),
  getAllChapterSlugs: vi.fn(() => ['toronto', 'ottawa', 'simcoe-muskoka', 'huron']),
}))

vi.mock('@/lib/utils', () => ({
  formatEventType: vi.fn((type: string) => {
    const mapping: Record<string, string> = {
      brevet: 'Brevet',
      populaire: 'Populaire',
      fleche: 'Fleche',
    }
    return mapping[type] || type
  }),
}))

vi.mock('@/lib/errors', () => ({
  logError: vi.fn(),
}))

vi.mock('ics', () => ({
  createEvents: vi.fn((events, _options) => {
    if (events.length === 0) {
      // Empty events still produces valid calendar
      return { error: null, value: 'BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR' }
    }
    // Build VEVENT blocks that reflect event attributes (uid, status) so tests can assert on them
    const vevents = events
      .map((e: { uid?: string; status?: string; url?: string; organizer?: { name?: string } }) => {
        const lines = ['BEGIN:VEVENT']
        if (e.uid) lines.push(`UID:${e.uid}`)
        if (e.status) lines.push(`STATUS:${e.status}`)
        if (e.url) lines.push(`URL:${e.url}`)
        if (e.organizer) lines.push(`ORGANIZER;CN=${e.organizer.name}`)
        lines.push('END:VEVENT')
        return lines.join('\r\n')
      })
      .join('\r\n')
    return {
      error: null,
      value: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${vevents}\r\nEND:VCALENDAR`,
    }
  }),
}))

// Import after mocks
import { GET } from '@/app/api/calendar/[chapter]/route'

const mockModule = await vi.importMock<{
  __queryBuilder: Record<string, ReturnType<typeof vi.fn>>
  __reset: () => void
  __mockChapterFound: (chapter: unknown) => void
  __mockChapterNotFound: () => void
  __mockEventsFound: (events: unknown[]) => void
}>('@/lib/supabase')

describe('Calendar API Route', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  describe('GET /api/calendar/[chapter]', () => {
    it('returns 404 for invalid chapter', async () => {
      const request = new Request('http://localhost/api/calendar/invalid-chapter')
      const params = Promise.resolve({ chapter: 'invalid-chapter' })

      const response = await GET(request, { params })

      expect(response.status).toBe(404)
      const json = await response.json()
      expect(json.error).toContain('Invalid chapter')
    })

    it('generates iCal for valid chapter', async () => {
      // Mock chapter lookup
      mockModule.__mockChapterFound({ id: 'chapter-1' })

      // Mock events query
      const mockEvents = [
        {
          id: 'event-1',
          slug: 'spring-200',
          name: 'Spring 200',
          event_date: '2025-05-15',
          start_time: '08:00',
          start_location: 'Toronto',
          distance_km: 200,
          event_type: 'brevet',
          description: 'Test description',
        },
      ]
      mockModule.__mockEventsFound(mockEvents)

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/calendar')
      const body = await response.text()
      expect(body).toContain('STATUS:CONFIRMED')
    })

    it('returns empty calendar when no events', async () => {
      // Mock chapter lookup
      mockModule.__mockChapterFound({ id: 'chapter-1' })

      // Mock empty events query
      mockModule.__mockEventsFound([])

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      const text = await response.text()
      expect(text).toContain('BEGIN:VCALENDAR')
    })

    it('includes proper iCal headers', async () => {
      // Mock chapter lookup
      mockModule.__mockChapterFound({ id: 'chapter-1' })

      // Mock events query
      const mockEvents = [
        {
          id: 'event-1',
          slug: 'spring-200',
          name: 'Spring 200',
          event_date: '2025-05-15',
          start_time: '08:00',
          start_location: 'Toronto',
          distance_km: 200,
          event_type: 'brevet',
          description: null,
        },
      ]
      mockModule.__mockEventsFound(mockEvents)

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const response = await GET(request, { params })

      expect(response.headers.get('content-type')).toContain('text/calendar')
      expect(response.headers.get('content-disposition')).toContain('attachment')
    })

    it('handles .ics extension in URL', async () => {
      // Mock chapter lookup
      mockModule.__mockChapterFound({ id: 'chapter-1' })
      mockModule.__mockEventsFound([])

      const request = new Request('http://localhost/api/calendar/toronto.ics')
      const params = Promise.resolve({ chapter: 'toronto.ics' })

      const response = await GET(request, { params })

      expect(response.status).toBe(200)
    })

    it('emits STATUS:CANCELLED for cancelled events', async () => {
      mockModule.__mockChapterFound({ id: 'chapter-1', name: 'Toronto' })
      mockModule.__mockEventsFound([
        {
          id: 'event-cancelled-1',
          slug: 'spring-200',
          name: 'Spring 200',
          event_date: '2030-06-15',
          start_time: '08:00',
          start_location: 'City Hall',
          distance_km: 200,
          event_type: 'brevet',
          description: 'Cancelled due to weather.',
          status: 'cancelled',
        },
      ])

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const response = await GET(request, { params })

      const body = await response.text()
      expect(body).toContain('STATUS:CANCELLED')
      expect(body).not.toContain('STATUS:CONFIRMED')
    })

    const sampleEvent = {
      id: 'event-1',
      slug: 'spring-200km-2030-05-15',
      name: 'Spring 200',
      event_date: '2030-05-15',
      start_time: '08:00',
      start_location: 'Toronto',
      distance_km: 200,
      event_type: 'brevet',
      description: null,
      status: 'scheduled',
    }

    it('serves an all-chapters feed at all.ics without a chapter filter', async () => {
      // The Subscribe button on /calendar links to all.ics. No chapter lookup
      // is mocked: if the route tried one it would 404.
      mockModule.__mockEventsFound([sampleEvent])

      const request = new Request('http://localhost/api/calendar/all.ics')
      const params = Promise.resolve({ chapter: 'all.ics' })

      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/calendar')
      expect(await response.text()).toContain('UID:event-1@')
      expect(mockModule.__queryBuilder.eq).not.toHaveBeenCalledWith('chapter_id', expect.anything())
    })

    it('includes fleche events from any chapter on a chapter feed', async () => {
      // Every chapter rides the fleche, so the chapter calendar pages show it
      // (getEventsByChapter) and the feed must match.
      mockModule.__mockChapterFound({ id: 'chapter-1' })
      mockModule.__mockEventsFound([sampleEvent])

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(mockModule.__queryBuilder.or).toHaveBeenCalledWith(
        'chapter_id.eq.chapter-1,event_type.eq.fleche'
      )
    })

    it('links each event to its registration page', async () => {
      mockModule.__mockChapterFound({ id: 'chapter-1' })
      mockModule.__mockEventsFound([sampleEvent])

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const body = await (await GET(request, { params })).text()

      expect(body).toMatch(/URL:https?:\/\/[^/]+\/register\/spring-200km-2030-05-15\r?\n/)
    })

    it('does not set an organizer, so imported copies stay editable', async () => {
      mockModule.__mockChapterFound({ id: 'chapter-1' })
      mockModule.__mockEventsFound([sampleEvent])

      const request = new Request('http://localhost/api/calendar/toronto')
      const params = Promise.resolve({ chapter: 'toronto' })

      const body = await (await GET(request, { params })).text()

      expect(body).toContain('BEGIN:VEVENT')
      expect(body).not.toContain('ORGANIZER')
    })
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Integration tests for fleche team registration.
 */

// Mock Supabase. Both fleche loaders read the get_registered_riders RPC, which
// masks names in SQL: a rider who did not share (or is hidden) comes back with
// null first_name / last_name / slug and share_registration false.
vi.mock('@/lib/supabase', () => {
  const rpc = vi.fn().mockResolvedValue({ data: [], error: null })

  return {
    getSupabase: vi.fn(() => ({ rpc })),
    __rpc: rpc,
    __reset: () => {
      rpc.mockReset()
      rpc.mockResolvedValue({ data: [], error: null })
    },
    __mockDataFound: (data: unknown[]) => {
      rpc.mockResolvedValueOnce({ data, error: null })
    },
  }
})

vi.mock('react', () => ({
  cache: vi.fn((fn) => fn),
}))

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn) => fn),
}))

vi.mock('@/lib/chapter-config', () => ({
  getDbSlug: vi.fn((slug: string) => slug),
  getUrlSlugFromDbSlug: vi.fn((slug: string) => slug),
  getChapterInfo: vi.fn(() => ({ name: 'Test', slug: 'test' })),
  getAllChapterSlugs: vi.fn(() => ['toronto']),
}))

vi.mock('@/lib/utils', () => ({
  formatEventType: vi.fn((type: string) => {
    if (type === 'fleche') return 'Fleche'
    if (type === 'brevet') return 'Brevet'
    return type
  }),
}))

vi.mock('@/lib/errors', () => ({
  handleDataError: vi.fn((_error, _context, fallback) => fallback),
}))

import { getFlecheTeams, getRegisteredRidersWithTeams } from '@/lib/data/events'

const mockModule = await vi.importMock<{
  __rpc: ReturnType<typeof vi.fn>
  __reset: () => void
  __mockDataFound: (data: unknown[]) => void
}>('@/lib/supabase')

function row(
  first: string | null,
  last: string | null,
  opts: { team?: string | null; captain?: boolean; shared?: boolean } = {}
) {
  const shared = opts.shared ?? true
  return {
    first_name: shared ? first : null,
    last_name: shared ? last : null,
    share_registration: shared,
    slug: shared && first && last ? `${first}-${last}`.toLowerCase() : null,
    team_name: opts.team ?? null,
    is_team_captain: opts.captain ?? false,
  }
}

describe('getFlecheTeams', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns teams grouped with counts', async () => {
    mockModule.__mockDataFound([
      row('Alice', 'Anderson', { team: 'Speed Demons', captain: true }),
      row('Bob', 'Brown', { team: 'Speed Demons' }),
      row('Carol', 'Clark', { team: 'Night Owls', captain: true }),
    ])

    const teams = await getFlecheTeams('event-1')

    expect(mockModule.__rpc).toHaveBeenCalledWith('get_registered_riders', {
      p_event_id: 'event-1',
    })
    expect(teams).toHaveLength(2)
    // Sorted alphabetically
    expect(teams[0].teamName).toBe('Night Owls')
    expect(teams[0].memberCount).toBe(1)
    expect(teams[0].captain).toBe('Carol C.')
    expect(teams[1].teamName).toBe('Speed Demons')
    expect(teams[1].memberCount).toBe(2)
    expect(teams[1].captain).toBe('Alice A.')
  })

  it('counts a captain who did not share but does not name them', async () => {
    mockModule.__mockDataFound([
      row('Alice', 'Anderson', { team: 'Speed Demons', captain: true, shared: false }),
      row('Bob', 'Brown', { team: 'Speed Demons' }),
    ])

    const teams = await getFlecheTeams('event-1')

    expect(teams).toEqual([{ teamName: 'Speed Demons', memberCount: 2, captain: null }])
  })

  it('ignores registrations without a team', async () => {
    mockModule.__mockDataFound([
      row('Alice', 'Anderson', { team: 'Speed Demons', captain: true }),
      row('Dan', 'Doe'),
    ])

    const teams = await getFlecheTeams('event-1')

    expect(teams).toEqual([{ teamName: 'Speed Demons', memberCount: 1, captain: 'Alice A.' }])
  })

  it('returns empty array when no teams exist', async () => {
    const teams = await getFlecheTeams('event-1')
    expect(teams).toEqual([])
  })
})

describe('getRegisteredRidersWithTeams', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns riders with team names', async () => {
    mockModule.__mockDataFound([
      row('Alice', 'Anderson', { team: 'Team A' }),
      row('Bob', 'Brown', { team: 'Team A' }),
      row('Carol', 'Clark'),
    ])

    const riders = await getRegisteredRidersWithTeams('event-1')

    expect(riders).toHaveLength(3)
    expect(riders[0]).toEqual({
      name: 'Alice Anderson',
      teamName: 'Team A',
      slug: 'alice-anderson',
    })
    expect(riders[1]).toEqual({ name: 'Bob Brown', teamName: 'Team A', slug: 'bob-brown' })
    expect(riders[2]).toEqual({ name: 'Carol Clark', teamName: null, slug: 'carol-clark' })
  })

  it('shows Anonymous for riders who opt out of sharing', async () => {
    mockModule.__mockDataFound([row('Alice', 'Anderson', { team: 'Team A', shared: false })])

    const riders = await getRegisteredRidersWithTeams('event-1')

    expect(riders[0]).toEqual({ name: 'Anonymous', teamName: 'Team A' })
  })
})

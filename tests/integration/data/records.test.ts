import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Integration tests for records data fetching functions.
 *
 * These tests verify RPC calls and data transformation.
 */

vi.mock('@/lib/supabase', () => {
  // Shared RPC mock - created once and reused
  const rpcMock = vi.fn().mockResolvedValue({ data: [], error: null })

  return {
    getSupabase: vi.fn(() => ({
      rpc: rpcMock,
    })),
    __rpcMock: rpcMock,
    __resetRpc: () => {
      rpcMock.mockReset()
      rpcMock.mockResolvedValue({ data: [], error: null })
    },
  }
})

vi.mock('react', () => ({
  cache: vi.fn((fn) => fn),
}))

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn) => fn),
}))

vi.mock('@/lib/errors', () => ({
  handleDataError: vi.fn((error, context, fallback) => fallback),
}))

vi.mock('@/lib/utils', () => ({
  formatFinishTime: vi.fn((time: string | null) => time || null),
}))

vi.stubEnv('NEXT_PUBLIC_CURRENT_SEASON', '2025')

import { getLifetimeRecords, getSeasonRecords, getRecentSeasonLeaders } from '@/lib/data/records'

describe('getLifetimeRecords', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns empty records when no data', async () => {
    const result = await getLifetimeRecords()

    expect(result.mostBrevets).toEqual([])
    expect(result.highestDistance).toEqual([])
    expect(result.mostActiveSeasons).toEqual([])
  })

  it('handles RPC errors gracefully', async () => {
    const mock = await vi.importMock<{ __rpcMock: ReturnType<typeof vi.fn> }>('@/lib/supabase')
    mock.__rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'RPC error' },
    })

    const result = await getLifetimeRecords()

    expect(result.mostBrevets).toEqual([])
  })
})

describe('getSeasonRecords', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns empty records when no data', async () => {
    const result = await getSeasonRecords()

    expect(result.mostBrevetsInSeason).toEqual([])
    expect(result.highestDistanceInSeason).toEqual([])
  })
})

describe('getRecentSeasonLeaders', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    const mock = await vi.importMock<{ __resetRpc: () => void }>('@/lib/supabase')
    mock.__resetRpc()
  })

  it('returns empty leader lists for both seasons when there is no data', async () => {
    const result = await getRecentSeasonLeaders()

    expect(result).toEqual({
      current: { season: 2025, events: [], distance: [] },
      previous: { season: 2024, events: [], distance: [] },
    })
  })

  it('queries events and distance for the current and the previous season', async () => {
    const mock = await vi.importMock<{ __rpcMock: ReturnType<typeof vi.fn> }>('@/lib/supabase')
    await getRecentSeasonLeaders()

    for (const fn of ['get_current_season_event_counts', 'get_current_season_distances']) {
      for (const season of [2025, 2024]) {
        expect(mock.__rpcMock).toHaveBeenCalledWith(fn, { p_season: season, limit_count: 10 })
      }
    }
  })

  it('keeps each season and each ranking in its own slot', async () => {
    const mock = await vi.importMock<{ __rpcMock: ReturnType<typeof vi.fn> }>('@/lib/supabase')
    mock.__rpcMock.mockImplementation(async (fn: string, params: { p_season: number }) => ({
      data: [
        {
          rank: 1,
          rider_slug: `${fn}-${params.p_season}`,
          rider_name: 'Rider',
          value: params.p_season,
        },
      ],
      error: null,
    }))

    const result = await getRecentSeasonLeaders()

    expect(result.current.events[0].riderSlug).toBe('get_current_season_event_counts-2025')
    expect(result.current.distance[0].riderSlug).toBe('get_current_season_distances-2025')
    expect(result.previous.events[0].riderSlug).toBe('get_current_season_event_counts-2024')
    expect(result.previous.distance[0].riderSlug).toBe('get_current_season_distances-2024')
  })
})

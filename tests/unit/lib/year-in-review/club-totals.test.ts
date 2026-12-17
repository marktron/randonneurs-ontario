import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockRpc = vi.fn()
const mockLogError = vi.fn()

vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
}))
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => ({ rpc: mockRpc }),
}))
vi.mock('@/lib/errors', () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}))

import { getClubSeasonTotals } from '@/lib/year-in-review/club-totals'

const row = { distance_km: 188732, riders: 173, rides: 589, events: 63, super_randonneurs: 32 }

describe('getClubSeasonTotals', () => {
  beforeEach(() => {
    mockRpc.mockReset()
    mockLogError.mockReset()
  })

  it('asks for the season and maps the row', async () => {
    mockRpc.mockResolvedValue({ data: [row], error: null })
    expect(await getClubSeasonTotals(2025)).toEqual({
      distanceKm: 188732,
      riders: 173,
      rides: 589,
      events: 63,
      superRandonneurs: 32,
    })
    expect(mockRpc).toHaveBeenCalledWith('get_season_club_totals', { p_season: 2025 })
  })

  it('is null for a season nobody rode, without logging', async () => {
    mockRpc.mockResolvedValue({
      data: [{ distance_km: 0, riders: 0, rides: 0, events: 0, super_randonneurs: 0 }],
      error: null,
    })
    expect(await getClubSeasonTotals(2025)).toBeNull()
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it('is null and logs when the query fails', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    expect(await getClubSeasonTotals(2025)).toBeNull()
    expect(mockLogError).toHaveBeenCalledTimes(1)
  })
})

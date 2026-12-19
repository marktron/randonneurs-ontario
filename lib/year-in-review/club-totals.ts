/**
 * Club-wide totals for one season, shown above a rider's year in review page
 * (on screen only). The same for every rider, so cached for an hour.
 *
 * Definitions live with the database function `get_season_club_totals`.
 * A failed query returns null and the page shows no club figures: the rider's
 * own page must not fail because of it.
 */
import { unstable_cache } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'

export interface ClubSeasonTotals {
  distanceKm: number
  riders: number
  rides: number
  events: number
  superRandonneurs: number
}

const CACHE_SECONDS = 60 * 60

async function loadClubSeasonTotals(year: number): Promise<ClubSeasonTotals | null> {
  const { data, error } = await getSupabaseAdmin().rpc('get_season_club_totals', {
    p_season: year,
  })
  const row = data?.[0]
  if (error || !row) {
    logError(error ?? new Error('get_season_club_totals returned no row'), {
      operation: 'getClubSeasonTotals',
      context: { year },
    })
    return null
  }
  // A season nobody rode has nothing worth a strip.
  if (row.rides === 0) return null
  return {
    distanceKm: row.distance_km,
    riders: row.riders,
    rides: row.rides,
    events: row.events,
    superRandonneurs: row.super_randonneurs,
  }
}

export async function getClubSeasonTotals(year: number): Promise<ClubSeasonTotals | null> {
  return unstable_cache(() => loadClubSeasonTotals(year), ['year-in-review-club', String(year)], {
    tags: ['year-in-review-club'],
    revalidate: CACHE_SECONDS,
  })()
}

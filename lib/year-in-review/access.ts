/**
 * The access check shared by the year in review page and its postcard. Both
 * are private to whoever holds the signed link (`?k=`). The key is checked
 * before the database is touched, and every failure (bad year, missing or
 * wrong key, unknown rider) gives the same null so the caller answers with
 * the same 404 and says nothing about which check failed.
 */
import { verifyYearInReview } from './link'
import { loadSeasonReview } from './load'
import type { SeasonReview } from './types'

/** Earliest season a page can be asked for; the club's results start after this. */
export const FIRST_SEASON = 1980

/** The season as a number when it is four digits in range, else null. */
export function parseSeason(value: string, now: Date = new Date()): number | null {
  if (!/^\d{4}$/.test(value)) return null
  const year = Number(value)
  return year >= FIRST_SEASON && year <= now.getUTCFullYear() ? year : null
}

/** The review if `key` opens it, else null. Verifies the key before loading anything. */
export async function reviewForKey(
  yearParam: string,
  slug: string,
  key: unknown
): Promise<SeasonReview | null> {
  const year = parseSeason(yearParam)
  if (year === null) return null
  if (typeof key !== 'string' || !verifyYearInReview(slug, year, key)) return null
  return loadSeasonReview(slug, year)
}

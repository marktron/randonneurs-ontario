/**
 * Pure helpers for the year in review page: distance class, season totals,
 * the longest ride and the three time formats. No I/O.
 * See docs/plans/2026-12-05-year-in-review-design.md.
 */
import type { DistanceClass, ReviewEventType, ReviewRide } from './types'

type Timed = Pick<ReviewRide, 'minutes'>
type Measured = Pick<ReviewRide, 'distanceKm' | 'minutes'>

/**
 * Colour class for a ride. Port of `cls_of` in
 * docs/plans/year-in-review-reference/generate.py: a flèche is its own class,
 * under 200 km is a populaire, 200 to 699 use the 100 km bands, 1000 and up is
 * the 1000 class. The gaps (500 to 599 and 700 to 999) fall to 400 and 600.
 */
export function classOf(distanceKm: number, eventType: ReviewEventType): DistanceClass {
  if (eventType === 'fleche') return 'fleche'
  if (distanceKm < 200) return 'pop'
  for (const c of [200, 300, 400, 600] as const) {
    if (distanceKm >= c && distanceKm < c + 100) return String(c) as DistanceClass
  }
  if (distanceKm >= 1000) return '1000'
  return distanceKm >= 600 ? '600' : '400'
}

export interface SeasonTotals {
  totalKm: number
  rideCount: number
  totalMinutes: number
}

/** Total distance, ride count and elapsed minutes. A ride with no time adds 0 minutes. */
export function seasonTotals(rides: Measured[]): SeasonTotals {
  return {
    totalKm: rides.reduce((sum, r) => sum + r.distanceKm, 0),
    rideCount: rides.length,
    totalMinutes: rides.reduce((sum, r) => sum + (r.minutes ?? 0), 0),
  }
}

/** Greatest distance; on a tie the longer elapsed time wins. Null for no rides. */
export function longestRide<T extends Measured>(rides: T[]): T | null {
  let best: T | null = null
  for (const r of rides) {
    if (
      !best ||
      r.distanceKm > best.distanceKm ||
      (r.distanceKm === best.distanceKm && (r.minutes ?? 0) > (best.minutes ?? 0))
    ) {
      best = r
    }
  }
  return best
}

/** Overview column: `341h 42m`. */
export function formatOverviewTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return `${h}h ${String(m).padStart(2, '0')}m`
}

/** Ride list: `H:MM`, hours not capped at 24. Empty when the ride has no time. */
export function formatListTime(minutes: Timed['minutes']): string {
  if (minutes === null) return ''
  const h = Math.floor(minutes / 60)
  return `${h}:${String(minutes % 60).padStart(2, '0')}`
}

/** Postcard: elapsed time rounded to the nearest hour, `342h`. */
export function formatPostcardHours(totalMinutes: number): string {
  return `${Math.round(totalMinutes / 60)}h`
}

/**
 * Award titles as one list for the header line: counted by title, most
 * frequent first then alphabetical (the order `aggregateAwards` gives on the
 * rider page), with ` × N` when a title appears more than once. "First Brevet"
 * is dropped and "Completed Devil Week" counts once, as on the rider page.
 */
export function awardLines(titles: string[]): string[] {
  const counts = new Map<string, number>()
  let devilWeekSeen = false
  for (const title of titles) {
    if (title === 'First Brevet') continue
    if (title === 'Completed Devil Week') {
      if (devilWeekSeen) continue
      devilWeekSeen = true
    }
    counts.set(title, (counts.get(title) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([title, count]) => (count > 1 ? `${title} × ${count}` : title))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Apr 11" from a `YYYY-MM-DD` date, without going through a time zone. */
export function formatRideDate(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}`
}

/** Distance with thousands separators, `6,006`. Keeps one decimal when there is one. */
export function formatKm(km: number): string {
  return km.toLocaleString('en-CA', { maximumFractionDigits: 1 })
}

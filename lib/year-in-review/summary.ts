/**
 * Pure helpers for the year in review page: distance class, season totals,
 * the longest ride, the three time formats and the two lines that name a ride
 * in the ride record. No I/O.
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
/**
 * Label for the longest ride on the page and the postcard. Always "brevet",
 * whatever kind of ride it was: the club uses the word for any certified ride.
 */
export const LONGEST_LABEL = 'Longest brevet'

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

/**
 * A Devil Week ride's leading label, in the spellings the database has:
 * "DW", "Devil Week" and "Devil's Week", any case, with or without a colon
 * or dash after it. The canonical name is "Devil Week".
 */
const DEVIL_WEEK_PREFIX = /^(?:dw|devil['’]?s?\s+week)\b\s*[:–-]?\s*/i

/**
 * A distance at the end of a name ("Four Ports 200", "Waffle 1200 km"), or
 * just before a closing parenthetical ("Linda's Loop 300 (Weekend)").
 */
const NAME_DISTANCE = /\s+\d{2,4}(?:\s*(?:km|k))?(?=$|\s+\([^)]*\)$)/i

/**
 * The ride name as the sheet shows it. The stored name is not changed.
 * - A Devil Week ride loses its leading "DW:", "Devil Week:" or "Devil's
 *   Week:", because its second line already says Devil Week.
 * - A number at the end of the name is dropped, because it is the distance
 *   and the row shows the distance on its own.
 */
export function rideDisplayName(ride: Pick<ReviewRide, 'name' | 'devilWeek'>): string {
  const base = ride.devilWeek ? ride.name.replace(DEVIL_WEEK_PREFIX, '') : ride.name
  const short = base.replace(NAME_DISTANCE, '').trim()
  return short || base || ride.name
}

const TYPE_LABEL: Record<ReviewEventType, string> = {
  brevet: 'Brevet',
  populaire: 'Populaire',
  permanent: 'Permanent',
  fleche: 'Flèche',
}

/**
 * Second line under a ride's name in the ride record: "Brevet · London", or
 * "Devil Week · Grimsby" for a Devil Week ride, or the flèche team. The town
 * is left out when unknown. A ride with another club shows the club instead,
 * e.g. "Randonneurs USA".
 */
export function rideSubtitle(
  ride: Pick<ReviewRide, 'eventType' | 'startTown' | 'teamName' | 'devilWeek'> & {
    club?: string | null
  }
): string {
  // A ride with another club names the club: that is what sets it apart here.
  if (ride.club) return ride.club
  if (ride.eventType === 'fleche') return ride.teamName ?? TYPE_LABEL.fleche
  const kind = ride.devilWeek ? 'Devil Week' : TYPE_LABEL[ride.eventType]
  return ride.startTown ? `${kind} · ${ride.startTown}` : kind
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

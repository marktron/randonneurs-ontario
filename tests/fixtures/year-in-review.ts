/**
 * Year in review fixtures: both riders in
 * docs/plans/year-in-review-reference/season-data.json turned into the app's
 * shapes. Segments there are strings of space-separated `lng,lat` pairs
 * (longitude first), dates are like "Apr 11" in the rider's year and times
 * are "H:MM".
 */
import seasonData from '@/docs/plans/year-in-review-reference/season-data.json'
import type { LatLng } from '@/lib/route-geometry'
import { classOf } from '@/lib/year-in-review/summary'
import type { ReviewEventType, ReviewRide, SeasonReview } from '@/lib/year-in-review/types'

export type FixtureRiderSlug = 'fred-chagnon' | 'tiago-varella-cid'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const EVENT_TYPES: Record<string, ReviewEventType> = {
  Brevet: 'brevet',
  Populaire: 'populaire',
  Flèche: 'fleche',
  Permanent: 'permanent',
  // A UAF audax is run like a brevet; the app has no separate type for it.
  'Audax (UAF)': 'brevet',
}

function isoDate(date: string, year: number): string {
  const [mon, day] = date.split(' ')
  const m = MONTHS.indexOf(mon) + 1
  if (m === 0) throw new Error(`Unknown month in fixture date "${date}"`)
  return `${year}-${String(m).padStart(2, '0')}-${day.padStart(2, '0')}`
}

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function segment(s: string): LatLng[] {
  return s.split(' ').map((pair) => {
    const [lng, lat] = pair.split(',').map(Number)
    return { lat, lng }
  })
}

function riderData(slug: FixtureRiderSlug) {
  const rider = seasonData.riders.find((r) => r.slug === slug)
  if (!rider) throw new Error(`No fixture rider "${slug}"`)
  return rider
}

/** The rider's completed rides in date order, as the loader would return them. */
export function fixtureRides(slug: FixtureRiderSlug): ReviewRide[] {
  const rider = riderData(slug)
  return rider.rides.map((r, i): ReviewRide => {
    const eventType = EVENT_TYPES[r.kind]
    if (!eventType) throw new Error(`Unknown fixture ride kind "${r.kind}"`)
    const line = r.segments.length > 0 ? r.segments.map(segment) : null
    return {
      resultId: `${slug}-${i + 1}`,
      date: isoDate(r.date, rider.year),
      name: r.name,
      eventType,
      distanceKm: r.km,
      minutes: minutes(r.time),
      cls: classOf(r.km, eventType),
      startTown: r.start,
      teamName: 'team' in r && typeof r.team === 'string' ? r.team : null,
      devilWeek: r.devil_week,
      club: null,
      routeId: r.rwgps_route_ids[0] ?? null,
      line,
      start: line ? line[0][0] : null,
    }
  })
}

/** The whole season review for a fixture rider. Awards repeat once per time earned. */
export function fixtureSeasonReview(slug: FixtureRiderSlug): SeasonReview {
  const rider = riderData(slug)
  return {
    rider: { slug: rider.slug, name: rider.name, riderNumber: rider.no },
    year: rider.year,
    awards: rider.awards.flatMap(([title, count]) =>
      Array.from({ length: Number(count) }, () => String(title))
    ),
    rides: fixtureRides(slug),
  }
}

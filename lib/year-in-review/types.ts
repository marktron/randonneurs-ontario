/**
 * Shared shapes for the year in review page: one rider's completed rides for
 * one season. The loader builds a SeasonReview; the map, timeline and list
 * only read it. See docs/plans/2026-12-05-year-in-review-design.md.
 */
import type { LatLng } from '@/lib/route-geometry'

/** Colour class of a ride. Flèches have their own class whatever the distance. */
export type DistanceClass = 'pop' | '200' | '300' | '400' | '600' | '1000' | 'fleche'

export type ReviewEventType = 'brevet' | 'populaire' | 'fleche' | 'permanent'

export interface ReviewRide {
  /** `results.id`, or `external_results.id` for a ride with another club. */
  resultId: string
  /** Event date, `YYYY-MM-DD`. */
  date: string
  name: string
  eventType: ReviewEventType
  distanceKm: number
  /** Elapsed time in minutes; null when the result has no finish time. */
  minutes: number | null
  cls: DistanceClass
  /** Town to label the start with; null when unknown. */
  startTown: string | null
  /** Flèche team name; null for every other ride. */
  teamName: string | null
  devilWeek: boolean
  /**
   * Set only for a ride with another club (`external_results`): the club's
   * name, e.g. "Randonneurs USA". Null for club rides.
   * Such a ride has no route, so it is never drawn on the map.
   */
  club: string | null
  routeId: string | null
  /**
   * The route line as decoded segments (one per leg for a collection). Null
   * when there is no stored geometry, or it is stale: draw the placeholder.
   * Always null for a flèche.
   */
  line: LatLng[][] | null
  /** Where this ride started; null when `line` is null. */
  start: LatLng | null
}

export interface SeasonReview {
  rider: { slug: string; name: string; riderNumber: number | null }
  year: number
  /** Award titles for the season in display order, e.g. "Super Randonneur". */
  awards: string[]
  /** Completed rides only, in date order. */
  rides: ReviewRide[]
}

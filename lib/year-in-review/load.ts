/**
 * Loads one rider's completed rides for one season for the year in review page.
 *
 * Uses the service role and is deliberately not cached: the page is private to
 * the rider (a signed link), and `riders.hidden` is ignored so a hidden rider
 * can still see their own page. That is why the public loaders and the
 * `public_riders` view cannot be used here. Never call this from a public page.
 *
 * Totals follow the rider page (`getRiderResults`): every finished result of
 * the season counts, grouped by `results.season`, and a flèche uses the
 * result's own distance. Approved rides with other clubs (`external_results`)
 * dated in the year are added to the same list, so they count in every total
 * on the page; they have no route and are not drawn on the map. Query errors
 * throw; a partial page is never returned.
 */
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { parseFinishTimeToMinutes } from '@/lib/utils'
import { awardLines, classOf } from './summary'
import { resolveRideGeometry, type StoredGeometry } from './geometry'
import type { ReviewEventType, ReviewRide, SeasonReview } from './types'

function fail(operation: string, error: { message?: string }, context: Record<string, unknown>) {
  logError(error, { operation: `loadSeasonReview.${operation}`, context })
  throw new Error(`loadSeasonReview.${operation} failed: ${error.message ?? 'query error'}`)
}

export async function loadSeasonReview(slug: string, year: number): Promise<SeasonReview | null> {
  const supabase = getSupabaseAdmin()

  const riderQuery = await supabase
    .from('riders')
    .select('id, slug, first_name, last_name, rider_number')
    .eq('slug', slug)
    .maybeSingle()
  if (riderQuery.error) fail('rider', riderQuery.error, { slug })
  const rider = riderQuery.data
  if (!rider) return null

  const resultsQuery = await supabase
    .from('results')
    .select(
      `
      id,
      finish_time,
      team_name,
      distance_km,
      events!inner (
        name,
        event_date,
        event_type,
        distance_km,
        collection,
        direction,
        start_lat,
        start_lng,
        route_id,
        routes ( id, rwgps_id, rwgps_collection_id )
      )
    `
    )
    .eq('rider_id', rider.id)
    .eq('season', year)
    .eq('status', 'finished')
  if (resultsQuery.error) fail('results', resultsQuery.error, { slug, year })
  const results = resultsQuery.data ?? []

  const routeIds = [
    ...new Set(results.map((r) => r.events?.route_id).filter((id): id is string => !!id)),
  ]
  const geometries = new Map<string, StoredGeometry>()
  if (routeIds.length > 0) {
    const geometryQuery = await supabase
      .from('route_geometries')
      .select('route_id, source_ref, segments, start_lat, start_lng, start_locality')
      .in('route_id', routeIds)
    if (geometryQuery.error) fail('geometries', geometryQuery.error, { slug, year })
    for (const g of geometryQuery.data ?? []) geometries.set(g.route_id, g)
  }

  const rides: ReviewRide[] = results.flatMap((result) => {
    const event = result.events
    if (!event) return []
    const eventType = event.event_type as ReviewEventType
    const distanceKm =
      eventType === 'fleche' && result.distance_km ? result.distance_km : event.distance_km
    const { line, start, startTown } = resolveRideGeometry({
      eventType,
      route: event.routes,
      geometry: event.route_id ? (geometries.get(event.route_id) ?? null) : null,
      event,
    })
    return [
      {
        resultId: result.id,
        date: event.event_date,
        name: event.name,
        eventType,
        distanceKm,
        minutes: parseFinishTimeToMinutes(result.finish_time),
        cls: classOf(distanceKm, eventType),
        startTown,
        teamName: eventType === 'fleche' ? (result.team_name ?? null) : null,
        devilWeek: event.collection === 'devil-week',
        club: null,
        routeId: event.route_id,
        line,
        start,
      },
    ]
  })

  const externalQuery = await supabase
    .from('external_results')
    .select('id, ride_date, organizer, region, event_name, event_type, distance_km, finish_time')
    .eq('rider_id', rider.id)
    .eq('status', 'approved')
    .gte('ride_date', `${year}-01-01`)
    .lte('ride_date', `${year}-12-31`)
  if (externalQuery.error) fail('external', externalQuery.error, { slug, year })
  for (const ride of externalQuery.data ?? []) {
    const eventType = ride.event_type as ReviewEventType
    rides.push({
      resultId: ride.id,
      date: ride.ride_date,
      name: ride.event_name,
      eventType,
      distanceKm: ride.distance_km,
      minutes: parseFinishTimeToMinutes(ride.finish_time),
      cls: classOf(ride.distance_km, eventType),
      startTown: null,
      teamName: null,
      devilWeek: false,
      // The club alone: the row's second line is laid out as one line, and
      // club plus region does not fit it. The rider page shows the region.
      club: ride.organizer,
      routeId: null,
      line: null,
      start: null,
    })
  }

  rides.sort((a, b) => a.date.localeCompare(b.date) || a.resultId.localeCompare(b.resultId))

  const awards = await loadAwardTitles(rider.id, year, slug)

  return {
    rider: {
      slug: rider.slug,
      name: `${rider.first_name} ${rider.last_name}`.trim(),
      riderNumber: rider.rider_number ?? null,
    },
    year,
    awards,
    rides,
  }
}

/**
 * The season's award titles as the rider page header shows them: awards on the
 * season's results (any status, as the rider page does) plus season awards from
 * `rider_awards`, then counted, with First Brevet dropped and Devil Week once.
 */
async function loadAwardTitles(riderId: string, year: number, slug: string): Promise<string[]> {
  const supabase = getSupabaseAdmin()

  const resultAwards = await supabase
    .from('results')
    .select('result_awards ( awards ( title ) )')
    .eq('rider_id', riderId)
    .eq('season', year)
    .neq('status', 'dns') // the rider page hides dns results entirely
  if (resultAwards.error) fail('resultAwards', resultAwards.error, { slug, year })

  const seasonAwards = await supabase
    .from('rider_awards')
    .select('awards ( title )')
    .eq('rider_id', riderId)
    .eq('season', year)
  if (seasonAwards.error) fail('seasonAwards', seasonAwards.error, { slug, year })

  const titles: string[] = []
  for (const result of resultAwards.data ?? []) {
    for (const ra of result.result_awards ?? []) {
      if (ra.awards) titles.push(ra.awards.title)
    }
  }
  for (const sa of seasonAwards.data ?? []) {
    if (sa.awards) titles.push(sa.awards.title)
  }
  return awardLines(titles)
}

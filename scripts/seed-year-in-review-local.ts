/**
 * LOCAL ONLY. Seeds the year in review test data so the page can be viewed:
 * the two riders in docs/plans/year-in-review-reference/season-data.json get
 * their season's rides as events, finished results and stored route geometry.
 * No RideWithGPS call is made.
 *
 * Refuses to run unless NEXT_PUBLIC_SUPABASE_URL points at 127.0.0.1 or localhost.
 * Both riders must already exist in the local database (fred-chagnon and
 * tiago-varella-cid are in the seed).
 *
 * What it creates, all with a `yir-fixture-` slug prefix:
 * - a route per distinct RideWithGPS id (a ride with several ids becomes one
 *   route with `rwgps_collection_id` = "yir-" and the ids joined by "-", a
 *   made-up value, with one stored segment per id)
 * - an event per distinct ride (status completed), shared by every rider who
 *   rode it: rides on the same date, of the same type and on the same
 *   RideWithGPS ids are one event, named after the first rider's entry. A
 *   series the award triggers count per season (Devil Week) therefore exists
 *   once, however many fixture riders finished it
 * - a finished result per rider per ride
 * - a route_geometries row per route, source_ref matching sourceRefFor
 *
 * Inserting results fires the award triggers, so the riders also get whatever
 * awards those produce for that season. --remove deletes those too: it clears
 * every rider_awards row of the two riders for the fixture year.
 *
 * Usage (re-running is safe; it clears its own rows first):
 *   npx tsx scripts/seed-year-in-review-local.ts
 *   npx tsx scripts/seed-year-in-review-local.ts --remove
 */
import './load-env'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/supabase'
import { encodePolyline } from '../lib/route-geometry/polyline'
import { sourceRefFor } from '../lib/route-geometry/build'
import type { LatLng } from '../lib/route-geometry/types'

const PREFIX = 'yir-fixture-'
const TORONTO_CHAPTER_ID = 'ad83d0b9-4d25-472b-9d3e-5732730d761c'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface FixtureRide {
  date: string
  name: string
  km: number
  time: string
  kind: string
  start: string | null
  devil_week: boolean
  rwgps_route_ids: string[]
  segments: string[]
  team?: string
}
interface FixtureRider {
  slug: string
  year: number
  rides: FixtureRide[]
}

const remove = process.argv.includes('--remove')

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
const host = new URL(url).hostname
if (host !== '127.0.0.1' && host !== 'localhost') {
  console.error(`Refusing to run: ${url} is not a local database`)
  process.exit(1)
}
console.log(`Database: ${url}`)

const supabase: SupabaseClient<Database> = createClient<Database>(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function check<T>(label: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${label}: ${res.error.message}`)
  return res.data
}

const eventType = (kind: string) => {
  if (kind === 'Populaire') return 'populaire'
  if (kind === 'Flèche') return 'fleche'
  if (kind === 'Permanent') return 'permanent'
  // Brevet, and "Audax (UAF)": real UAF Audax events are stored as 'brevet'
  // (see the 'UAF Audax Ride' event in supabase/seed.sql).
  return 'brevet'
}

const isoDate = (d: string, year: number) => {
  const [mon, day] = d.split(' ')
  const m = MONTHS.indexOf(mon) + 1
  return `${year}-${String(m).padStart(2, '0')}-${day.padStart(2, '0')}`
}

const parseSegment = (s: string): LatLng[] =>
  s
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [lng, lat] = pair.split(',').map(Number)
      return { lat, lng }
    })

const round5 = (n: number) => Math.round(n * 1e5) / 1e5

async function removeAll(riderSlugs: string[], year: number) {
  const events =
    check('find events', await supabase.from('events').select('id').like('slug', `${PREFIX}%`)) ??
    []
  const eventIds = events.map((e) => e.id)
  if (eventIds.length) {
    check('delete results', await supabase.from('results').delete().in('event_id', eventIds))
  }
  const riders =
    check('find riders', await supabase.from('riders').select('id').in('slug', riderSlugs)) ?? []
  if (riders.length) {
    check(
      'delete rider_awards',
      await supabase
        .from('rider_awards')
        .delete()
        .in(
          'rider_id',
          riders.map((r) => r.id)
        )
        .eq('season', year)
    )
  }
  check('delete events', await supabase.from('events').delete().like('slug', `${PREFIX}%`))
  const routes =
    check('find routes', await supabase.from('routes').select('id').like('slug', `${PREFIX}%`)) ??
    []
  if (routes.length) {
    const routeIds = routes.map((r) => r.id)
    check(
      'delete geometries',
      await supabase.from('route_geometries').delete().in('route_id', routeIds)
    )
    check('delete routes', await supabase.from('routes').delete().in('id', routeIds))
  }
  console.log(`Removed ${eventIds.length} events and ${routes.length} routes (and their results).`)
}

async function main() {
  const data = JSON.parse(
    readFileSync(
      join(process.cwd(), 'docs/plans/year-in-review-reference/season-data.json'),
      'utf8'
    )
  ) as { riders: FixtureRider[] }
  const year = data.riders[0].year
  const slugs = data.riders.map((r) => r.slug)

  await removeAll(slugs, year)
  if (remove) return

  const routeIds = new Map<string, string>()
  // One event per distinct ride, keyed by date, type and route ids.
  const eventIds = new Map<string, string>()
  let results = 0

  for (const rider of data.riders) {
    const [riderRow] =
      check(
        `find rider ${rider.slug}`,
        await supabase.from('riders').select('id').eq('slug', rider.slug)
      ) ?? []
    if (!riderRow) throw new Error(`Rider ${rider.slug} is not in the local database`)

    for (const ride of rider.rides) {
      const ids = ride.rwgps_route_ids
      const key = ids.join('-')
      let routeId: string | null = null

      if (ids.length > 0) {
        routeId = routeIds.get(key) ?? null
        if (!routeId) {
          const route = {
            rwgps_id: ids.length === 1 ? ids[0] : null,
            rwgps_collection_id: ids.length > 1 ? `yir-${key}` : null,
          }
          const row = check(
            `insert route ${key}`,
            await supabase
              .from('routes')
              .insert({
                slug: `${PREFIX}${key}`,
                name: ride.name,
                chapter_id: TORONTO_CHAPTER_ID,
                distance_km: ride.km,
                is_active: true,
                ...route,
              })
              .select('id')
              .single()
          )
          routeId = row!.id
          routeIds.set(key, routeId)

          const tracks = ride.segments.map(parseSegment)
          const all = tracks.flat()
          const sourceRef = sourceRefFor(route) as string
          check(
            `insert geometry ${key}`,
            await supabase.from('route_geometries').insert({
              route_id: routeId,
              source_ref: sourceRef,
              segments: tracks.map(encodePolyline),
              min_lat: round5(Math.min(...all.map((p) => p.lat))),
              min_lng: round5(Math.min(...all.map((p) => p.lng))),
              max_lat: round5(Math.max(...all.map((p) => p.lat))),
              max_lng: round5(Math.max(...all.map((p) => p.lng))),
              start_lat: round5(tracks[0][0].lat),
              start_lng: round5(tracks[0][0].lng),
              start_locality: ride.start,
            })
          )
        }
      }

      const type = eventType(ride.kind)
      const date = isoDate(ride.date, rider.year)
      // Riders who rode the same event share one row, as they do in real data.
      // A ride with no route (a flèche) is shared by date and type alone.
      const eventKey = `${date}|${type}|${key}`
      let eventId = eventIds.get(eventKey) ?? null
      if (!eventId) {
        const event = check(
          `insert event ${ride.name}`,
          await supabase
            .from('events')
            .insert({
              slug: `${PREFIX}${date}-${type}${key ? `-${key}` : ''}`,
              name: ride.name,
              chapter_id: TORONTO_CHAPTER_ID,
              route_id: routeId,
              event_type: type,
              // A flèche's distance is per team, so the event carries a nominal
              // 360 km and the result carries the real figure.
              distance_km: type === 'fleche' ? 360 : ride.km,
              event_date: date,
              status: 'completed',
              collection: ride.devil_week ? 'devil-week' : null,
            })
            .select('id')
            .single()
        )
        eventId = event!.id
        eventIds.set(eventKey, eventId)
      }

      const [h, m] = ride.time.split(':')
      check(
        `insert result ${ride.name}`,
        await supabase.from('results').insert({
          event_id: eventId,
          rider_id: riderRow.id,
          status: 'finished',
          finish_time: `${h}:${m}:00`,
          season: rider.year,
          distance_km: ride.km,
          team_name: type === 'fleche' ? (ride.team ?? null) : null,
        })
      )
      results += 1
    }
  }
  console.log(`Created ${routeIds.size} routes, ${eventIds.size} events and ${results} results.`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})

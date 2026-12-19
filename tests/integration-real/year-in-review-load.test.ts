import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'
import { encodePolyline } from '@/lib/route-geometry'
import { loadSeasonReview } from '@/lib/year-in-review/load'

// loadSeasonReview against the real local database. The season is derived from
// today so the fixtures never expire.

const supabase = getTestSupabase()

const YEAR = new Date().getFullYear()
const PRIOR = YEAR - 1
const PREFIX = 'inttest-yir-'

const RIDER = {
  id: '00000000-0000-4000-a000-0000000a1001',
  slug: `${PREFIX}rider`,
  email: `${PREFIX}rider@example.test`,
}
const OTHER = {
  id: '00000000-0000-4000-a000-0000000a1002',
  slug: `${PREFIX}other`,
  email: `${PREFIX}other@example.test`,
}
const EMPTY = {
  id: '00000000-0000-4000-a000-0000000a1003',
  slug: `${PREFIX}empty`,
  email: `${PREFIX}empty@example.test`,
}
const ALL = [RIDER, OTHER, EMPTY]

const seg = (lat0: number, lng0: number, n = 3) =>
  Array.from({ length: n }, (_, i) => ({ lat: lat0 + i * 0.1, lng: lng0 + i * 0.1 }))

let seq = 0
const nextId = () => {
  seq += 1
  return `00000000-0000-4000-a000-0000000a2${String(seq).padStart(3, '0')}`
}

async function cleanup() {
  const ids = ALL.map((r) => r.id)
  await supabase.from('results').delete().in('rider_id', ids) // cascades result_awards
  await supabase.from('rider_awards').delete().in('rider_id', ids)
  await supabase.from('events').delete().like('slug', `${PREFIX}%`)
  const { data: routes } = await supabase.from('routes').select('id').like('slug', `${PREFIX}%`)
  const routeIds = (routes ?? []).map((r) => r.id as string)
  if (routeIds.length) await supabase.from('route_geometries').delete().in('route_id', routeIds)
  await supabase.from('routes').delete().like('slug', `${PREFIX}%`)
  await supabase.from('riders').delete().in('id', ids)
  await supabase
    .from('riders')
    .delete()
    .in(
      'slug',
      ALL.map((r) => r.slug)
    )
  await supabase
    .from('riders')
    .delete()
    .in(
      'email',
      ALL.map((r) => r.email)
    )
}

async function seedRider(r: (typeof ALL)[number], extra: Record<string, unknown> = {}) {
  await checked(
    supabase.from('riders').insert({
      id: r.id,
      slug: r.slug,
      first_name: 'IntTest',
      last_name: r.slug.replace(PREFIX, ''),
      email: r.email,
      ...extra,
    }),
    `seed rider ${r.slug}`
  )
}

interface RouteOpts {
  name: string
  rwgpsId?: string | null
  collectionId?: string | null
  /** Stored geometry; its source_ref defaults to the route's reference. */
  segments?: { lat: number; lng: number }[][]
  sourceRef?: string
  locality?: string | null
}

async function seedRoute(o: RouteOpts): Promise<string> {
  const id = nextId()
  await checked(
    supabase.from('routes').insert({
      id,
      slug: `${PREFIX}route-${seq}`,
      name: o.name,
      chapter_id: TORONTO_CHAPTER_ID,
      distance_km: 200,
      is_active: true,
      rwgps_id: o.rwgpsId ?? null,
      rwgps_collection_id: o.collectionId ?? null,
    }),
    `seed route ${o.name}`
  )
  if (o.segments) {
    const first = o.segments[0][0]
    await checked(
      supabase.from('route_geometries').insert({
        route_id: id,
        source_ref:
          o.sourceRef ?? (o.rwgpsId ? `route:${o.rwgpsId}` : `collection:${o.collectionId}`),
        segments: o.segments.map(encodePolyline),
        min_lat: 0,
        min_lng: -90,
        max_lat: 90,
        max_lng: 0,
        start_lat: first.lat,
        start_lng: first.lng,
        start_locality: o.locality ?? null,
      }),
      `seed geometry ${o.name}`
    )
  }
  return id
}

interface EventOpts {
  name: string
  date: string
  type?: 'brevet' | 'populaire' | 'fleche' | 'permanent'
  km?: number
  routeId?: string | null
  collection?: string | null
  direction?: 'as_posted' | 'reversed'
  start?: { lat: number; lng: number } | null
}

async function seedEvent(o: EventOpts): Promise<string> {
  const id = nextId()
  await checked(
    supabase.from('events').insert({
      id,
      slug: `${PREFIX}event-${seq}`,
      name: o.name,
      chapter_id: TORONTO_CHAPTER_ID,
      route_id: o.routeId ?? null,
      event_type: o.type ?? 'brevet',
      distance_km: o.km ?? 200,
      event_date: o.date,
      status: 'completed',
      collection: o.collection ?? null,
      direction: o.direction ?? 'as_posted',
      start_lat: o.start?.lat ?? null,
      start_lng: o.start?.lng ?? null,
    }),
    `seed event ${o.name}`
  )
  return id
}

async function seedResult(
  riderId: string,
  eventId: string,
  km: number,
  season: number,
  o: { status?: string; finish?: string | null; team?: string | null } = {}
): Promise<string> {
  const id = nextId()
  await checked(
    supabase.from('results').insert({
      id,
      event_id: eventId,
      rider_id: riderId,
      status: o.status ?? 'finished',
      finish_time: o.finish === undefined ? '10:30:00' : o.finish,
      season,
      distance_km: km,
      team_name: o.team ?? null,
    }),
    `seed result ${id}`
  )
  return id
}

/** One finished ride for RIDER in YEAR on a plain route; returns the ids. */
async function simpleRide(date: string, name = 'Plain', km = 200) {
  const routeId = await seedRoute({
    name,
    rwgpsId: String(1000 + seq),
    segments: [seg(43, -81)],
    locality: 'Plainville',
  })
  const eventId = await seedEvent({ name, date, km, routeId })
  const resultId = await seedResult(RIDER.id, eventId, km, Number(date.slice(0, 4)))
  return { routeId, eventId, resultId }
}

beforeAll(cleanup)
beforeEach(async () => {
  await cleanup()
  await seedRider(RIDER)
})
afterEach(cleanup)

describe('loadSeasonReview (real DB)', () => {
  it('returns null for an unknown slug', async () => {
    expect(await loadSeasonReview(`${PREFIX}nobody`, YEAR)).toBeNull()
  })

  it('returns an empty review for a rider with no rides that season', async () => {
    await seedRider(EMPTY)
    const review = await loadSeasonReview(EMPTY.slug, YEAR)
    expect(review).not.toBeNull()
    expect(review!.rides).toEqual([])
    expect(review!.awards).toEqual([])
    expect(review!.year).toBe(YEAR)
  })

  it('loads the rider header fields', async () => {
    await simpleRide(`${YEAR}-03-15`)
    const review = await loadSeasonReview(RIDER.slug, YEAR)
    expect(review!.rider.slug).toBe(RIDER.slug)
    expect(review!.rider.name).toBe('IntTest rider')
    expect(
      review!.rider.riderNumber === null || typeof review!.rider.riderNumber === 'number'
    ).toBe(true)
  })

  it('counts finished rides only', async () => {
    const routeId = await seedRoute({ name: 'R', rwgpsId: '5001', segments: [seg(43, -81)] })
    const statuses = ['finished', 'dnf', 'dns', 'otl', 'dq']
    for (const [i, status] of statuses.entries()) {
      const e = await seedEvent({ name: `E-${status}`, date: `${YEAR}-04-${10 + i}`, routeId })
      await seedResult(RIDER.id, e, 200, YEAR, { status })
    }
    const review = await loadSeasonReview(RIDER.slug, YEAR)
    expect(review!.rides.map((r) => r.name)).toEqual(['E-finished'])
  })

  it('loads only the requested season and orders rides by date', async () => {
    await simpleRide(`${YEAR}-06-01`, 'June')
    await simpleRide(`${YEAR}-03-01`, 'March')
    await simpleRide(`${PRIOR}-05-01`, 'Last year')
    const review = await loadSeasonReview(RIDER.slug, YEAR)
    expect(review!.rides.map((r) => r.name)).toEqual(['March', 'June'])
    const prior = await loadSeasonReview(RIDER.slug, PRIOR)
    expect(prior!.rides.map((r) => r.name)).toEqual(['Last year'])
  })

  it("never includes another rider's rides", async () => {
    await seedRider(OTHER)
    const { eventId } = await simpleRide(`${YEAR}-03-01`, 'Mine')
    await seedResult(OTHER.id, eventId, 200, YEAR)
    const review = await loadSeasonReview(OTHER.slug, YEAR)
    expect(review!.rides).toHaveLength(1)
    const mine = await loadSeasonReview(RIDER.slug, YEAR)
    expect(mine!.rides).toHaveLength(1)
  })

  it('still loads a hidden rider', async () => {
    await supabase.from('riders').update({ hidden: true }).eq('id', RIDER.id)
    await simpleRide(`${YEAR}-03-01`)
    const review = await loadSeasonReview(RIDER.slug, YEAR)
    expect(review).not.toBeNull()
    expect(review!.rides).toHaveLength(1)
  })

  it('fills the ride fields from the event, result and route', async () => {
    const { routeId, resultId } = await simpleRide(`${YEAR}-03-15`, 'Plain', 300)
    const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
    expect(ride).toMatchObject({
      resultId,
      date: `${YEAR}-03-15`,
      name: 'Plain',
      eventType: 'brevet',
      distanceKm: 300,
      minutes: 630,
      cls: '300',
      startTown: 'Plainville',
      teamName: null,
      devilWeek: false,
      routeId,
    })
    expect(ride.line).toHaveLength(1)
    expect(ride.line![0]).toHaveLength(3)
    expect(ride.start!.lat).toBeCloseTo(43, 4)
  })

  it('has null minutes for a result with no finish time', async () => {
    const routeId = await seedRoute({ name: 'R', rwgpsId: '5002', segments: [seg(43, -81)] })
    const e = await seedEvent({ name: 'No time', date: `${YEAR}-04-01`, routeId })
    await seedResult(RIDER.id, e, 200, YEAR, { finish: null })
    const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
    expect(ride.minutes).toBeNull()
  })

  it('parses a finish time over 24 hours', async () => {
    const routeId = await seedRoute({ name: 'R', rwgpsId: '5003', segments: [seg(43, -81)] })
    const e = await seedEvent({ name: 'Long', date: `${YEAR}-04-01`, km: 1000, routeId })
    await seedResult(RIDER.id, e, 1000, YEAR, { finish: '65:25:00' })
    const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
    expect(ride.minutes).toBe(65 * 60 + 25)
    expect(ride.cls).toBe('1000')
  })

  it('flags Devil Week rides', async () => {
    const routeId = await seedRoute({ name: 'R', rwgpsId: '5004', segments: [seg(43, -81)] })
    const dw = await seedEvent({
      name: 'DW',
      date: `${YEAR}-06-15`,
      routeId,
      collection: 'devil-week',
    })
    const other = await seedEvent({ name: 'Not DW', date: `${YEAR}-06-20`, routeId })
    await seedResult(RIDER.id, dw, 200, YEAR)
    await seedResult(RIDER.id, other, 200, YEAR)
    const rides = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
    expect(rides.map((r) => [r.name, r.devilWeek])).toEqual([
      ['DW', true],
      ['Not DW', false],
    ])
  })

  describe('geometry', () => {
    it('has no line when the stored source_ref is stale', async () => {
      const routeId = await seedRoute({
        name: 'Stale',
        rwgpsId: '6001',
        segments: [seg(43, -81)],
        sourceRef: 'route:OLD',
        locality: 'Stale Town',
      })
      const e = await seedEvent({ name: 'Stale', date: `${YEAR}-04-01`, routeId })
      await seedResult(RIDER.id, e, 200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.line).toBeNull()
      expect(ride.start).toBeNull()
      expect(ride.startTown).toBeNull()
    })

    it('has no line when the route has no stored geometry', async () => {
      const routeId = await seedRoute({ name: 'Missing', rwgpsId: '6002' })
      const e = await seedEvent({ name: 'Missing', date: `${YEAR}-04-01`, routeId })
      await seedResult(RIDER.id, e, 200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.line).toBeNull()
    })

    it('has no line when the event has no route', async () => {
      const e = await seedEvent({ name: 'No route', date: `${YEAR}-04-01` })
      await seedResult(RIDER.id, e, 200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.routeId).toBeNull()
      expect(ride.line).toBeNull()
    })

    it('gives one segment per leg for a collection', async () => {
      const routeId = await seedRoute({
        name: 'Collection',
        collectionId: '7001',
        segments: [seg(43, -81), seg(44, -80), seg(45, -79)],
      })
      const e = await seedEvent({ name: 'Collection', date: `${YEAR}-04-01`, km: 1200, routeId })
      await seedResult(RIDER.id, e, 1200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.line).toHaveLength(3)
    })

    it('uses the event start coordinates and drops the town', async () => {
      const routeId = await seedRoute({
        name: 'Alt',
        rwgpsId: '6003',
        segments: [seg(43, -81)],
        locality: 'Posted Town',
      })
      const e = await seedEvent({
        name: 'Alt',
        date: `${YEAR}-04-01`,
        type: 'permanent',
        routeId,
        start: { lat: 43.05, lng: -81.05 },
      })
      await seedResult(RIDER.id, e, 200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.start!.lat).toBeCloseTo(43.05, 5)
      expect(ride.start!.lng).toBeCloseTo(-81.05, 5)
      expect(ride.startTown).toBeNull()
      expect(ride.line).not.toBeNull()
    })

    it("starts a reversed ride at the end of the line's last segment", async () => {
      const routeId = await seedRoute({
        name: 'Rev',
        collectionId: '7002',
        segments: [seg(43, -81), seg(44, -80)],
        locality: 'Posted Town',
      })
      const e = await seedEvent({
        name: 'Rev',
        date: `${YEAR}-04-01`,
        routeId,
        direction: 'reversed',
      })
      await seedResult(RIDER.id, e, 200, YEAR)
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.start!.lat).toBeCloseTo(44.2, 4)
      expect(ride.start!.lng).toBeCloseTo(-79.8, 4)
    })
  })

  describe('flèche', () => {
    it("uses the result's distance and team name and has no line", async () => {
      // Even a stored matching geometry must not be drawn for a flèche.
      const routeId = await seedRoute({ name: 'F', rwgpsId: '8001', segments: [seg(43, -81)] })
      const e = await seedEvent({
        name: 'Fleche',
        date: `${YEAR}-05-15`,
        type: 'fleche',
        km: 360,
        routeId,
      })
      await seedResult(RIDER.id, e, 426, YEAR, { team: 'Team Chamois', finish: '24:00:00' })
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.distanceKm).toBe(426)
      expect(ride.teamName).toBe('Team Chamois')
      expect(ride.cls).toBe('fleche')
      expect(ride.line).toBeNull()
      expect(ride.start).toBeNull()
      expect(ride.startTown).toBeNull()
    })

    it('takes team names only from flèches', async () => {
      const routeId = await seedRoute({ name: 'B', rwgpsId: '8002', segments: [seg(43, -81)] })
      const e = await seedEvent({ name: 'Brevet', date: `${YEAR}-05-15`, routeId })
      await seedResult(RIDER.id, e, 200, YEAR, { team: 'Stray' })
      const [ride] = (await loadSeasonReview(RIDER.slug, YEAR))!.rides
      expect(ride.teamName).toBeNull()
    })
  })

  describe('awards', () => {
    async function awardId(slug: string): Promise<string> {
      const row = await checked(
        supabase.from('awards').select('id').eq('slug', slug).single(),
        `award ${slug}`
      )
      return (row as { id: string }).id
    }

    it('lists season awards, counted, plus result awards, with First Brevet dropped and Devil Week once', async () => {
      const a = await simpleRide(`${YEAR}-03-01`, 'A')
      const b = await simpleRide(`${YEAR}-03-08`, 'B')
      const dw = await awardId('completed-devil-week')
      for (const resultId of [a.resultId, b.resultId]) {
        await checked(
          supabase.from('result_awards').upsert({ result_id: resultId, award_id: dw }),
          'dw'
        )
      }
      const cup = await awardId('coronation-cup')
      const org = await awardId('organiser-of-the-year')
      await checked(
        supabase.from('rider_awards').insert([
          { rider_id: RIDER.id, award_id: cup, season: YEAR },
          { rider_id: RIDER.id, award_id: cup, season: YEAR },
          { rider_id: RIDER.id, award_id: org, season: YEAR },
          { rider_id: RIDER.id, award_id: org, season: PRIOR },
        ]),
        'rider awards'
      )
      // The first-brevet trigger gives A a First Brevet result award.
      const fb = await supabase
        .from('result_awards')
        .select('result_id')
        .eq('award_id', await awardId('first-brevet'))
        .in('result_id', [a.resultId, b.resultId])
      expect(fb.data?.length).toBe(1)

      const review = await loadSeasonReview(RIDER.slug, YEAR)
      expect(review!.awards).toEqual([
        'Coronation Cup × 2',
        'Completed Devil Week',
        'Organiser of the Year',
      ])
    })

    it('ignores season awards from other years', async () => {
      await simpleRide(`${YEAR}-03-01`)
      await checked(
        supabase.from('rider_awards').insert({
          rider_id: RIDER.id,
          award_id: await awardId('organiser-of-the-year'),
          season: PRIOR,
        }),
        'prior award'
      )
      const review = await loadSeasonReview(RIDER.slug, YEAR)
      expect(review!.awards).toEqual([])
    })
  })
})

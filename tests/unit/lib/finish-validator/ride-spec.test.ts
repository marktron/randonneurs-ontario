import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import { encodePolyline } from '@/lib/route-geometry'

// ----------------------------------------------------------------------------
// Mocks for the loader. The pure assembly below needs none of them.
// ----------------------------------------------------------------------------

type Response = { data: unknown; error: unknown }
let tables: Record<string, Response> = {}
const queried: string[] = []

const mockFrom = vi.fn((table: string) => {
  queried.push(table)
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    single: () => builder,
    maybeSingle: () => builder,
    then: (resolve: (value: Response) => unknown) =>
      Promise.resolve(tables[table] ?? { data: null, error: null }).then(resolve),
  }
  return builder
})
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: vi.fn(() => ({ from: mockFrom })),
}))

const mockFetchRouteMap = vi.fn()
vi.mock('@/lib/rwgps', () => ({
  fetchRwgpsRouteMap: (...args: unknown[]) => mockFetchRouteMap(...args),
}))

const mockLoadRwgpsControls = vi.fn()
vi.mock('@/lib/events/import-controls', () => ({
  loadRwgpsControlsForEvent: (...args: unknown[]) => mockLoadRwgpsControls(...args),
}))

vi.mock('@/lib/errors', () => ({ logError: vi.fn() }))

import {
  assembleRideSpec,
  loadRideSpecForEvent,
  type AssembleRideSpecInput,
  type LinePoint,
  type RideSpecControl,
  type RideSpecEvent,
} from '@/lib/finish-validator/ride-spec'

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const KM_LAT = 1 / 111.195 // degrees of latitude in one km on the haversine sphere

/** A line running north from (44, -79), one point per km, carrying RideWithGPS-style distances. */
function northLine(totalKm: number, fromKm = 0): LinePoint[] {
  const points: LinePoint[] = []
  for (let km = 0; km <= totalKm; km++) {
    points.push({ lat: 44 + (fromKm + km) * KM_LAT, lng: -79, km })
  }
  return points
}

const latAt = (km: number) => 44 + km * KM_LAT

const event = (overrides: Partial<RideSpecEvent> = {}): RideSpecEvent => ({
  event_date: '2026-06-13',
  start_time: '07:00:00',
  distance_km: 200,
  event_type: 'brevet',
  direction: 'as_posted',
  start_offset_km: null,
  ...overrides,
})

const control = (name: string, km: number, overrides: Partial<RideSpecControl> = {}) => ({
  id: `c-${name}`,
  name,
  distance_km: km,
  lat: latAt(km),
  lng: -79,
  radius_m: 500,
  ...overrides,
})

const postedControls = () => [control('Start', 0), control('Midway', 100), control('Finish', 205)]

function input(overrides: Partial<AssembleRideSpecInput> = {}): AssembleRideSpecInput {
  return {
    event: event(),
    controls: postedControls(),
    route: { kind: 'single', points: northLine(205), totalKm: 205 },
    routePrecisionM: 0,
    ...overrides,
  }
}

function expectSpec(result: ReturnType<typeof assembleRideSpec>) {
  if (!result.ok) throw new Error(`expected a spec, got: ${result.reason}`)
  return result.spec
}

function expectReason(result: { ok: boolean; reason?: string }): string {
  if (result.ok) throw new Error('expected a refusal')
  return result.reason as string
}

// ----------------------------------------------------------------------------
// assembleRideSpec
// ----------------------------------------------------------------------------

describe('assembleRideSpec', () => {
  it('builds the spec for a ride as posted', () => {
    const spec = expectSpec(assembleRideSpec(input({ submittedElapsedMin: 626 })))

    // 07:00 on the event date, Toronto time (EDT in June: 11:00 UTC).
    expect(spec.startAt).toBe(createTorontoDate(2026, 5, 13, 7, 0).getTime())
    expect(new Date(spec.startAt).toISOString()).toBe('2026-06-13T11:00:00.000Z')
    expect(spec.nominalKm).toBe(200)
    expect(spec.routeKm).toBeCloseTo(205, 5)
    expect(spec.route[0]).toMatchObject({ lat: 44, lng: -79, km: 0 })
    expect(spec.route[spec.route.length - 1].km).toBeCloseTo(205, 5)
    expect(spec.routePrecisionM).toBe(0)
    expect(spec.submittedElapsedMin).toBe(626)
    expect(spec.controls).toEqual([
      { id: 'c-Start', name: 'Start', km: 0, lat: latAt(0), lng: -79, radiusM: 500 },
      { id: 'c-Midway', name: 'Midway', km: 100, lat: latAt(100), lng: -79, radiusM: 500 },
      { id: 'c-Finish', name: 'Finish', km: 205, lat: latAt(205), lng: -79, radiusM: 500 },
    ])
  })

  it('keeps the distances RideWithGPS gives the line, which the controls are measured in', () => {
    // RideWithGPS measures this line 1% longer than the straight-line sum.
    const points = northLine(205).map((p) => ({ ...p, km: (p.km as number) * 1.01 }))
    const spec = expectSpec(
      assembleRideSpec(input({ route: { kind: 'single', points, totalKm: 207.05 } }))
    )

    expect(spec.routeKm).toBeCloseTo(207.05, 5)
    expect(spec.route[100].km).toBeCloseTo(101, 5)
  })

  it('measures the line itself when it carries no distances', () => {
    const points = northLine(205).map(({ lat, lng }) => ({ lat, lng }))
    const spec = expectSpec(assembleRideSpec(input({ route: { kind: 'single', points } })))

    expect(spec.routeKm).toBeGreaterThan(204)
    expect(spec.routeKm).toBeLessThan(206)
  })

  it('turns the line around for a reversed ride, so it matches controls stored in ride order', () => {
    // Stored controls of a reversed ride already run from the ride's start,
    // which is the posted finish.
    const controls = [
      control('Finish town', 0, { lat: latAt(205) }),
      control('Midway', 105, { lat: latAt(100) }),
      control('Start town', 205, { lat: latAt(0) }),
    ]
    const spec = expectSpec(
      assembleRideSpec(input({ event: event({ direction: 'reversed' }), controls }))
    )

    expect(spec.route[0].lat).toBeCloseTo(latAt(205), 6)
    expect(spec.route[0].km).toBe(0)
    expect(spec.route[spec.route.length - 1].lat).toBeCloseTo(44, 6)
    expect(spec.route[spec.route.length - 1].km).toBeCloseTo(205, 5)
    // Distances only ever increase along the ride.
    for (let i = 1; i < spec.route.length; i++) {
      expect(spec.route[i].km).toBeGreaterThanOrEqual(spec.route[i - 1].km)
    }
    // Each control sits on the line at its own distance.
    for (const c of spec.controls) {
      const at = spec.route.find((p) => Math.abs(p.km - c.km) < 1e-6)
      expect(at?.lat).toBeCloseTo(c.lat as number, 6)
    }
    expect(spec.controls.map((c) => c.km)).toEqual([0, 105, 205])
  })

  it('starts the line at an alternate start and wraps it round to the same point', () => {
    const controls = [
      control('Rider start', 0, { lat: latAt(50) }),
      control('Midway', 50, { lat: latAt(100) }),
      control('Posted start/finish', 155, { lat: latAt(205) }),
      control('Rider start', 205, { lat: latAt(50) }),
    ]
    const spec = expectSpec(
      assembleRideSpec(input({ event: event({ start_offset_km: 50 }), controls }))
    )

    expect(spec.route[0].km).toBe(0)
    expect(spec.route[0].lat).toBeCloseTo(latAt(50), 6)
    expect(spec.routeKm).toBeCloseTo(205, 5)
    expect(spec.route[spec.route.length - 1].lat).toBeCloseTo(latAt(50), 6)
    // 50 km into the ride is km 100 of the posted route.
    const at50 = spec.route.find((p) => Math.abs(p.km - 50) < 1e-6)
    expect(at50?.lat).toBeCloseTo(latAt(100), 6)
    // Past the posted finish the ride carries on from the posted start.
    const at165 = spec.route.find((p) => Math.abs(p.km - 165) < 1e-6)
    expect(at165?.lat).toBeCloseTo(latAt(10), 6)
  })

  it('handles an alternate start ridden reversed', () => {
    const spec = expectSpec(
      assembleRideSpec(
        input({
          event: event({ direction: 'reversed', start_offset_km: 50 }),
          controls: [control('Rider start', 0, { lat: latAt(50) })],
        })
      )
    )

    expect(spec.route[0].lat).toBeCloseTo(latAt(50), 6)
    // Reversed from km 50: 10 km into the ride is km 40 of the posted route.
    const at10 = spec.route.find((p) => Math.abs(p.km - 10) < 1e-6)
    expect(at10?.lat).toBeCloseTo(latAt(40), 6)
    expect(spec.routeKm).toBeCloseTo(205, 5)
  })

  it('refuses an alternate start that lies beyond the end of the route', () => {
    const reason = expectReason(assembleRideSpec(input({ event: event({ start_offset_km: 230 }) })))

    expect(reason).toMatch(/start point is 230\.0 km along the route.*only 205\.0 km long/)
  })

  it('passes a control without coordinates through with none, so it is timed from the line', () => {
    const controls = [
      control('Start', 0),
      control('No pin', 100, { lat: null, lng: null }),
      control('Half a pin', 150, { lng: null }),
      control('Finish', 205),
    ]
    const spec = expectSpec(assembleRideSpec(input({ controls })))

    expect(spec.controls[1]).toMatchObject({ name: 'No pin', km: 100, lat: null, lng: null })
    expect(spec.controls[2]).toMatchObject({ name: 'Half a pin', lat: null, lng: null })
    expect(spec.controls[0].lat).toBe(latAt(0))
  })

  it('gives a control with no stored radius the default one', () => {
    const controls = [control('Start', 0, { radius_m: null }), control('Finish', 205)]
    const spec = expectSpec(assembleRideSpec(input({ controls })))

    expect(spec.controls[0].radiusM).toBe(500)
  })

  it('refuses an event with no start time', () => {
    const reason = expectReason(assembleRideSpec(input({ event: event({ start_time: null }) })))

    expect(reason).toMatch(/no start time/i)
    expect(reason).toMatch(/set the start time/i)
  })

  it('refuses a flèche', () => {
    const reason = expectReason(
      assembleRideSpec(input({ event: event({ event_type: 'fleche', distance_km: 360 }) }))
    )

    expect(reason).toMatch(/flèche is a team ride/i)
  })

  it('refuses a ride under 200 km while the club has no time limit for them', () => {
    const reason = expectReason(
      assembleRideSpec(
        input({
          event: event({ event_type: 'populaire', distance_km: 100 }),
          controls: [control('Start', 0), control('Finish', 102)],
          route: { kind: 'single', points: northLine(102) },
        })
      )
    )

    expect(reason).toMatch(/under 200 km/i)
  })

  it("runs the clock from a rider's approved pre-ride start", () => {
    const spec = expectSpec(
      assembleRideSpec(input({ startOverride: { date: '2026-06-06', time: '06:30:00' } }))
    )

    expect(spec.startAt).toBe(createTorontoDate(2026, 5, 6, 6, 30).getTime())
  })

  it('refuses a route line much shorter than the event', () => {
    const reason = expectReason(
      assembleRideSpec(
        input({
          controls: [control('Start', 0)],
          route: { kind: 'single', points: northLine(150) },
        })
      )
    )

    expect(reason).toMatch(/route line is 150\.0 km long, but this is a 200 km event/)
  })

  it('refuses a route line much longer than the event', () => {
    const reason = expectReason(
      assembleRideSpec(
        input({
          controls: [control('Start', 0)],
          route: { kind: 'single', points: northLine(310) },
        })
      )
    )

    expect(reason).toMatch(/looks like the wrong one/)
  })

  it('refuses controls that lie beyond the end of the route', () => {
    const controls = [control('Start', 0), control('Finish', 215)]
    const reason = expectReason(assembleRideSpec(input({ controls })))

    expect(reason).toMatch(/"Finish" is at 215\.0 km, but the route is only 205\.0 km long/)
  })

  it('refuses a route with no usable line', () => {
    const reason = expectReason(
      assembleRideSpec(input({ route: { kind: 'single', points: [{ lat: 44, lng: -79 }] } }))
    )

    expect(reason).toMatch(/no line to compare/i)
  })

  it('places leg-tagged controls on a single route where the brevet card times them', () => {
    // Distances restart on the second leg; the card (controlWindowDistancesKm)
    // times "Finish" at 205 km from the start, not at 105.
    const controls = [
      control('Start', 0, { leg_rwgps_id: 'a', leg_name: 'Leg 1' }),
      control('Midway', 100, { leg_rwgps_id: 'a', leg_name: 'Leg 1' }),
      control('Midway out', 0, { leg_rwgps_id: 'b', leg_name: 'Leg 2' }),
      control('Finish', 105, { leg_rwgps_id: 'b', leg_name: 'Leg 2' }),
    ]

    const spec = expectSpec(assembleRideSpec(input({ controls })))

    expect(spec.controls.map((c) => [c.name, c.km])).toEqual([
      ['Start', 0],
      ['Midway', 100],
      ['Midway out', 100],
      ['Finish', 205],
    ])
  })

  it('takes the stricter time limit when the stored distance is not a standard one', () => {
    // A hand-entered 210 km event on a 212 km route is ridden as a 200, not a 300.
    const spec = expectSpec(
      assembleRideSpec(
        input({
          event: event({ distance_km: 210 }),
          controls: [control('Start', 0), control('Finish', 212)],
          route: { kind: 'single', points: northLine(212) },
        })
      )
    )

    expect(spec.nominalKm).toBe(200)
  })

  it('keeps the event band for a standard distance', () => {
    const spec = expectSpec(
      assembleRideSpec(
        input({
          event: event({ distance_km: 300 }),
          controls: [control('Start', 0), control('Finish', 304)],
          route: { kind: 'single', points: northLine(304) },
        })
      )
    )

    expect(spec.nominalKm).toBe(300)
  })

  it('stretches the simplified stored line to the distance of the last control', () => {
    // The stored line cuts corners: 200 km on the ground for a 204.5 km route.
    const points = northLine(200).map(({ lat, lng }) => ({ lat, lng }))
    const controls = [control('Start', 0), control('Midway', 102), control('Finish', 204.5)]
    const spec = expectSpec(
      assembleRideSpec(input({ controls, route: { kind: 'single', points }, routePrecisionM: 400 }))
    )

    expect(spec.routePrecisionM).toBe(400)
    expect(spec.routeKm).toBeCloseTo(204.5, 3)
    expect(spec.controls[2].km).toBeCloseTo(204.5, 3)
  })

  describe('a collection ridden leg by leg', () => {
    const legControls = (): RideSpecControl[] => [
      control('Start', 0, { leg_rwgps_id: '111', leg_name: 'Leg 1' }),
      control('Overnight', 300, { leg_rwgps_id: '111', leg_name: 'Leg 1' }),
      control('Overnight', 0, { lat: latAt(300), leg_rwgps_id: '222', leg_name: 'Leg 2' }),
      control('Finish', 301, { lat: latAt(601), leg_rwgps_id: '222', leg_name: 'Leg 2' }),
    ]
    const legs = () => [
      // Given out of order: the controls say which leg comes first.
      { rwgpsId: '222', points: northLine(301, 300) },
      { rwgpsId: '111', points: northLine(300) },
    ]
    const legEvent = () => event({ distance_km: 600 })

    it('joins the legs in the order the controls give and measures controls from the event start', () => {
      const spec = expectSpec(
        assembleRideSpec(
          input({
            event: legEvent(),
            controls: legControls(),
            route: { kind: 'legs', legs: legs() },
          })
        )
      )

      expect(spec.routeKm).toBeCloseTo(601, 5)
      expect(spec.nominalKm).toBe(600)
      expect(spec.controls.map((c) => [c.name, c.km])).toEqual([
        ['Start', 0],
        ['Overnight', 300],
        ['Overnight', 300],
        ['Finish', 601],
      ])
      const at450 = spec.route.find((p) => Math.abs(p.km - 450) < 1e-6)
      expect(at450?.lat).toBeCloseTo(latAt(450), 6)
      for (let i = 1; i < spec.route.length; i++) {
        expect(spec.route[i].km).toBeGreaterThanOrEqual(spec.route[i - 1].km)
      }
    })

    it('refuses when a control does not say which leg it is on', () => {
      const controls = legControls()
      controls[1] = control('Overnight', 300)
      const reason = expectReason(
        assembleRideSpec(
          input({ event: legEvent(), controls, route: { kind: 'legs', legs: legs() } })
        )
      )

      expect(reason).toMatch(/not every control says which leg/i)
    })

    it('refuses controls of a later leg that are measured from the event start', () => {
      const controls = legControls()
      controls[2] = { ...controls[2], distance_km: 300 }
      controls[3] = { ...controls[3], distance_km: 601 }
      const reason = expectReason(
        assembleRideSpec(
          input({ event: legEvent(), controls, route: { kind: 'legs', legs: legs() } })
        )
      )

      expect(reason).toMatch(/leg 2 do not measure their distances from the start of that leg/i)
    })

    it('refuses legs that do not meet', () => {
      const apart = [
        { rwgpsId: '111', points: northLine(300) },
        { rwgpsId: '222', points: northLine(301, 340) },
      ]
      const reason = expectReason(
        assembleRideSpec(
          input({
            event: legEvent(),
            controls: legControls(),
            route: { kind: 'legs', legs: apart },
          })
        )
      )

      expect(reason).toMatch(/Leg 2 starts 40\.0 km from where leg 1 ends/)
    })

    it('refuses a leg whose controls do not fit its route', () => {
      const short = [
        { rwgpsId: '111', points: northLine(250) },
        { rwgpsId: '222', points: northLine(301, 250) },
      ]
      const reason = expectReason(
        assembleRideSpec(
          input({
            event: legEvent(),
            controls: legControls(),
            route: { kind: 'legs', legs: short },
          })
        )
      )

      expect(reason).toMatch(
        /Leg 1 is 250\.0 km long on RideWithGPS, but its last control is at 300\.0 km/
      )
    })

    it('refuses a missing leg', () => {
      const reason = expectReason(
        assembleRideSpec(
          input({
            event: legEvent(),
            controls: legControls(),
            route: { kind: 'legs', legs: [legs()[1]] },
          })
        )
      )

      expect(reason).toMatch(/route line of leg 2/i)
    })

    it('refuses a multi-leg event ridden reversed', () => {
      const reason = expectReason(
        assembleRideSpec(
          input({
            event: event({ distance_km: 600, direction: 'reversed' }),
            controls: legControls(),
            route: { kind: 'legs', legs: legs() },
          })
        )
      )

      expect(reason).toMatch(/several RideWithGPS routes and is ridden reversed/i)
    })
  })
})

// ----------------------------------------------------------------------------
// loadRideSpecForEvent
// ----------------------------------------------------------------------------

describe('loadRideSpecForEvent', () => {
  const eventRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'event-1',
    ...event(),
    route_id: 'route-1',
    routes: { id: 'route-1', rwgps_id: '4711', rwgps_collection_id: null },
    ...overrides,
  })
  const controlRows = () =>
    postedControls().map((c, i) => ({ ...c, position: i + 1, leg_rwgps_id: null, leg_name: null }))

  beforeEach(() => {
    vi.clearAllMocks()
    queried.length = 0
    tables = {
      events: { data: eventRow(), error: null },
      event_controls: { data: controlRows(), error: null },
      registrations: { data: null, error: null },
      route_geometries: { data: null, error: null },
    }
    mockFetchRouteMap.mockResolvedValue({ totalKm: 205, points: northLine(205), controls: [] })
    mockLoadRwgpsControls.mockResolvedValue({ ok: true, controls: [] })
  })

  it('uses the full RideWithGPS track and the saved controls', async () => {
    const result = await loadRideSpecForEvent('event-1', { submittedElapsedMin: 626 })

    if (!result.ok) throw new Error(result.reason)
    expect(mockFetchRouteMap).toHaveBeenCalledWith('4711')
    expect(result.routeSource).toBe('rwgps')
    expect(result.controlsSource).toBe('event_controls')
    expect(result.eventType).toBe('brevet')
    expect(result.spec.controlsKnown).toBeUndefined()
    expect(result.spec.routePrecisionM).toBe(0)
    expect(result.spec.routeKm).toBeCloseTo(205, 5)
    expect(result.spec.submittedElapsedMin).toBe(626)
    expect(result.spec.controls.map((c) => c.name)).toEqual(['Start', 'Midway', 'Finish'])
    // The stored line is not read when RideWithGPS answers.
    expect(queried).not.toContain('route_geometries')
  })

  it('falls back to the stored line, at 400 m precision, when RideWithGPS cannot be reached', async () => {
    mockFetchRouteMap.mockRejectedValue(new Error('RideWithGPS API access is not configured.'))
    tables.route_geometries = {
      data: {
        source_ref: 'route:4711',
        segments: [encodePolyline(northLine(205).map(({ lat, lng }) => ({ lat, lng })))],
      },
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1')

    if (!result.ok) throw new Error(result.reason)
    expect(result.routeSource).toBe('stored_geometry')
    expect(result.spec.routePrecisionM).toBe(400)
    expect(result.spec.routeKm).toBeCloseTo(205, 1)
  })

  it('refuses a stored line in several pieces', async () => {
    mockFetchRouteMap.mockRejectedValue(new Error('down'))
    tables.route_geometries = {
      data: { source_ref: 'route:4711', segments: ['abc', 'def'] },
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/several pieces/i)
  })

  it('refuses a stored line built from an older route', async () => {
    mockFetchRouteMap.mockRejectedValue(new Error('down'))
    tables.route_geometries = {
      data: { source_ref: 'route:999', segments: ['abc'] },
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/older route/i)
  })

  it('refuses when RideWithGPS is unreachable and nothing is stored', async () => {
    mockFetchRouteMap.mockRejectedValue(new Error('down'))

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/no copy of its line is stored/i)
  })

  it('refuses an event with no route, without calling RideWithGPS', async () => {
    tables.events = { data: eventRow({ route_id: null, routes: null }), error: null }

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/has no route/i)
    expect(mockFetchRouteMap).not.toHaveBeenCalled()
  })

  it('refuses a route with no RideWithGPS link', async () => {
    tables.events = {
      data: eventRow({ routes: { id: 'route-1', rwgps_id: null, rwgps_collection_id: null } }),
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/no RideWithGPS link/i)
  })

  it('refuses a flèche and an event with no start time before fetching anything', async () => {
    tables.events = { data: eventRow({ event_type: 'fleche' }), error: null }
    expect(expectReason(await loadRideSpecForEvent('event-1'))).toMatch(/flèche/i)

    tables.events = { data: eventRow({ start_time: null }), error: null }
    expect(expectReason(await loadRideSpecForEvent('event-1'))).toMatch(/no start time/i)

    expect(mockFetchRouteMap).not.toHaveBeenCalled()
  })

  it('says so when the event does not exist', async () => {
    tables.events = { data: null, error: { code: 'PGRST116' } }

    const result = await loadRideSpecForEvent('missing')

    expect(expectReason(result)).toMatch(/event of this result could not be found/i)
  })

  it('reads the controls from RideWithGPS when the event has none saved', async () => {
    tables.event_controls = { data: [], error: null }
    mockLoadRwgpsControls.mockResolvedValue({
      ok: true,
      controls: [
        { name: 'Start', distanceKm: 0, lat: latAt(0), lng: -79 },
        { name: 'Finish', distanceKm: 205, lat: latAt(205), lng: -79 },
      ],
    })

    const result = await loadRideSpecForEvent('event-1')

    if (!result.ok) throw new Error(result.reason)
    expect(mockLoadRwgpsControls).toHaveBeenCalledWith('event-1')
    expect(result.controlsSource).toBe('rwgps')
    expect(result.spec.controls.map((c) => [c.name, c.km, c.radiusM])).toEqual([
      ['Start', 0, 500],
      ['Finish', 205, 500],
    ])
  })

  it('still checks a route that marks no controls at all', async () => {
    tables.event_controls = { data: [], error: null }
    mockLoadRwgpsControls.mockRejectedValue(
      new Error('No control points found in the RWGPS route. Add controls as course points.')
    )

    const result = await loadRideSpecForEvent('event-1')

    if (!result.ok) throw new Error(result.reason)
    expect(result.controlsSource).toBe('none')
    expect(result.spec.controls).toEqual([])
    // ...but tells the engine nobody knows the controls, so it is never validated.
    expect(result.spec.controlsKnown).toBe(false)
  })

  it('refuses when the controls are neither saved nor readable just now', async () => {
    tables.event_controls = { data: [], error: null }
    mockLoadRwgpsControls.mockRejectedValue(new Error('Failed to fetch route: 503'))

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/no controls saved and they could not be read/i)
  })

  it("applies the rider's approved pre-ride start", async () => {
    tables.registrations = {
      data: { pre_ride_date: '2026-06-06', pre_ride_start_time: '06:30:00' },
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1', { riderId: 'rider-1' })

    if (!result.ok) throw new Error(result.reason)
    expect(result.spec.startAt).toBe(createTorontoDate(2026, 5, 6, 6, 30).getTime())
  })

  it('refuses, and does not fall back to the event start, when the pre-ride lookup fails', async () => {
    tables.registrations = { data: null, error: { message: 'connection reset' } }

    const result = await loadRideSpecForEvent('event-1', { riderId: 'rider-1' })

    expect(expectReason(result)).toMatch(/pre-ride/i)
    expect(mockFetchRouteMap).not.toHaveBeenCalled()
  })

  it("refuses live controls that RideWithGPS could not re-base on the rider's start", async () => {
    tables.events = { data: eventRow({ start_offset_km: 50 }), error: null }
    tables.event_controls = { data: [], error: null }
    mockLoadRwgpsControls.mockResolvedValue({
      ok: true,
      warning:
        "The rider's start point is beyond the end of the current route, so it was not applied.",
      controls: [
        { name: 'Start', distanceKm: 0, lat: latAt(0), lng: -79 },
        { name: 'Finish', distanceKm: 205, lat: latAt(205), lng: -79 },
      ],
    })

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/start/i)
  })

  it('uses the event start when no rider is named', async () => {
    tables.registrations = {
      data: { pre_ride_date: '2026-06-06', pre_ride_start_time: '06:30:00' },
      error: null,
    }

    const result = await loadRideSpecForEvent('event-1')

    if (!result.ok) throw new Error(result.reason)
    expect(result.spec.startAt).toBe(createTorontoDate(2026, 5, 13, 7, 0).getTime())
    expect(queried).not.toContain('registrations')
  })

  it('fetches every leg of a collection, in the order of the controls', async () => {
    tables.events = {
      data: eventRow({
        distance_km: 600,
        routes: { id: 'route-1', rwgps_id: null, rwgps_collection_id: '8387874' },
      }),
      error: null,
    }
    tables.event_controls = {
      data: [
        control('Start', 0, { leg_rwgps_id: '111', leg_name: 'Leg 1' }),
        control('Overnight', 300, { leg_rwgps_id: '111', leg_name: 'Leg 1' }),
        control('Overnight', 0, { lat: latAt(300), leg_rwgps_id: '222', leg_name: 'Leg 2' }),
        control('Finish', 301, { lat: latAt(601), leg_rwgps_id: '222', leg_name: 'Leg 2' }),
      ],
      error: null,
    }
    mockFetchRouteMap.mockImplementation(async (id: string) =>
      id === '111'
        ? { totalKm: 300, points: northLine(300), controls: [] }
        : { totalKm: 301, points: northLine(301, 300), controls: [] }
    )

    const result = await loadRideSpecForEvent('event-1')

    if (!result.ok) throw new Error(result.reason)
    expect(mockFetchRouteMap.mock.calls.map((c) => c[0])).toEqual(['111', '222'])
    expect(result.routeSource).toBe('rwgps')
    expect(result.spec.routeKm).toBeCloseTo(601, 5)
  })

  it('refuses a collection when one leg cannot be fetched', async () => {
    tables.events = {
      data: eventRow({
        distance_km: 600,
        routes: { id: 'route-1', rwgps_id: null, rwgps_collection_id: '8387874' },
      }),
      error: null,
    }
    tables.event_controls = {
      data: [control('Start', 0, { leg_rwgps_id: '111', leg_name: 'Leg 1' })],
      error: null,
    }
    mockFetchRouteMap.mockRejectedValue(new Error('down'))

    const result = await loadRideSpecForEvent('event-1')

    expect(expectReason(result)).toMatch(/one of them could not be fetched/i)
  })
})

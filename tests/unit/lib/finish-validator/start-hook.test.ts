/**
 * Routes that come back inside a control's radius at another point of the
 * route: a hook out of town that passes 470 m from the start again after a
 * kilometre, a lap round the block, a finish approached by a loop that skirts
 * it. A control is a place and a distance along the route; the pass that
 * counts is the one where the rider is at that distance.
 * Every ride here is invented (see simulate.ts).
 */
import { describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import { haversineMeters } from '@/lib/geo'
import {
  buildRouteLine,
  densifyRoute,
  pointAtKm,
  routeLengthKm,
} from '@/lib/finish-validator/route'
import {
  controlsAlong,
  movedBy,
  simulateRide,
  type SimulatedRide,
} from '@/lib/finish-validator/simulate'
import type {
  ParsedTrack,
  RideSpec,
  RoutePoint,
  ValidatorControl,
} from '@/lib/finish-validator/types'
import { validateRide } from '@/lib/finish-validator/validate'

const MIN = 60_000
const H = 60 * MIN
const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
const S = { lat: 44.57, lng: -80.94 }

/** A route through corners given in metres east and north of the start. */
const routeOf = (corners: number[][]): RoutePoint[] =>
  densifyRoute(buildRouteLine(corners.map(([e, n]) => movedBy(S, e, n))), 50)

/** The first corners as given, then 200 km of country: `dir` 1 heads north, -1 south. */
const withHead = (head: number[][], dir: 1 | -1 = 1) => {
  const x = head[head.length - 1][0]
  return routeOf([
    ...head,
    [x, dir * 60_000],
    [40_000, dir * 60_000],
    [40_000, dir * 120_000],
    [90_000, dir * 120_000],
  ])
}

const specFor = (route: RoutePoint[], controls: ValidatorControl[]): RideSpec => ({
  startAt,
  nominalKm: 200,
  routeKm: routeLengthKm(route),
  route,
  controls,
})
const blockers = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => e.code)
const explain = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => `${e.code}: ${e.message}`)
const expectClean = (r: ReturnType<typeof validateRide>) => {
  expect(explain(r)).toEqual([])
  expect(r.verdict).toBe('validated')
}

/** When the recording is closest to a place. */
const closestAt = (track: ParsedTrack, place: { lat: number; lng: number }) => {
  let best = Infinity
  let at = 0
  for (const p of track.points) {
    const m = haversineMeters(place.lat, place.lng, p.lat, p.lng)
    if (m < best) {
      best = m
      at = p.t as number
    }
  }
  return at
}

/** When the recording first comes within `withinM` of a place. */
const firstWithin = (track: ParsedTrack, place: { lat: number; lng: number }, withinM: number) => {
  for (const p of track.points) {
    if (haversineMeters(place.lat, place.lng, p.lat, p.lng) <= withinM) return p.t as number
  }
  throw new Error('never there')
}

const starts: { name: string; head: number[][]; dir: 1 | -1 }[] = [
  {
    name: 'a hook that leaves the start radius and comes back to 472 m from the start after 1.3 km',
    head: [
      [0, 0],
      [560, 0],
      [560, 400],
      [250, 400],
    ],
    dir: 1,
  },
  {
    name: 'a short hook that is back inside the radius after 0.75 km',
    head: [
      [0, 0],
      [540, 0],
      [540, 150],
      [440, 150],
    ],
    dir: 1,
  },
  {
    name: 'a 1.8 km lap round the block that passes 15 m from the start again',
    head: [
      [0, 0],
      [600, 0],
      [600, 300],
      [-15, 300],
      [-15, 0],
    ],
    dir: -1,
  },
  {
    name: 'a hook that never leaves the radius and passes 67 m from the start after 0.8 km',
    head: [
      [0, 0],
      [400, 0],
      [400, 60],
      [30, 60],
    ],
    dir: 1,
  },
]

describe('a route that comes back inside the radius of its start', () => {
  describe.each(starts)('$name', ({ head, dir }) => {
    const route = withHead(head, dir)
    const controls = controlsAlong(route, 4)
    const ride = (how: Partial<SimulatedRide>) =>
      validateRide(simulateRide(route, { startAt, seed: 1, ...how }), specFor(route, controls))

    it.each([1, 2, 3])(
      'a clean ride validates, timed from the real departure (seed %i)',
      (seed) => {
        const r = ride({ seed, preRollMin: 4 })

        expectClean(r)
        expect(r.passages[0].closestM as number).toBeLessThanOrEqual(30)
        expect(Math.abs((r.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(45_000)
        expect(r.stats.coveredKm).toBeGreaterThan(routeLengthKm(route) - 0.5)
      }
    )

    it('leaving four minutes early is an early start, though the rider is inside the radius again minutes later', () => {
      const r = ride({ leaveAfterMin: -4 })

      expect(r.verdict).toBe('review')
      expect(blockers(r)).toEqual(['early_start'])
      expect(r.passages[0].departedAt as number).toBeLessThan(startAt - 3 * MIN)
    })

    it('leaving six minutes early and waiting for the hour where the route comes back inside the radius is an early start', () => {
      // Where the route is back near the start: the closest point after the first 700 m.
      let backKm = 0.7
      for (let km = 0.7; km <= 2; km += 0.01) {
        const at = (k: number) => {
          const p = pointAtKm(route, k)
          return haversineMeters(S.lat, S.lng, p.lat, p.lng)
        }
        if (at(km) < at(backKm)) backKm = km
      }
      const r = ride({ leaveAfterMin: -6, stops: [{ km: backKm, minutes: 5 }] })

      expect(r.verdict).toBe('review')
      expect(blockers(r)).toEqual(['early_start'])
      expect(r.passages[0].departedAt as number).toBeLessThan(startAt - 5 * MIN)
    })

    it('riding the opening kilometres as a warm-up, coming back and leaving on time is timed from the second departure', () => {
      const out = routeOf(head)
      const warmUp = [...out, ...[...out].reverse().slice(1)]
      const r = ride({
        prologue: { points: warmUp, speedKmh: 24 },
        preRollMin: 3,
      })

      expectClean(r)
      expect(Math.abs((r.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(45_000)
    })

    it('a recording that begins down the hook does not show the start', () => {
      const r = ride({ recordFromKm: 0.7, leaveAfterMin: -5 })

      expect(r.verdict).toBe('review')
      expect(blockers(r).some((c) => c === 'start_not_recorded' || c === 'early_start')).toBe(true)
    })
  })
})

describe('a route that passes within the radius of a control at another distance', () => {
  // The control stands at C. The route comes north 450 m west of it (inside
  // its radius), goes round a block and reaches it from the north 1.25 km
  // later, then leaves east.
  const C = [0, 20_000]
  const before = [
    [-450, 0],
    [-450, 20_400],
    [0, 20_400],
    C,
    [30_000, 20_000],
    [30_000, 90_000],
    [80_000, 90_000],
    [80_000, 110_000],
  ]
  // The same block ridden the other way: the control first, the skirt 1.25 km after it.
  const after = [
    [30_000, 20_000],
    C,
    [0, 20_400],
    [-450, 20_400],
    [-450, -30_000],
    [-50_000, -30_000],
    [-50_000, -90_000],
    [-60_000, -90_000],
  ]

  const setUp = (corners: number[][]) => {
    const origin = corners[0]
    const route = routeOf(corners.map(([e, n]) => [e - origin[0], n - origin[1]]))
    const place = movedBy(S, C[0] - origin[0], C[1] - origin[1])
    // The control's distance: where the line passes through its place.
    let kc = 0
    for (const p of route) {
      if (haversineMeters(place.lat, place.lng, p.lat, p.lng) < 1) kc = p.km
    }
    const T = routeLengthKm(route)
    const controls: ValidatorControl[] = [
      { name: 'Start', km: 0, ...pointAtKm(route, 0), radiusM: 500 },
      { name: 'Village', km: Math.round(kc * 100) / 100, ...place, radiusM: 500 },
      { name: 'Far', km: 120, ...pointAtKm(route, 120), radiusM: 500 },
      { name: 'Finish', km: Math.round(T * 10) / 10, ...pointAtKm(route, T), radiusM: 500 },
    ]
    return { route, place, kc, T, controls }
  }

  it.each([
    ['before', before],
    ['after', after],
  ])('the pass 1.25 km %s the control is not the control', (_, corners) => {
    const { route, place, kc, controls } = setUp(corners)
    expect(kc).toBeGreaterThan(20)
    const track = simulateRide(route, { startAt, seed: 2 })
    const r = validateRide(track, specFor(route, controls))

    expectClean(r)
    expect(r.passages[1].closestM as number).toBeLessThanOrEqual(30)
    expect(Math.abs((r.passages[1].arrivedAt as number) - closestAt(track, place))).toBeLessThan(
      30_000
    )
  })

  it('skirting the control before it closes and reaching it after is late', () => {
    const { route, kc, controls } = setUp(before)
    const closeAt = validateRide(simulateRide(route, { startAt }), specFor(route, controls))
      .passages[1].closeAt
    // At the skirt (1.25 km before) a minute before closing, at the control three minutes after.
    const slow = (kc - 1.25) / ((closeAt - MIN - startAt) / H)
    const track = simulateRide(route, {
      startAt,
      speedKmh: 24,
      speedOverrides: [
        { fromKm: 0, toKm: kc - 1.25, speedKmh: slow },
        { fromKm: kc - 1.25, toKm: kc, speedKmh: 18.75 },
      ],
    })
    const r = validateRide(track, specFor(route, controls))

    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['control_late'])
    expect(r.passages[1].arrivedAt as number).toBeGreaterThan(closeAt + MIN)
  })

  it('passing the control before it opens and skirting it after it opens is early', () => {
    const { route, kc, controls } = setUp(after)
    const openAt = validateRide(simulateRide(route, { startAt }), specFor(route, controls))
      .passages[1].openAt
    // Through the control four minutes before it opens; the skirt comes 1.25 km later.
    const fast = kc / ((openAt - 4 * MIN - startAt) / H)
    const track = simulateRide(route, {
      startAt,
      speedKmh: 22,
      speedOverrides: [
        { fromKm: 0, toKm: kc, speedKmh: fast },
        { fromKm: kc, toKm: kc + 1.5, speedKmh: 12 },
      ],
    })
    const r = validateRide(track, specFor(route, controls))

    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('control_early')
  })
})

describe('a finish approached by a loop that skirts it', () => {
  // The route passes 450 m west of the finish, goes round a block and ends
  // at the finish from the north, 1.25 km later.
  const route = routeOf([
    [0, 0],
    [0, 60_000],
    [40_000, 60_000],
    [40_000, 120_000],
    [89_550, 120_000],
    [89_550, 120_400],
    [90_000, 120_400],
    [90_000, 120_000],
  ])
  const T = routeLengthKm(route)
  const controls = controlsAlong(route, 4)
  const LIMIT = 13.5 * H

  it('is the geometry it claims to be', () => {
    const skirt = pointAtKm(route, T - 1.25)
    const end = pointAtKm(route, T)
    expect(haversineMeters(skirt.lat, skirt.lng, end.lat, end.lng)).toBeLessThan(460)
    const corner = pointAtKm(route, T - 0.85)
    expect(haversineMeters(corner.lat, corner.lng, end.lat, end.lng)).toBeGreaterThan(520)
  })

  it.each([1, 2, 3])('a clean ride is timed at the end of the route (seed %i)', (seed) => {
    const track = simulateRide(route, { startAt, seed, lingerMin: 3 })
    const r = validateRide(track, specFor(route, controls))

    expectClean(r)
    const reached = firstWithin(track, pointAtKm(route, T), 30)
    expect(Math.abs((r.finishAt as number) - reached)).toBeLessThan(30_000)
  })

  it('stopping where the route skirts the finish is not finishing', () => {
    const r = validateRide(
      simulateRide(route, { startAt, stopAtKm: T - 1.25, lingerMin: 5 }),
      specFor(route, controls)
    )

    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('finish_not_reached')
    expect(r.finishAt).toBeNull()
  })

  it('skirting the finish inside the limit and reaching it outside is over the limit', () => {
    // At the skirt a minute inside the limit; the last 1.25 km take four minutes.
    const slow = (T - 1.25) / ((LIMIT - MIN) / H)
    const track = simulateRide(route, {
      startAt,
      speedKmh: slow,
      speedOverrides: [{ fromKm: T - 1.25, toKm: T, speedKmh: 18.75 }],
      lingerMin: 3,
    })
    const r = validateRide(track, specFor(route, controls))

    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['over_time_limit'])
    expect(r.finishAt as number).toBeGreaterThan(startAt + LIMIT + MIN)
  })
})

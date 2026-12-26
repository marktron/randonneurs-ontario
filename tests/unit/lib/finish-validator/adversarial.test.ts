/**
 * Red-team scenarios for the finish validator. Two kinds:
 *  - "must not validate": a ride an organizer would refuse, dressed up to pass.
 *  - "must validate": real-world mess on a ride that is fine.
 * Every ride here is invented (see simulate.ts); they find bugs, they are not a score.
 */
import { describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import { haversineMeters } from '@/lib/geo'
import {
  buildRouteLine,
  pointAtKm,
  routeForRide,
  routeLengthKm,
} from '@/lib/finish-validator/route'
import {
  controlsAlong,
  makeFigureEightRoute,
  makeLollipopRoute,
  makeLoopRoute,
  makeOutAndBackRoute,
  makeStaircaseRoute,
  movedBy,
  routeSlice,
  simulateRide,
} from '@/lib/finish-validator/simulate'
import { parseFit } from '@/lib/finish-validator/parse-fit'
import { validateRide } from '@/lib/finish-validator/validate'
import {
  FILE_ID_FIELDS,
  FitBuilder,
  RECORD_FIELDS,
  fitAltitude,
  fitTimestamp,
  semicircles,
} from '@/tests/utils/fit-encoder'
import type {
  ParsedTrack,
  RideSpec,
  RoutePoint,
  ValidatorControl,
} from '@/lib/finish-validator/types'

const MIN = 60_000
const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
const loop = makeLoopRoute(44.1, -79.6, 203, 3)
const specFor = (
  route: RoutePoint[],
  controls: ValidatorControl[] | number = 5,
  over: Partial<RideSpec> = {}
): RideSpec => ({
  startAt,
  nominalKm: 200,
  routeKm: routeLengthKm(route),
  route,
  controls: typeof controls === 'number' ? controlsAlong(route, controls) : controls,
  ...over,
})
const blockers = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => e.code)
const explain = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => `${e.code}: ${e.message}`)
const expectClean = (r: ReturnType<typeof validateRide>) => {
  expect(explain(r)).toEqual([])
  expect(r.verdict).toBe('validated')
}

describe('rides that must not validate', () => {
  it('one lobe of a figure-eight ridden the wrong way round', () => {
    const route = makeFigureEightRoute(44.1, -79.6, 120, 83, 4)
    const T = routeLengthKm(route)
    // The same roads, second lobe reversed.
    const wrong = buildRouteLine([
      ...routeSlice(route, 0, 120),
      ...routeSlice(route, T, 120).slice(1),
    ])
    const controls = [0, 60, 120, T].map((km, i) => ({
      name: `C${i}`,
      km,
      ...pointAtKm(route, km),
      radiusM: 500,
    }))
    const r = validateRide(simulateRide(wrong, { startAt }), specFor(route, controls))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('wrong_direction')
  })

  it('the loop of a lollipop ridden the wrong way round', () => {
    const route = makeLollipopRoute(44.1, -79.6, 60, 83, 4)
    const T = routeLengthKm(route)
    const wrong = buildRouteLine([
      ...routeSlice(route, 0, 60),
      ...routeSlice(route, T - 60, 60).slice(1),
      ...routeSlice(route, T - 60, T).slice(1),
    ])
    const controls = [0, 60, T - 60, T].map((km, i) => ({
      name: `C${i}`,
      km,
      ...pointAtKm(route, km),
      radiusM: 500,
    }))
    const clean = validateRide(simulateRide(route, { startAt }), specFor(route, controls))
    expectClean(clean)
    const r = validateRide(simulateRide(wrong, { startAt }), specFor(route, controls))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('wrong_direction')
  })

  it('a whole loop ridden backwards', () => {
    const wrong = buildRouteLine(routeSlice(loop, 203, 0))
    const r = validateRide(simulateRide(wrong, { startAt }), specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('wrong_direction')
  })

  it('a start=finish loop with no other control: the finish is not credited while the rider is still at the start', () => {
    const controls = controlsAlong(loop, 2)
    // Rides the last 6 km of the loop to the start, then the loop, far too slowly.
    const track = simulateRide(loop, {
      startAt,
      speedKmh: 14.5,
      prologue: { points: routeSlice(loop, 197, 203), speedKmh: 20 },
    })
    const r = validateRide(track, specFor(loop, controls))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('over_time_limit')
    expect(r.elapsedMin).toBeGreaterThan(13.5 * 60)
  })

  it('road skipped during the ride is not made good by riding it before the start or after the finish', () => {
    const after = simulateRide(loop, {
      startAt,
      cuts: [{ fromKm: 155, toKm: 190 }],
      epilogue: { points: [pointAtKm(loop, 203), ...routeSlice(loop, 155, 190)] },
    })
    const r1 = validateRide(after, specFor(loop))
    expect(r1.verdict).toBe('review')
    expect(blockers(r1)).toContain('route_gap_shortcut')

    const before = simulateRide(loop, {
      startAt,
      cuts: [{ fromKm: 2, toKm: 30 }],
      prologue: {
        points: [...routeSlice(loop, 0, 30), ...routeSlice(loop, 30, 0).slice(1)],
        speedKmh: 30,
      },
    })
    const r2 = validateRide(before, specFor(loop))
    expect(r2.verdict).toBe('review')
    expect(blockers(r2)).toContain('route_gap_shortcut')
  })

  it('a finish 20 seconds over the limit, also when the finish coordinates are 300 m off the road', () => {
    for (const offM of [0, 300]) {
      const controls = controlsAlong(loop, 5)
      const f = controls[controls.length - 1]
      Object.assign(f, movedBy({ lat: f.lat as number, lng: f.lng as number }, offM, 0))
      // Quick on the road, then a very long stop 3 km from the end.
      const track = simulateRide(loop, {
        startAt,
        speedKmh: 25,
        stops: [{ km: 200, minutes: 300 }],
        lingerMin: 0,
      })
      const trueFinish = track.points[track.points.length - 1].t as number
      const limit = 13.5 * 60 * MIN
      const over = validateRide(
        track,
        specFor(loop, controls, { startAt: trueFinish - limit - 20_000 })
      )
      expect(over.verdict).toBe('review')
      expect(blockers(over)).toEqual(['over_time_limit'])
      const under = validateRide(
        track,
        specFor(loop, controls, { startAt: trueFinish - limit + 20_000 })
      )
      expectClean(under)
      expect(under.elapsedMin).toBeLessThanOrEqual(810)
    }
  })

  it('never credits an arrival before the rider is there, even when the control sits 300 m off the road', () => {
    const controls = controlsAlong(loop, 5)
    for (const c of controls.slice(1, 4))
      Object.assign(c, movedBy({ lat: c.lat as number, lng: c.lng as number }, 210, 210))
    const track = simulateRide(loop, {
      startAt,
      speedKmh: 22,
      paceVariation: 0,
      noiseM: 3,
      preRollMin: 0,
    })
    const r = validateRide(track, specFor(loop, controls))
    for (const [i, p] of r.passages.entries()) {
      if (i === 0 || i === 4) continue
      // The rider is level with the control where the road comes closest to its coordinates.
      let nearestKm = p.km
      let nearestM = Infinity
      for (let km = p.km - 0.6; km <= p.km + 0.6; km += 0.005) {
        const q = pointAtKm(loop, km)
        const m = haversineMeters(
          q.lat,
          q.lng,
          controls[i].lat as number,
          controls[i].lng as number
        )
        if (m < nearestM) {
          nearestM = m
          nearestKm = km
        }
      }
      const trueAt = startAt + (nearestKm / 22) * 3_600_000
      expect(p.arrivedAt as number).toBeGreaterThanOrEqual(trueAt - 15_000)
      expect(p.arrivedAt as number).toBeLessThanOrEqual(trueAt + 60_000)
    }
  })

  it('30 km in a car at 45 km/h, twice the pace of the rest of the ride', () => {
    const track = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 100, toKm: 130, speedKmh: 45 }],
    })
    const r = validateRide(track, specFor(loop))
    expect(blockers(r)).toContain('vehicle_speed')
  })

  it('a 9-minute lift at 90 km/h', () => {
    const track = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 100, toKm: 113.5, speedKmh: 90 }],
    })
    expect(blockers(validateRide(track, specFor(loop)))).toContain('vehicle_speed')
  })

  it('a lift across a paused recording', () => {
    const track = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 100, toKm: 112, speedKmh: 80 }],
      silentKm: [{ fromKm: 100, toKm: 112 }],
    })
    const r = validateRide(track, specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('route_gap_unrecorded')
  })

  it('a planned route with invented, evenly spaced times', () => {
    const track = simulateRide(loop, {
      startAt,
      paceVariation: 0,
      noiseM: 0,
      preRollMin: 0,
      lingerMin: 0,
      intervalS: 10,
    })
    const r = validateRide(track, specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('synthetic_track')
    // Even with a little scatter and two invented stops added.
    const dressed = simulateRide(loop, {
      startAt,
      paceVariation: 0,
      noiseM: 3,
      stops: [
        { km: 50, minutes: 10 },
        { km: 120, minutes: 20 },
      ],
    })
    expect(blockers(validateRide(dressed, specFor(loop)))).toContain('synthetic_track')
  })

  it('corners cut between points recorded a kilometre apart', () => {
    const route = makeStaircaseRoute(44.1, -79.6, 203, 600)
    const T = routeLengthKm(route)
    // One point at every second corner: 849 m in a straight line for 1200 m of route.
    const points: ParsedTrack['points'] = []
    let t = startAt
    for (let i = 0; i < route.length; i += 2) {
      if (i === 0)
        for (let s = 0; s < 6; s++)
          points.push({ lat: route[0].lat, lng: route[0].lng, t: (t += 10_000) })
      else points.push({ lat: route[i].lat, lng: route[i].lng, t: (t += 150_000 + (i % 7) * 4000) })
    }
    const last = route[route.length - 1]
    if (route.length % 2 === 0) points.push({ lat: last.lat, lng: last.lng, t: (t += 150_000) })
    const track: ParsedTrack = {
      format: 'gpx',
      kind: 'track',
      points,
      name: null,
      creator: null,
      warnings: [],
    }
    const r = validateRide(track, specFor(route, 5, { routeKm: T }))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['route_gaps_total'])
    // With the sparse-point rule switched off, the points count as close together, and
    // the recording is still found shorter than the road it is credited with (143 km of 203).
    const lax = validateRide(track, specFor(route, 5, { routeKm: T }), { sparseHopM: 1e9 })
    expect(lax.verdict).toBe('review')
    expect(blockers(lax)).toEqual(['route_gaps_total'])
    expect(lax.exceptions[0].message).toMatch(/shorter than the road it follows/)
  })

  it('many short gaps that add up', () => {
    const cuts = [20, 35, 50, 65, 80, 95, 110, 125, 140, 155, 170].map((km) => ({
      fromKm: km,
      toKm: km + 0.95,
      viaOffsetM: 400,
    }))
    const r = validateRide(simulateRide(loop, { startAt, cuts }), specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('route_gaps_total')
  })

  it('leaving 61 to 120 minutes after the official start, when the start control has closed', () => {
    for (const late of [61, 90, 119]) {
      const r = validateRide(
        simulateRide(loop, { startAt, leaveAfterMin: late, speedKmh: 26 }),
        specFor(loop)
      )
      expect(r.verdict).toBe('review')
      expect(blockers(r)).toContain('late_start')
    }
    expectClean(
      validateRide(simulateRide(loop, { startAt, leaveAfterMin: 55, speedKmh: 26 }), specFor(loop))
    )
  })

  it('starting early with the recording switched on down the road', () => {
    const r = validateRide(
      simulateRide(loop, { startAt, leaveAfterMin: -20, recordFromKm: 7 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('start_not_recorded')
  })

  it('a finish reached before the finish control opens (faster than 34 km/h overall)', () => {
    const r = validateRide(
      simulateRide(loop, { startAt, speedKmh: 36.5, lingerMin: 45 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('control_early')
  })

  it('turning round before the far end of an out-and-back with only a start and a finish control', () => {
    const route = makeOutAndBackRoute(45.3, -75.9, 204, 5)
    const r = validateRide(
      simulateRide(route, { startAt, cuts: [{ fromKm: 100, toKm: 104 }] }),
      specFor(route, 2)
    )
    expect(r.verdict).toBe('review')
    const r2 = validateRide(
      simulateRide(route, { startAt, cuts: [{ fromKm: 3, toKm: 201 }] }),
      specFor(route, 2)
    )
    expect(r2.verdict).toBe('review')
  })

  it('a recording from another day, or with its clock hours off', () => {
    const r = validateRide(
      simulateRide(loop, { startAt, clockOffsetMin: 7 * 24 * 60 }),
      specFor(loop)
    )
    expect(blockers(r)).toEqual(['wrong_day'])
    const r2 = validateRide(simulateRide(loop, { startAt, clockOffsetMin: 300 }), specFor(loop))
    expect(blockers(r2)).toEqual(['clock_shift'])
    const r3 = validateRide(simulateRide(loop, { startAt, clockOffsetMin: -47 }), specFor(loop))
    expect(blockers(r3)).toContain('early_start')
  })

  it('setting off round a loop and coming straight back to the start is not a finish', () => {
    const track = simulateRide(loop, {
      startAt,
      stopAtKm: 4,
      epilogue: { points: routeSlice(loop, 4, 0) },
    })
    // stopAtKm ends the ride, so ride the return by hand: out 4 km and back.
    const outAndHome = simulateRide(
      buildRouteLine([...routeSlice(loop, 0, 4), ...routeSlice(loop, 4, 0).slice(1)]),
      { startAt }
    )
    for (const t of [track, outAndHome]) {
      const r = validateRide(t, specFor(loop, 2))
      expect(r.verdict).toBe('review')
      expect(r.passages[1].status).toBe('missed')
      expect(r.elapsedMin).toBeNull()
    }
  })

  it('one lap of a two-lap route', () => {
    const lap = makeLoopRoute(44.1, -79.6, 101.5, 3)
    const twice = buildRouteLine([...lap, ...lap.slice(1)])
    const controls = [0, 101.5, 203].map((km, i) => ({
      name: `C${i}`,
      km,
      ...pointAtKm(twice, km),
      radiusM: 500,
    }))
    expectClean(
      validateRide(
        simulateRide(twice, { startAt, stops: [{ km: 101.5, minutes: 15 }] }),
        specFor(twice, controls)
      )
    )
    const r = validateRide(simulateRide(lap, { startAt, lingerMin: 30 }), specFor(twice, controls))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('finish_not_reached')
    // Second lap ridden the other way round.
    const wrong = buildRouteLine([...lap, ...routeSlice(lap, 101.5, 0).slice(1)])
    expect(validateRide(simulateRide(wrong, { startAt }), specFor(twice, controls)).verdict).toBe(
      'review'
    )
  })

  it('a clock that runs backwards, timestamps that are all the same, and a typed time that disagrees', () => {
    const track = simulateRide(loop, { startAt })
    const half = track.points.length >> 1
    const reset = {
      ...track,
      points: track.points.map((p, i) =>
        i > half ? { ...p, t: (p.t as number) - 3 * 3_600_000 } : p
      ),
    }
    expect(blockers(validateRide(reset, specFor(loop)))).toContain('clock_irregular')
    const frozen = { ...track, points: track.points.map((p) => ({ ...p, t: startAt + 3_600_000 })) }
    expect(validateRide(frozen, specFor(loop)).verdict).toBe('review')
    const typed = validateRide(track, specFor(loop, 5, { submittedElapsedMin: 9 * 60 }))
    expect(blockers(typed)).toEqual(['submitted_time_differs'])
    expectClean(validateRide(track, specFor(loop, 5, { submittedElapsedMin: 9 * 60 + 14 })))
  })

  it('a planned route, or a file with mostly untimed points, is unreadable rather than judged', () => {
    const track = simulateRide(loop, { startAt })
    expect(validateRide({ ...track, kind: 'route' }, specFor(loop)).verdict).toBe('unreadable')
    const untimed = {
      ...track,
      points: track.points.map((p, i) => (i % 3 ? { ...p, t: null } : p)),
    }
    expect(validateRide(untimed, specFor(loop)).verdict).toBe('unreadable')
    expect(validateRide({ ...track, points: [] }, specFor(loop)).verdict).toBe('unreadable')
  })

  it('passing an intermediate control before it opens, and after it closes', () => {
    // 36 km/h to the first control, then a crawl: inside the overall limit, but early at km 50.7.
    const fast = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 0, toKm: 52, speedKmh: 36.5 }],
      speedKmh: 20,
    })
    const r = validateRide(fast, specFor(loop))
    expect(blockers(r)).toContain('control_early')
    expect(r.passages[1].status).toBe('early')
    // A two-hour stop before the first control, then fast enough to finish in time.
    const slow = simulateRide(loop, { startAt, stops: [{ km: 40, minutes: 120 }], speedKmh: 27 })
    const r2 = validateRide(slow, specFor(loop))
    expect(blockers(r2)).toEqual(['control_late'])
    // The club may choose not to enforce intermediate closing times.
    const lenient = validateRide(slow, specFor(loop), { enforceIntermediateClose: false })
    expectClean(lenient)
    expect(lenient.exceptions.map((e) => `${e.severity} ${e.code}`)).toContain('note control_late')
    // Waiting at a control until it opens is allowed.
    const waited = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 0, toKm: 50.7, speedKmh: 36.5 }],
      stops: [{ km: 50.7, minutes: 20 }],
      speedKmh: 20,
    })
    expectClean(validateRide(waited, specFor(loop)))
  })

  it('a recording that begins already rolling away from the start, three minutes early', () => {
    const r = validateRide(
      simulateRide(loop, { startAt, recordFromKm: 0.35, leaveAfterMin: -3 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['early_start'])
    // Begun the same way but on time: fine.
    expectClean(validateRide(simulateRide(loop, { startAt, recordFromKm: 0.35 }), specFor(loop)))
  })

  it('one point every three minutes says too sparse, not off route', () => {
    const r = validateRide(simulateRide(loop, { startAt, intervalS: 180 }), specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['sparse_recording'])
  })

  it('a file the parser reports as damaged', () => {
    const track = simulateRide(loop, { startAt })
    track.warnings.push(
      'The checksum of the file does not match its contents, so the file may have been damaged or edited after the device wrote it.'
    )
    const r = validateRide(track, specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['file_damaged'])
  })
})

describe('messy rides that are fine and must validate', () => {
  it('riding to the start along the route with the device on, and driving home after', () => {
    const route = makeOutAndBackRoute(45.3, -75.9, 204, 5)
    const track = simulateRide(route, {
      startAt,
      prologue: { points: routeSlice(route, 6, 0), speedKmh: 20 },
      preRollMin: 12,
      epilogue: { points: routeSlice(route, 0, 40), speedKmh: 80 },
    })
    expectClean(validateRide(track, specFor(route)))
  })

  it('driving to the start of a loop with the device already recording', () => {
    const far = movedBy(pointAtKm(loop, 0), 20_000, 9_000)
    const track = simulateRide(loop, {
      startAt,
      prologue: { points: [far, pointAtKm(loop, 0)], speedKmh: 85 },
      preRollMin: 20,
    })
    expectClean(validateRide(track, specFor(loop)))
  })

  it('leaving the start, coming back for a forgotten bottle and leaving again', () => {
    const track = simulateRide(loop, {
      startAt,
      leaveAfterMin: 6,
      prologue: {
        points: [...routeSlice(loop, 0, 1.2), ...routeSlice(loop, 1.2, 0).slice(1)],
        speedKmh: 24,
      },
      preRollMin: 1,
    })
    const r = validateRide(track, specFor(loop))
    expectClean(r)
    expect(r.passages[0].departedAt as number).toBeGreaterThanOrEqual(startAt + 5 * MIN)
  })

  it('a shop 300 m off the route, a bottle dropped a kilometre back, and a long lunch', () => {
    const track = simulateRide(loop, {
      startAt,
      sideTrips: [{ km: 70, offM: 300, minutes: 12 }],
      doubleBacks: [{ km: 130, backKm: 1.1 }],
      stops: [{ km: 101.5, minutes: 50 }],
    })
    expectClean(validateRide(track, specFor(loop)))
  })

  it('auto-pause, smart recording, 15 m of GPS scatter, one point every 20 s', () => {
    expectClean(
      validateRide(
        simulateRide(loop, { startAt, dropStoppedPoints: true, stops: [{ km: 80, minutes: 30 }] }),
        specFor(loop)
      )
    )
    expectClean(
      validateRide(
        simulateRide(loop, { startAt, smartRecordingM: 120, intervalS: 1 }),
        specFor(loop)
      )
    )
    expectClean(validateRide(simulateRide(loop, { startAt, noiseM: 15 }), specFor(loop)))
    // Wild scatter (heavy tree cover) must not read as a car.
    expect(
      blockers(validateRide(simulateRide(loop, { startAt, noiseM: 80 }), specFor(loop)))
    ).not.toContain('vehicle_speed')
    expectClean(validateRide(simulateRide(loop, { startAt, intervalS: 60 }), specFor(loop)))
    expectClean(
      validateRide(
        simulateRide(loop, { startAt, smartRecordingM: 900, intervalS: 1 }),
        specFor(loop)
      )
    )
    expectClean(
      validateRide(simulateRide(loop, { startAt, intervalS: 20, noiseM: 8 }), specFor(loop))
    )
  })

  it('duplicate points and a few wild GPS jumps', () => {
    const track = simulateRide(loop, { startAt })
    const pts = track.points
    const messy: typeof pts = []
    for (let i = 0; i < pts.length; i++) {
      messy.push(pts[i])
      if (i % 50 === 0) messy.push({ ...pts[i] })
      if (i % 2000 === 1000)
        messy.push({ lat: pts[i].lat + 0.3, lng: pts[i].lng - 0.2, t: (pts[i].t as number) + 1000 })
    }
    expectClean(validateRide({ ...track, points: messy }, specFor(loop)))
  })

  it('a reversed ride and an alternate-start ride, each against its own version of the route', () => {
    const reversed = routeForRide(loop, { direction: 'reversed', startOffsetKm: null })
    expectClean(validateRide(simulateRide(reversed, { startAt }), specFor(reversed)))
    // ...and the same recording does not pass as the posted direction.
    expect(validateRide(simulateRide(reversed, { startAt }), specFor(loop)).verdict).toBe('review')
    for (const direction of ['as_posted', 'reversed'] as const) {
      const alt = routeForRide(loop, { direction, startOffsetKm: 77.3 })
      expectClean(validateRide(simulateRide(alt, { startAt }), specFor(alt)))
    }
  })

  it('a figure-eight, a lollipop and an out-and-back whose turnaround is listed twice', () => {
    const eight = makeFigureEightRoute(44.1, -79.6, 120, 83, 4)
    expectClean(
      validateRide(
        simulateRide(eight, { startAt, stops: [{ km: 120, minutes: 20 }] }),
        specFor(eight, 6)
      )
    )
    const lolly = makeLollipopRoute(44.1, -79.6, 60, 83, 4)
    expectClean(validateRide(simulateRide(lolly, { startAt }), specFor(lolly, 6)))
    const oab = makeOutAndBackRoute(45.3, -75.9, 204, 5)
    const T = routeLengthKm(oab)
    const turn = pointAtKm(oab, T / 2)
    const controls: ValidatorControl[] = [
      { name: 'Start', km: 0, ...pointAtKm(oab, 0), radiusM: 500 },
      { name: 'Turnaround in', km: T / 2, ...turn, radiusM: 500 },
      { name: 'Turnaround out', km: T / 2 + 0.1, ...turn, radiusM: 500 },
      { name: 'Finish', km: T, ...pointAtKm(oab, T), radiusM: 500 },
    ]
    const r = validateRide(
      simulateRide(oab, { startAt, stops: [{ km: T / 2, minutes: 15 }] }),
      specFor(oab, controls)
    )
    expectClean(r)
    expect(r.passages[2].arrivedAt as number).toBeGreaterThanOrEqual(
      r.passages[1].arrivedAt as number
    )
  })

  it('control coordinates far from the route are judged on the route, with a note', () => {
    const controls = controlsAlong(loop, 5)
    Object.assign(
      controls[2],
      movedBy({ lat: controls[2].lat as number, lng: controls[2].lng as number }, 2500, 0)
    )
    const r = validateRide(simulateRide(loop, { startAt }), specFor(loop, controls))
    expectClean(r)
    expect(r.passages[2].basis).toBe('on_route')
    expect(r.exceptions.map((e) => e.code)).toContain('control_location_off_route')
  })

  it('a control list with no start or finish, and an empty one', () => {
    const mid = controlsAlong(loop, 5).slice(1, 4)
    const r = validateRide(simulateRide(loop, { startAt }), specFor(loop, mid))
    expectClean(r)
    expect(r.passages).toHaveLength(5)
    const none = validateRide(simulateRide(loop, { startAt }), specFor(loop, []))
    expectClean(none)
    expect(none.passages).toHaveLength(2)
  })

  it('daylight-saving days and a finish after midnight', () => {
    // Spring forward 8 March 2026, fall back 1 November 2026 (Toronto).
    for (const [month, day] of [
      [2, 8],
      [10, 1],
    ] as const) {
      const s = createTorontoDate(2026, month, day, 1, 0).getTime()
      const r = validateRide(
        simulateRide(loop, { startAt: s, speedKmh: 20 }),
        specFor(loop, 5, { startAt: s })
      )
      expectClean(r)
      expect(r.elapsedMin).toBeGreaterThan(600)
      expect(r.elapsedMin).toBeLessThan(625)
    }
    const route300 = makeLoopRoute(44.1, -79.6, 304, 9)
    const night = createTorontoDate(2026, 5, 13, 22, 0).getTime()
    const r = validateRide(
      simulateRide(route300, { startAt: night, speedKmh: 19, stops: [{ km: 150, minutes: 60 }] }),
      specFor(route300, 6, { startAt: night, nominalKm: 300 })
    )
    expectClean(r)
    expect(r.limitMin).toBe(1200)
  })

  it('riding the last kilometres of a loop to the start, milling about, and riding its first kilometres home', () => {
    const start = pointAtKm(loop, 0)
    const milling = [
      movedBy(start, 60, 20),
      movedBy(start, -40, 50),
      movedBy(start, 30, -60),
      start,
    ]
    const track = simulateRide(loop, {
      startAt,
      prologue: { points: [...routeSlice(loop, 195, 203), ...milling], speedKmh: 12 },
      preRollMin: 3,
      lingerMin: 8,
      epilogue: { points: routeSlice(loop, 0, 12), speedKmh: 18 },
    })
    for (const n of [2, 5]) {
      const r = validateRide(track, specFor(loop, n))
      expectClean(r)
      expect(r.elapsedMin).toBeGreaterThan(545)
      expect(r.elapsedMin).toBeLessThan(560)
    }
  })

  it('waiting 120 m from the start coordinates after rolling past them twenty minutes earlier', () => {
    const controls = controlsAlong(loop, 5)
    Object.assign(controls[0], pointAtKm(loop, 202.88))
    const track = simulateRide(loop, {
      startAt,
      prologue: { points: routeSlice(loop, 201, 203), speedKmh: 18 },
      preRollMin: 20,
    })
    const r = validateRide(track, specFor(loop, controls))
    expectClean(r)
    expect(r.passages[0].departedAt as number).toBeGreaterThanOrEqual(startAt - 30_000)
    expect(r.passages[0].departedAt as number).toBeLessThanOrEqual(startAt + 30_000)
  })

  it('waiting 200 m from sloppy start coordinates with a wandering GPS, leaving on the dot', () => {
    const controls = controlsAlong(loop, 5)
    Object.assign(controls[0], movedBy(pointAtKm(loop, 0), 140, 140))
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const track = simulateRide(loop, { startAt, preRollMin: 25, noiseM: 12, seed })
      const r = validateRide(track, specFor(loop, controls))
      expectClean(r)
      expect(Math.abs((r.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(45_000)
    }
  })

  it('a device restart at a stop (the clock jumps on, the place does not)', () => {
    const track = simulateRide(loop, {
      startAt,
      stops: [{ km: 90, minutes: 40 }],
      dropStoppedPoints: true,
    })
    const r = validateRide(track, specFor(loop))
    expectClean(r)
    expect(r.stats.longestSilenceMin).toBeGreaterThan(39)
  })

  it('a stored line that measures a little shorter than the official distance', () => {
    const line = makeLoopRoute(44.1, -79.6, 197, 3)
    // Controls in official kilometres (203 km event), at the same places along the line.
    const controls = controlsAlong(line, 5).map((c) => ({
      ...c,
      km: Math.round(c.km * (203 / 197) * 10) / 10,
    }))
    const r = validateRide(
      simulateRide(line, { startAt }),
      specFor(line, controls, { routeKm: 203 })
    )
    expectClean(r)
    expect(r.passages[4].km).toBe(203)
  })

  it('uses the right overall limit for each distance', () => {
    const track = simulateRide(loop, { startAt })
    const limits = { 200: 810, 300: 1200, 400: 1620, 600: 2400, 1000: 4500, 1200: 5400 } as const
    for (const [nominal, limit] of Object.entries(limits)) {
      const r = validateRide(track, specFor(loop, 5, { nominalKm: Number(nominal) as 200 }))
      expect(r.limitMin).toBe(limit)
      expect(r.passages[4].closeAt).toBe(startAt + limit * MIN)
    }
  })

  it('a 600 km ride recorded every second validates in well under two seconds', () => {
    const route = makeLoopRoute(44.1, -79.6, 607, 11)
    const s = createTorontoDate(2026, 5, 13, 5, 0).getTime()
    const track = simulateRide(route, {
      startAt: s,
      speedKmh: 21,
      intervalS: 1,
      stops: [
        { km: 300, minutes: 240 },
        { km: 450, minutes: 90 },
      ],
    })
    expect(track.points.length).toBeGreaterThan(100_000)
    const spec = specFor(route, 9, { startAt: s, nominalKm: 600 })
    validateRide(track, spec)
    const t0 = performance.now()
    const r = validateRide(track, spec)
    const ms = performance.now() - t0
    expectClean(r)
    expect(ms).toBeLessThan(2000)
  })
})

/** The loop's own roads ridden as the given stretches, joined by straight lines. */
const stretches = (...legs: [number, number][]) =>
  buildRouteLine(legs.flatMap(([a, b]) => routeSlice(loop, a, b)))

describe('the route is ridden in order', () => {
  it('skipping a stretch, riding on, and coming back for it later is not riding the route', () => {
    // 0-60, straight across to 90, on to 150, back for 60-90, straight across to 150, home.
    const r = validateRide(
      simulateRide(stretches([0, 60], [90, 150], [60, 90], [150, 203]), { startAt, speedKmh: 30 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['route_out_of_order'])
    const e = r.exceptions[0]
    expect(e.message).toMatch(/not ridden in order/)
    expect(e.message).toMatch(/km 90\.\d to km 1(49|50)\.\d/)
    // Only the road ridden in order counts as covered.
    expect(r.stats.coveredKm).toBeLessThan(95)
  })

  it('skipping a stretch, riding to within a kilometre of the finish and going back for it', () => {
    const r = validateRide(
      simulateRide(stretches([0, 60], [90, 202], [60, 90], [202, 203]), { startAt, speedKmh: 30 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['route_out_of_order'])
  })

  it('skipping a stretch, finishing, and riding it afterwards', () => {
    const r = validateRide(
      simulateRide(stretches([0, 60], [90, 203], [60, 90], [202, 203]), { startAt, speedKmh: 30 }),
      specFor(loop)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('route_gap_shortcut')
  })

  it('the second half ridden before the first', () => {
    const controls = controlsAlong(loop, 2)
    const r = validateRide(
      simulateRide(stretches([0, 2], [100, 201], [2, 100], [201, 203]), { startAt, speedKmh: 28 }),
      specFor(loop, controls)
    )
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('route_out_of_order')
  })

  it('going 20 km back along the route and riding it again in order is fine', () => {
    expectClean(
      validateRide(
        simulateRide(loop, { startAt, speedKmh: 26, doubleBacks: [{ km: 100, backKm: 20 }] }),
        specFor(loop)
      )
    )
    // Jumping ahead, then going back to where the route was left and riding everything from there.
    expectClean(
      validateRide(
        simulateRide(stretches([0, 60], [90, 100], [60, 203]), { startAt, speedKmh: 27 }),
        specFor(loop)
      )
    )
    // A wrong turn rejoined 600 m on, noticed, and made good from 300 m after the turn.
    const r = validateRide(
      simulateRide(stretches([0, 50], [50.6, 51.5], [51.5, 50.3], [50.3, 203]), { startAt }),
      specFor(loop)
    )
    expectClean(r)
  })
})

describe('the start cannot be banked', () => {
  it('leaving the start line early and waiting 400 m down the road gains 400 m at most, and is let through', () => {
    const track = simulateRide(loop, {
      startAt,
      leaveAfterMin: -20,
      stops: [{ km: 0.3, minutes: 19.5 }],
    })
    const r = validateRide(track, specFor(loop))
    expectClean(r)
    expect(r.passages[0].departedAt as number).toBeGreaterThanOrEqual(startAt - 60_000)
  })

  it('with a 2 km start radius, waiting 1.9 km down the road is an early start', () => {
    for (const km of [0.8, 1.9]) {
      const controls = controlsAlong(loop, 5)
      controls[0].radiusM = 2000
      const track = simulateRide(loop, {
        startAt,
        leaveAfterMin: -25,
        stops: [{ km, minutes: 24 - km * 3 }],
      })
      const r = validateRide(track, specFor(loop, controls))
      expect(r.verdict).toBe('review')
      expect(blockers(r)).toEqual(['early_start'])
      expect(r.passages[0].departedAt as number).toBeLessThan(startAt - 20 * MIN)
    }
  })

  it('with a 2 km start radius and coordinates 1.2 km from the road, waiting where the road comes closest is on time', () => {
    const controls = controlsAlong(loop, 5)
    controls[0].radiusM = 2000
    const s = pointAtKm(loop, 0)
    const ahead = pointAtKm(loop, 0.1)
    // Square to the road at the start.
    const dx = ahead.lng - s.lng
    const dy = ahead.lat - s.lat
    const len = Math.hypot(dx, dy)
    Object.assign(controls[0], movedBy(s, (-dy / len) * 1200, (dx / len) * 1200))
    const r = validateRide(simulateRide(loop, { startAt, preRollMin: 15 }), specFor(loop, controls))
    expectClean(r)
    expect(Math.abs((r.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(60_000)
  })
})

describe('what the engine is told about the ride', () => {
  const clean = simulateRide(loop, { startAt })

  it('never validates against a simplified route line, clean ride or not', () => {
    const r = validateRide(clean, specFor(loop, 5, { routePrecisionM: 400 }))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['coarse_route_line'])
    expect(r.exceptions[0].message).toMatch(/full route line/)
    // The rest of the report is still there for the organizer.
    expect(r.passages.map((p) => p.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok'])
    const cut = validateRide(
      simulateRide(loop, { startAt, cuts: [{ fromKm: 60, toKm: 90 }] }),
      specFor(loop, 5, { routePrecisionM: 400 })
    )
    expect(blockers(cut)).toContain('coarse_route_line')
    expect(blockers(cut)).toContain('route_gap_shortcut')
  })

  it('never validates a ride whose controls nobody knows', () => {
    const r = validateRide(clean, specFor(loop, [], { controlsKnown: false }))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['controls_unknown'])
    expect(r.exceptions[0].message).toMatch(/controls/)
    // Left out, the list is taken as given (the demo page and older callers).
    expectClean(validateRide(clean, specFor(loop, [])))
    expectClean(validateRide(clean, specFor(loop, 5, { controlsKnown: true })))
  })

  it('holds the ride to a time limit given in place of the ACP one', () => {
    // 203 km at 22 km/h is 9:14.
    const r = validateRide(clean, specFor(loop, 5, { limitMinOverride: 9 * 60 }))
    expect(r.limitMin).toBe(540)
    expect(r.passages[4].closeAt).toBe(startAt + 540 * MIN)
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['over_time_limit'])
    expect(r.exceptions[0].message).toMatch(/The limit is 9:00/)
    const ok = validateRide(clean, specFor(loop, 5, { limitMinOverride: 9 * 60 + 30 }))
    expectClean(ok)
    expect(ok.limitMin).toBe(570)
    // No intermediate control closes after the ride's own limit.
    for (const p of ok.passages) expect(p.closeAt).toBeLessThanOrEqual(startAt + 570 * MIN)
    // A longer limit than ACP's lets a slow ride through at the finish.
    const slow = simulateRide(loop, { startAt, speedKmh: 14.5 })
    expect(blockers(validateRide(slow, specFor(loop, 2)))).toEqual(['over_time_limit'])
    expectClean(validateRide(slow, specFor(loop, 2, { limitMinOverride: 15 * 60 })))
    // Nonsense is ignored rather than obeyed.
    for (const bad of [0, -5, NaN, Infinity]) {
      expect(validateRide(clean, specFor(loop, 5, { limitMinOverride: bad })).limitMin).toBe(810)
    }
  })

  it("says which of the caller's controls each passage is", () => {
    const listed = controlsAlong(loop, 5).map((c, i) => ({ ...c, id: `row-${i}` }))
    // Out of order, and with no start: the engine sorts them and adds one.
    const given = [listed[3], listed[1], listed[4], listed[2]]
    const r = validateRide(clean, specFor(loop, given))
    expectClean(r)
    expect(r.passages.map((p) => p.sourceIndex)).toEqual([null, 1, 3, 0, 2])
    expect(r.passages.map((p) => p.id)).toEqual([undefined, 'row-1', 'row-2', 'row-3', 'row-4'])
    for (const p of r.passages) {
      if (p.sourceIndex != null) expect(given[p.sourceIndex].name).toBe(p.name)
    }
    // Also on a report that stops before judging anything.
    const unreadable = validateRide({ ...clean, points: [] }, specFor(loop, given))
    expect(unreadable.passages.map((p) => p.sourceIndex)).toEqual([null, 1, 3, 0, 2])
  })

  it('refuses to judge against an alternate start on a route that does not end where it begins', () => {
    const route = makeStaircaseRoute(44.1, -79.6, 203, 600)
    const alt = routeForRide(route, { direction: 'as_posted', startOffsetKm: 77.3 })
    const r = validateRide(simulateRide(alt, { startAt }), specFor(alt))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toEqual(['route_line_broken'])
    expect(r.exceptions[0].message).toMatch(/does not end where it begins/)
    expect(r.elapsedMin).toBeNull()
    // The same on the reversed version; and a loop from another start is fine (tested above).
    const rev = routeForRide(route, { direction: 'reversed', startOffsetKm: 77.3 })
    expect(blockers(validateRide(simulateRide(rev, { startAt }), specFor(rev)))).toEqual([
      'route_line_broken',
    ])
    // The route from its own start has no break.
    expectClean(validateRide(simulateRide(route, { startAt }), specFor(route)))
  })

  it('a FIT file cut off 10 km before the finish cannot validate; cut off after the finish it can', () => {
    const track = simulateRide(loop, { startAt, intervalS: 10, lingerMin: 10 })
    const builder = new FitBuilder()
      .define(0, 0, FILE_ID_FIELDS)
      .message(0, [4, 1, 3122])
      .define(1, 20, RECORD_FIELDS)
    for (const p of track.points) {
      builder.message(1, [
        fitTimestamp((p.t as number) / 1000),
        semicircles(p.lat),
        semicircles(p.lng),
        fitAltitude(100),
      ])
    }
    const whole = builder.build()
    const perPoint = (whole.length - 14 - 2) / track.points.length
    const cutAfterPoint = (n: number) =>
      whole.slice(0, Math.round(whole.length - 2 - (track.points.length - n) * perPoint) - 5)

    // The last point 10 km short of the finish.
    const short = track.points.findIndex(
      (p) => (p.t as number) >= startAt + ((203 - 10) / 22) * 3_600_000
    )
    const cutShort = parseFit(cutAfterPoint(short))
    expect(cutShort.warnings.join(' ')).toMatch(/cut off before its end/)
    expect(cutShort.points.length).toBeGreaterThan(short - 3)
    expect(cutShort.points.length).toBeLessThanOrEqual(short)
    const r = validateRide(cutShort, specFor(loop))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('finish_not_reached')

    // Cut off while standing at the finish: the ride is all there, and the cut is a note.
    const cutLate = parseFit(cutAfterPoint(track.points.length - 20))
    expect(cutLate.warnings.join(' ')).toMatch(/cut off before its end/)
    const ok = validateRide(cutLate, specFor(loop))
    expectClean(ok)
    expect(ok.exceptions.map((e) => `${e.severity} ${e.code}`)).toContain('note file_warning')
  })
})

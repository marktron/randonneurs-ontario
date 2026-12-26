/**
 * Second red-team pass on the finish validator. Every test in this file FAILED
 * against the engine when it was written (validator 2026.12.2) and states what
 * the engine should say instead:
 *   P0  a ride an organizer would refuse comes out `validated`
 *   P1  a ride that is fine is refused
 *   MSG the reason given for an exception says something the recording does not show
 * The rides are placed point by point with `Rec` below, not by the simulator.
 *
 * Tried and withstood (each run against the engine, no test kept):
 *  - abandoning at km 150 of a loop and riding straight home to the start/finish: the
 *    finish is matched but the skipped road is reported, correctly, as a short cut
 *  - cutting the corners of a 500 m staircase diagonally: 62 km of short gaps, blocked
 *  - yesterday's complete ride plus today's abandon in one file (wrong_day); the second
 *    half ridden yesterday and the first half today (controls out of order)
 *  - a file written out of time order in backward steps of under a minute, clean and with
 *    a 10 km cut: sorting restores the true order, the cut is still found
 *  - points over a cut left untimed so they are dropped; a 20 km lift whose points all
 *    carry one timestamp; a few points stamped 1970
 *  - lifts of 9 min at 90 km/h and 29 min at 49.5 km/h, shaped to sit under one of the
 *    two speed windows: the other window catches them (but see the all-day car and the
 *    window-0 cases below)
 *  - zero and negative maxGapKm, maxTotalGapKm, corridorM, maxHopM, sparseHopM,
 *    tolerances, graces, startCloseMin, maxStartOffsetMin, vehicleSpeedKmh,
 *    vehicleLongWindowMin on a ride with a 3 km cut: every one still blocks
 *  - finish coordinates 250 m before the end of the line, rider stops at them in time
 *    and rolls on after the limit: credited at the coordinates, correctly
 *  - spring-forward night in a Toronto-zoned process (only the autumn night is wrong)
 *  - GPX: an abandoned track plus a second <trk> holding a planned course with times,
 *    unzoned local times, +14:00 offsets, lat/lon swapped, <rte> points with times
 * Not a test, but worth knowing: a rider whose pace wobbles by up to 5% over a few
 * kilometres, with no slower drift and no stops, is called synthetic (the 2 km averages
 * hide the wobble). Whether a real rider is ever that even needs real files to say.
 */
import { describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import { haversineMeters } from '@/lib/geo'
import { buildRouteLine, pointAtKm, routeLengthKm } from '@/lib/finish-validator/route'
import { controlsAlong, movedBy } from '@/lib/finish-validator/simulate'
import { validateRide } from '@/lib/finish-validator/validate'
import type {
  ParsedTrack,
  RideSpec,
  RoutePoint,
  TrackPoint,
  ValidatorControl,
} from '@/lib/finish-validator/types'

const MIN = 60_000
const H = 60 * MIN
const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()

/** 100 km east, then 103 km north: no road is used twice, so every position is unambiguous. */
const ell: RoutePoint[] = (() => {
  const o = { lat: 44.0, lng: -80.9 }
  const pts: { lat: number; lng: number }[] = []
  for (let i = 0; i <= 200; i++) pts.push(movedBy(o, i * 500, 0))
  const corner = pts[pts.length - 1]
  for (let i = 1; i <= 206; i++) pts.push(movedBy(corner, 0, i * 500))
  return buildRouteLine(pts)
})()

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
const track = (points: TrackPoint[]): ParsedTrack => ({
  format: 'gpx',
  kind: 'track',
  points,
  name: null,
  creator: null,
  warnings: [],
})
const blockers = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => e.code)

/** Hand-driven recorder: every point is placed explicitly by the calls below. */
class Rec {
  points: TrackPoint[] = []
  t: number
  km = 0
  lat: number
  lng: number
  constructor(
    readonly route: RoutePoint[],
    t0: number,
    readonly stepS = 5,
    fromKm = 0
  ) {
    this.t = t0
    this.km = fromKm
    const p = pointAtKm(route, fromKm)
    this.lat = p.lat
    this.lng = p.lng
    this.mark()
  }
  mark() {
    this.points.push({ lat: this.lat, lng: this.lng, t: Math.round(this.t) })
    return this
  }
  /** Stand still, recording. */
  stand(min: number) {
    const until = this.t + min * MIN
    while (this.t + this.stepS * 1000 <= until) {
      this.t += this.stepS * 1000
      this.mark()
    }
    this.t = until
    return this
  }
  /** Time passes with nothing recorded. */
  silent(min: number) {
    this.t += min * MIN
    return this
  }
  /** Ride along the route to `toKm` (either direction). Pace wanders ±`vary` so it is not a planner's even speed. */
  rideTo(toKm: number, kmh: number, opts: { vary?: number; record?: boolean } = {}) {
    const vary = opts.vary ?? 0.08
    const dir = toKm >= this.km ? 1 : -1
    while (Math.abs(toKm - this.km) > 1e-9) {
      const v = kmh * (1 + vary * Math.sin(this.km * 1.9) * Math.cos(this.km * 0.37))
      const step = Math.min(Math.abs(toKm - this.km), (v * this.stepS) / 3600)
      this.km += dir * step
      this.t += (step / v) * H
      const p = pointAtKm(this.route, this.km)
      this.lat = p.lat
      this.lng = p.lng
      if (opts.record !== false) this.mark()
    }
    return this
  }
  /** Ride in a straight line to a place off (or on) the route. */
  goTo(to: { lat: number; lng: number }, kmh: number, opts: { record?: boolean } = {}) {
    const distKm = haversineMeters(this.lat, this.lng, to.lat, to.lng) / 1000
    const n = Math.max(1, Math.ceil(distKm / ((kmh * this.stepS) / 3600)))
    const from = { lat: this.lat, lng: this.lng }
    for (let i = 1; i <= n; i++) {
      this.lat = from.lat + ((to.lat - from.lat) * i) / n
      this.lng = from.lng + ((to.lng - from.lng) * i) / n
      this.t += (distKm / n / kmh) * H
      if (opts.record !== false) this.mark()
    }
    return this
  }
  /** Continue from a given route distance (after goTo brought the rider back to the line). */
  at(km: number) {
    this.km = km
    return this
  }
}

const T = routeLengthKm(ell)
const LIMIT_200 = 13.5 * H
/** Windows as the engine computes them, without judging a ride. */
const windowsOf = (spec: RideSpec) => validateRide(track([]), spec).passages

/** Rides the L route so as to be at `km` at `at`, having passed every earlier control in time. */
const rideToBeAt = (route: RoutePoint[], km: number, at: number) => {
  const rec = new Rec(route, startAt - 2 * MIN).stand(2).rideTo(150, 16)
  return rec.rideTo(km, (km - 150) / ((at - rec.t) / H), { vary: 0 })
}

describe('P0: arrivals credited before the rider is at the control', () => {
  it('P0: a five-minute stop 450 m short of the finish, inside its radius, is not the finish', () => {
    // The rider stops 450 m from the finish a minute before the limit (a puncture, a
    // closed level crossing), and reaches the finish itself five minutes after it.
    const rec = rideToBeAt(ell, T - 0.45, startAt + LIMIT_200 - MIN)
    rec.stand(5).rideTo(T, 15)
    const trueArrival = rec.t
    rec.stand(2)
    expect(trueArrival).toBeGreaterThan(startAt + LIMIT_200 + 5 * MIN)
    const r = validateRide(track(rec.points), specFor(ell))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('over_time_limit')
    expect(r.finishAt as number).toBeGreaterThanOrEqual(trueArrival - 30_000)
  })

  it('P0: walking the last 450 m with the device auto-paused does not stop the clock at the radius', () => {
    // One point 450 m out a minute before the limit, then nothing until the finish
    // 5.4 minutes later (walking pace is below the auto-pause threshold).
    const rec = rideToBeAt(ell, T - 0.45, startAt + LIMIT_200 - MIN)
    rec.rideTo(T, 5, { record: false }).mark()
    const trueArrival = rec.t
    rec.stand(2)
    const r = validateRide(track(rec.points), specFor(ell))
    expect(r.verdict).toBe('review')
    expect(r.finishAt as number).toBeGreaterThanOrEqual(trueArrival - 30_000)
  })

  it('P0: a stop 450 m short of an intermediate control before it closes, arriving after', () => {
    const controls = controlsAlong(ell, 5)
    const spec = specFor(ell, controls)
    const closeAt = windowsOf(spec)[1].closeAt
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2)
    const km = controls[1].km - 0.45
    rec.rideTo(km, km / ((closeAt - MIN - rec.t) / H))
    rec.stand(6).rideTo(controls[1].km, 15)
    expect(rec.t).toBeGreaterThan(closeAt + 5 * MIN)
    rec.rideTo(T, 22).stand(2)
    const r = validateRide(track(rec.points), spec)
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('control_late')
  })

  it('P0: a route that passes the finish 1.2 km before its end is timed at the end, not the first pass', () => {
    // The line passes the finish, laps a 300 m block and ends at the finish. The rider
    // goes by a minute inside the limit and completes the lap three minutes outside it.
    const end = ell[ell.length - 1]
    const block = [
      ...[1, 2, 3].map((i) => movedBy(end, i * 100, 0)),
      ...[1, 2, 3].map((i) => movedBy(end, 300, i * 100)),
      ...[2, 1, 0].map((i) => movedBy(end, i * 100, 300)),
      ...[2, 1, 0].map((i) => movedBy(end, 0, i * 100)),
    ]
    const route = buildRouteLine([...ell.map((p) => ({ lat: p.lat, lng: p.lng })), ...block])
    const Tb = routeLengthKm(route)
    const rec = rideToBeAt(route, Tb - 1.2, startAt + LIMIT_200 - MIN).rideTo(Tb, 18)
    expect(rec.t).toBeGreaterThan(startAt + LIMIT_200 + 2 * MIN)
    rec.stand(2)
    const r = validateRide(track(rec.points), specFor(route))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('over_time_limit')
  })
})

describe('P0: rides that are not bicycle rides of this route', () => {
  it('P0: the whole route in a car at 44 km/h, waiting at each control for it to open', () => {
    // Under the 50 km/h test all day, and the 40 km/h test compares the lift with the
    // rider's own moving pace, which here is the car's.
    const controls = controlsAlong(ell, 5)
    const spec = specFor(ell, controls)
    const w = windowsOf(spec)
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2)
    for (let i = 1; i < 5; i++) {
      rec.rideTo(controls[i].km, 44, { vary: 0.07 })
      // Leave each control as it opens; leave the last one so as to reach the finish as it opens.
      const leaveAt =
        i === 3 ? w[4].openAt - ((controls[4].km - controls[3].km) / 44) * H + 2 * MIN : w[i].openAt
      if (i < 4 && rec.t < leaveAt) rec.stand((leaveAt - rec.t) / MIN)
    }
    rec.stand(2)
    const r = validateRide(track(rec.points), spec)
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('vehicle_speed')
  })

  it('P0: a real ride to km 100 with the second half taken from a planner at one unvarying speed', () => {
    // The even-pace test wants 85% of the whole ride even, so half a ride of invented times passes.
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2).rideTo(100, 22)
    rec.rideTo(T, 22, { vary: 0 }).stand(2)
    const r = validateRide(track(rec.points), specFor(ell))
    expect(r.verdict).toBe('review')
    expect(blockers(r)).toContain('synthetic_track')
  })

  it('P0: a recording 30% shorter than the route (straight down the middle of a zigzag inside the corridor)', () => {
    // The line zigzags 140 m either side of a straight road. Every point is in the
    // corridor and every step "advances" 1.41 times its length, inside the 1.5x allowance:
    // 142 km ridden is accepted as 201 km of route. Nothing compares the two totals.
    const o = { lat: 44.0, lng: -80.9 }
    const pts: { lat: number; lng: number }[] = []
    for (let i = 0; i * 280 < 142_000; i++) pts.push(movedBy(o, i * 280, i % 2 === 0 ? -140 : 140))
    const route = buildRouteLine(pts)
    const rec = new Rec(route, startAt - 2 * MIN).stand(2)
    for (let x = 0; x < (pts.length - 1) * 280 - 200;) {
      x += ((20 * (1 + 0.1 * Math.sin(x / 700))) / 3.6) * 5
      rec.t += 5000
      Object.assign(rec, movedBy(o, x, 0))
      rec.mark()
    }
    rec.goTo(pts[pts.length - 1], 15).stand(2)
    const r = validateRide(track(rec.points), specFor(route))
    expect(r.stats.trackKm).toBeLessThan(0.75 * routeLengthKm(route))
    expect(r.verdict).toBe('review')
  })

  it('P0: a control at the end of a lane the rider never rode up', () => {
    // The route leaves the road for an info control 240 m up a dead-end lane and comes
    // back. The rider stays on the road: the lane is an allowed "short gap", and the
    // control is credited as "at_control" from the junction because that is inside its radius.
    const o = { lat: 44.0, lng: -80.9 }
    const pts: { lat: number; lng: number }[] = []
    for (let i = 0; i <= 200; i++) pts.push(movedBy(o, i * 500, 0))
    const junction = pts[pts.length - 1]
    for (const northM of [150, 300, 450, 300, 150, 0]) pts.push(movedBy(junction, 0, northM))
    for (let i = 1; i <= 204; i++) pts.push(movedBy(junction, i * 500, 0))
    const route = buildRouteLine(pts)
    const Ts = routeLengthKm(route)
    const at = (km: number, name: string) => ({ name, km, ...pointAtKm(route, km), radiusM: 500 })
    const controls = [at(0, 'Start'), at(100.45, 'Info control up the lane'), at(Ts, 'Finish')]
    const rec = new Rec(route, startAt - 2 * MIN).stand(2).rideTo(100, 22)
    rec.at(100.9).rideTo(Ts, 22).stand(2)
    const r = validateRide(track(rec.points), specFor(route, controls))
    // The stretch of route the recording skips contains the control.
    expect(r.verdict).toBe('review')
  })
})

describe('P0: the event data or the settings let a bad ride through', () => {
  it('P0: on the night the clocks go back, a control closes when it closes, whatever zone the process runs in', () => {
    // computeControlTimes adds minutes with Date#setMinutes, which is wall-clock
    // arithmetic in the process time zone. Run in America/Toronto (a browser, a laptop),
    // every window that ends after 02:00 on 1 November is an hour too late.
    const s = createTorontoDate(2026, 9, 31, 20, 0).getTime()
    const controls = controlsAlong(ell, 5)
    const spec = specFor(ell, controls, { startAt: s })
    const rec = new Rec(ell, s - 2 * MIN).stand(2).rideTo(controls[1].km, 20)
    // Control 3 closes 404 min after the start; arrive 30 min after that.
    const hoursLeft = (s + 434 * MIN - rec.t) / H
    rec.rideTo(controls[2].km, (controls[2].km - controls[1].km) / hoursLeft)
    rec.stand(1).rideTo(T, 24).stand(2)
    const old = process.env.TZ
    process.env.TZ = 'America/Toronto'
    let r: ReturnType<typeof validateRide>
    try {
      r = validateRide(track(rec.points), spec)
    } finally {
      if (old === undefined) delete process.env.TZ
      else process.env.TZ = old
    }
    expect((r.passages[2].closeAt - s) / MIN).toBe(404)
    expect(blockers(r)).toContain('control_late')
    expect(r.verdict).toBe('review')
  })

  it('P0: a route line 50 km shorter than the event is not a complete ride of the event', () => {
    // Event of 203.5 km, stored line cut off at km 150. The finish is moved to the end
    // of the line and the summary says "Validated: 149.7 km".
    const short = ell.filter((p) => p.km <= 150)
    const rec = new Rec(short, startAt - 2 * MIN).stand(2).rideTo(routeLengthKm(short), 22).stand(2)
    const spec: RideSpec = { ...specFor(short, controlsAlong(ell, 5)), routeKm: T }
    const r = validateRide(track(rec.points), spec)
    expect(r.verdict).not.toBe('validated')
  })

  it('P0: 203 km ridden in 19 hours is not a 300', () => {
    // nominalKm 300 with a 203 km line: the 20-hour limit is applied to a 200 km ride.
    const rec = new Rec(ell, startAt - 2 * MIN, 10).stand(2).rideTo(153, 16)
    rec
      .stand(6.5 * 60)
      .rideTo(T, 16)
      .stand(2)
    const r = validateRide(track(rec.points), specFor(ell, 5, { nominalKm: 300 }))
    expect(r.elapsedMin as number).toBeLessThan(20 * 60)
    expect(r.verdict).not.toBe('validated')
  })

  it('P0: a control whose distance is not a number is not "ok"', () => {
    // km NaN: every comparison with it is false, so the control is credited at the first
    // forward step with no passage time and no window, and the ride validates.
    const controls = controlsAlong(ell, 5)
    controls[2] = { name: 'Secret', km: NaN, lat: null, lng: null, radiusM: 500 }
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2).rideTo(T, 22).stand(2)
    const r = validateRide(track(rec.points), specFor(ell, controls))
    expect(r.verdict).not.toBe('validated')
    for (const p of r.passages) if (p.status === 'ok') expect(p.arrivedAt).not.toBeNull()
  })

  it('P0: an option passed as undefined falls back to its default instead of switching the check off', () => {
    // { ...DEFAULT_OPTIONS, ...options } lets undefined overwrite the default; the grace
    // becomes NaN and no arrival is ever "late". Here control 2 is reached 46 min after it closed.
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2).rideTo(40, 22).stand(120)
    rec.rideTo(T, 22).stand(2)
    const r = validateRide(track(rec.points), specFor(ell), { controlCloseGraceMin: undefined })
    expect(blockers(r)).toContain('control_late')
    expect(r.verdict).toBe('review')
  })

  it('P0: vehicleWindowMin 0 does not switch the vehicle test off', () => {
    // Five minutes at 100 km/h. With the default window it is caught; with 0 the
    // window speed is 0/0 and nothing is reported.
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2).rideTo(60, 22).rideTo(68.3, 100)
    rec.rideTo(T, 22).stand(2)
    expect(blockers(validateRide(track(rec.points), specFor(ell)))).toContain('vehicle_speed')
    const r = validateRide(track(rec.points), specFor(ell), { vehicleWindowMin: 0 })
    expect(r.verdict).toBe('review')
  })
})

describe('P1: rides that are fine and are refused', () => {
  it('P1: rolling 80 m from the start coordinates to the road two and a half minutes early, then waiting for the start', () => {
    // The rider stands at the coordinates, moves 80 m to where the group lines up, waits
    // there and leaves at 07:00:00. The engine takes leaving the coordinates as leaving
    // the start and reports "left the start at 06:57, 2 min before the official start".
    const rec = new Rec(ell, startAt - 10 * MIN).stand(7.5).rideTo(0.08, 12, { vary: 0 })
    rec
      .stand((startAt - rec.t) / MIN)
      .rideTo(T, 22)
      .stand(2)
    const r = validateRide(track(rec.points), specFor(ell))
    expect(blockers(r)).toEqual([])
    expect(r.verdict).toBe('validated')
    expect(Math.abs((r.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(30_000)
  })

  it('P1: standing 35 m from the finish coordinates 90 seconds inside the limit, then moving closer', () => {
    // The rider stops 35 m from the coordinates at 13:28:30 and is there for two and a
    // half minutes before walking the bike to the door. The arrival is put at the door,
    // 13:31, and the ride is refused as "2 min over".
    const rec = rideToBeAt(ell, T - 0.035, startAt + LIMIT_200 - 90_000)
    const trueArrival = rec.t
    rec
      .stand(2.5)
      .rideTo(T - 0.006, 4, { vary: 0 })
      .stand(5)
    const r = validateRide(track(rec.points), specFor(ell))
    expect(blockers(r)).toEqual([])
    expect(r.verdict).toBe('validated')
    expect(r.finishAt as number).toBeLessThanOrEqual(trueArrival + 30_000)
  })
})

describe('MSG: reasons that say something the recording does not show', () => {
  it('MSG: a rider who rides straight past a side loop did not "turn round"', () => {
    // 50 km east, a 10 km loop to the north that returns to the same junction, then on
    // east. The rider goes straight through the junction. The engine says "The rider
    // turned round at km 50.0, on a road the route comes back along at km 60.3".
    const o = { lat: 44.0, lng: -80.9 }
    const pts: { lat: number; lng: number }[] = []
    for (let i = 0; i <= 100; i++) pts.push(movedBy(o, i * 500, 0))
    const junction = pts[pts.length - 1]
    for (let i = 1; i <= 6; i++) pts.push(movedBy(junction, 0, i * 500))
    for (let i = 1; i <= 6; i++) pts.push(movedBy(junction, i * 500, 3000))
    for (let i = 5; i >= 0; i--) pts.push(movedBy(junction, i * 500, i * 500))
    for (let i = 1; i <= 286; i++) pts.push(movedBy(junction, i * 500, 0))
    const route = buildRouteLine(pts)
    const loopKm = 3 + 3 + Math.hypot(3, 3)
    const rec = new Rec(route, startAt - 2 * MIN).stand(2).rideTo(50, 22)
    rec
      .at(50 + loopKm)
      .rideTo(routeLengthKm(route), 22)
      .stand(2)
    const r = validateRide(track(rec.points), specFor(route, 4))
    const gap = r.exceptions.find((e) => e.code.startsWith('route_gap'))
    expect(gap).toBeDefined()
    expect(gap?.message).not.toMatch(/turned round|comes back along/)
  })

  it('MSG: where and when the rider left the route, after doubling back before leaving it', () => {
    // Out to km 52, back along the route to km 50, off it there (at 09:27) and round by
    // another road (11.8 km) to km 60. The engine says the rider "left the route at
    // km 52.0 (09:27)" and that the way taken was "3.8 km longer": it left at km 50.0,
    // and 11.8 km in place of the 10 km from there is 1.8 km longer.
    const rec = new Rec(ell, startAt - 2 * MIN).stand(2).rideTo(52, 22).rideTo(50, 22)
    const a = pointAtKm(ell, 50)
    const b = pointAtKm(ell, 60)
    rec
      .goTo(movedBy(a, 0, 1000), 22)
      .goTo(movedBy(b, 0, 1000), 22)
      .goTo(b, 22)
    rec.at(60).rideTo(T, 22).stand(2)
    const r = validateRide(track(rec.points), specFor(ell, 3))
    const gap = r.exceptions.find((e) => e.code.startsWith('route_gap'))
    expect(gap).toBeDefined()
    expect(gap?.message).not.toMatch(/left the route at km 52\.0/)
    expect(gap?.message).not.toMatch(/3\.8 km longer/)
  })
})

/**
 * Invented routes and rides for the finish validator's tests and demo page.
 * These exist to find bugs and to show the tool working. They are never a
 * score: only real rides with an organizer's ruling measure the validator.
 */
import { haversineMeters } from '@/lib/geo'
import { buildRouteLine, pointAtKm, routeLengthKm } from './route'
import type { ParsedTrack, RoutePoint, TrackPoint, ValidatorControl } from './types'

/** Small deterministic generator, so a simulated ride is the same every run. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

const M_PER_DEG_LAT = 110_540

function offsetMeters(lat: number, lng: number, eastM: number, northM: number) {
  return {
    lat: lat + northM / M_PER_DEG_LAT,
    lng: lng + eastM / (111_320 * Math.cos((lat * Math.PI) / 180)),
  }
}

/** A closed loop of roughly `km` around a centre, wobbly enough to look like roads. */
export function makeLoopRoute(
  centerLat: number,
  centerLng: number,
  km: number,
  seed = 1
): RoutePoint[] {
  const rand = seededRandom(seed)
  const n = Math.max(60, Math.round(km * 8))
  const harmonics = [2, 3, 5, 7].map((h) => ({
    h,
    amp: 0.05 + rand() * 0.08,
    phase: rand() * Math.PI * 2,
  }))
  const baseR = (km * 1000) / (2 * Math.PI) / 1.12
  const raw: { lat: number; lng: number }[] = []
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    let r = baseR
    for (const { h, amp, phase } of harmonics) r += baseR * amp * Math.sin(h * a + phase)
    raw.push(offsetMeters(centerLat, centerLng, r * Math.sin(a), r * Math.cos(a)))
  }
  raw[raw.length - 1] = raw[0]
  const line = buildRouteLine(raw)
  const scale = km / routeLengthKm(line)
  // Rescale around the centre so the loop is the length asked for.
  return buildRouteLine(
    raw.map((p) => ({
      lat: centerLat + (p.lat - centerLat) * scale,
      lng: centerLng + (p.lng - centerLng) * scale,
    }))
  )
}

/** Out along a wobbly road and back the same way: every spot is passed twice. */
export function makeOutAndBackRoute(
  startLat: number,
  startLng: number,
  km: number,
  seed = 1
): RoutePoint[] {
  const rand = seededRandom(seed)
  const half = km / 2
  const n = Math.max(40, Math.round(half * 8))
  const bearing = rand() * Math.PI * 2
  const phase = rand() * Math.PI * 2
  const out: { lat: number; lng: number }[] = []
  for (let i = 0; i <= n; i++) {
    const along = (i / n) * half * 1000 * 0.97
    const across = 2500 * Math.sin((i / n) * 9 + phase)
    out.push(
      offsetMeters(
        startLat,
        startLng,
        along * Math.sin(bearing) + across * Math.cos(bearing),
        along * Math.cos(bearing) - across * Math.sin(bearing)
      )
    )
  }
  return buildRouteLine([...out, ...out.slice(0, -1).reverse()])
}

/** Evenly spaced controls with coordinates on the line, start and finish included. */
export function controlsAlong(
  route: RoutePoint[],
  count: number,
  radiusM = 500
): ValidatorControl[] {
  const T = routeLengthKm(route)
  const controls: ValidatorControl[] = []
  for (let i = 0; i < count; i++) {
    const km = Math.round(((T * i) / (count - 1)) * 10) / 10
    const at = pointAtKm(route, Math.min(km, T))
    controls.push({
      name: i === 0 ? 'Start' : i === count - 1 ? 'Finish' : `Control ${i + 1}`,
      km: i === count - 1 ? Math.round(T * 10) / 10 : km,
      lat: at.lat,
      lng: at.lng,
      radiusM,
    })
  }
  return controls
}

export interface SimulatedRide {
  /** Official start, epoch ms. */
  startAt: number
  /** Minutes after (negative: before) the official start that the rider rolls out. */
  leaveAfterMin?: number
  /** Riding speed, km/h. */
  speedKmh?: number
  /** Seconds between recorded points. */
  intervalS?: number
  /** GPS scatter, metres. */
  noiseM?: number
  seed?: number
  /** Stops, by route distance. */
  stops?: { km: number; minutes: number }[]
  /** Leave the route at `fromKm` and go straight to `toKm` (a short cut, or with `viaOffsetM` a detour). */
  cuts?: { fromKm: number; toKm: number; viaOffsetM?: number }[]
  /** Stretches of route during which the device records nothing. */
  silentKm?: { fromKm: number; toKm: number }[]
  /** Stretches ridden at another speed (a lift in a car, a long climb). */
  speedOverrides?: { fromKm: number; toKm: number; speedKmh: number }[]
  /** Stop riding here (abandon). */
  stopAtKm?: number
  /** Start recording here rather than at the start. */
  recordFromKm?: number
  /** Added to every timestamp, minutes (a wrong device clock). */
  clockOffsetMin?: number
  /** Minutes spent standing at the start before rolling out, recorded. */
  preRollMin?: number
  /** Minutes spent at the finish after arriving, recorded. */
  lingerMin?: number
  /**
   * How much the pace wanders along the road, as a fraction (default 0.12:
   * wind, hills, legs). The average pace is unchanged. 0 gives the perfectly
   * even speed of a planned route with invented times.
   */
  paceVariation?: number
  /** Leave the route sideways at `km` (a shop, a wrong turn), stand there, and come back to the same spot. */
  sideTrips?: { km: number; offM: number; minutes?: number }[]
  /** At `km`, turn round, ride `backKm` back along the route, turn again and carry on (a dropped bottle). */
  doubleBacks?: { km: number; backKm: number }[]
  /** Ridden with the device on before reaching the start (ends at the start). */
  prologue?: { points: { lat: number; lng: number }[]; speedKmh?: number }
  /** Ridden (or driven) with the device still on after the finish. */
  epilogue?: { points: { lat: number; lng: number }[]; speedKmh?: number }
  /** Auto-pause: the device records nothing while the rider stands still. */
  dropStoppedPoints?: boolean
  /** "Smart recording": keep a point only every this many metres of travel (and at stops). */
  smartRecordingM?: number
}

/** The points of the route between two distances, in either direction, for building rides to and from it. */
export function routeSlice(
  route: RoutePoint[],
  fromKm: number,
  toKm: number
): { lat: number; lng: number }[] {
  const lo = Math.min(fromKm, toKm)
  const hi = Math.max(fromKm, toKm)
  const out: { lat: number; lng: number }[] = [pointAtKm(route, lo)]
  for (const p of route) if (p.km > lo && p.km < hi) out.push({ lat: p.lat, lng: p.lng })
  out.push(pointAtKm(route, hi))
  return fromKm <= toKm ? out : out.reverse()
}

/** A point `eastM`/`northM` away from another, for building detours and bad control coordinates. */
export function movedBy(p: { lat: number; lng: number }, eastM: number, northM: number) {
  return offsetMeters(p.lat, p.lng, eastM, northM)
}

/** Ride a route the way the options describe and return what a GPS would have recorded. */
export function simulateRide(route: RoutePoint[], ride: SimulatedRide): ParsedTrack {
  const T = routeLengthKm(route)
  const rand = seededRandom(ride.seed ?? 7)
  const speed = ride.speedKmh ?? 22
  const intervalS = ride.intervalS ?? 5
  const noiseM = ride.noiseM ?? 4
  const endKm = Math.min(ride.stopAtKm ?? T, T)

  // The path actually ridden: slices of the route joined by straight connectors.
  interface PathPoint {
    lat: number
    lng: number
    /** Route distance here, or null while off the route. */
    routeKm: number | null
    /** Minutes spent standing here. */
    waitMin?: number
  }
  const path: PathPoint[] = []
  type Feature =
    | { at: number; kind: 'cut'; toKm: number; viaOffsetM?: number }
    | { at: number; kind: 'side'; offM: number; minutes: number }
    | { at: number; kind: 'back'; backKm: number }
  const cuts: Feature[] = [
    ...(ride.cuts ?? []).map((c): Feature => ({
      at: c.fromKm,
      kind: 'cut',
      toKm: c.toKm,
      viaOffsetM: c.viaOffsetM,
    })),
    ...(ride.sideTrips ?? []).map((c): Feature => ({
      at: c.km,
      kind: 'side',
      offM: c.offM,
      minutes: c.minutes ?? 0,
    })),
    ...(ride.doubleBacks ?? []).map((c): Feature => ({ at: c.km, kind: 'back', backKm: c.backKm })),
  ].sort((a, b) => a.at - b.at)
  const pushSlice = (fromKm: number, toKm: number) => {
    const a = pointAtKm(route, fromKm)
    path.push({ ...a, routeKm: fromKm })
    for (const p of route)
      if (p.km > fromKm && p.km < toKm) path.push({ lat: p.lat, lng: p.lng, routeKm: p.km })
    const b = pointAtKm(route, toKm)
    path.push({ ...b, routeKm: toKm })
  }
  let cursor = 0
  for (const feature of cuts) {
    if (feature.at >= endKm) break
    pushSlice(cursor, feature.at)
    cursor = feature.at
    if (feature.kind === 'side') {
      // Straight out, square to the road, and straight back.
      const a = pointAtKm(route, Math.max(0, feature.at - 0.05))
      const b = pointAtKm(route, Math.min(T, feature.at + 0.05))
      const here = pointAtKm(route, feature.at)
      const dx = b.lng - a.lng
      const dy = b.lat - a.lat
      const len = Math.hypot(dx, dy) || 1
      const off = offsetMeters(
        here.lat,
        here.lng,
        (-dy / len) * feature.offM,
        (dx / len) * feature.offM
      )
      path.push({ ...off, routeKm: null, waitMin: feature.minutes })
      continue
    }
    if (feature.kind === 'back') {
      const backTo = Math.max(0, feature.at - feature.backKm)
      for (const p of route.filter((q) => q.km < feature.at && q.km > backTo).reverse()) {
        path.push({ lat: p.lat, lng: p.lng, routeKm: p.km })
      }
      cursor = backTo
      continue
    }
    const cut = { fromKm: feature.at, toKm: feature.toKm, viaOffsetM: feature.viaOffsetM }
    if (cut.viaOffsetM) {
      const a = pointAtKm(route, cut.fromKm)
      const b = pointAtKm(route, cut.toKm)
      const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }
      const dx = b.lng - a.lng
      const dy = b.lat - a.lat
      const len = Math.hypot(dx, dy) || 1
      const via = offsetMeters(
        mid.lat,
        mid.lng,
        (-dy / len) * cut.viaOffsetM,
        (dx / len) * cut.viaOffsetM
      )
      path.push({ ...via, routeKm: null })
    }
    cursor = cut.toKm
  }
  if (cursor < endKm) pushSlice(cursor, endKm)

  const variation = ride.paceVariation ?? 0.12
  const wobble = [rand() * 6.28, rand() * 6.28]
  const speedAt = (routeKm: number | null) => {
    if (routeKm != null) {
      for (const o of ride.speedOverrides ?? []) {
        if (routeKm >= o.fromKm && routeKm < o.toKm) return o.speedKmh
      }
      // The pace (not the speed) wanders around its mean, so the ride takes
      // as long as the plain speed says.
      const pace =
        1 +
        variation *
          (0.7 * Math.sin(routeKm * 0.83 + wobble[0]) + 0.3 * Math.sin(routeKm * 0.19 + wobble[1]))
      return speed / pace
    }
    return speed
  }
  const silentAt = (routeKm: number | null) =>
    routeKm != null &&
    ((ride.silentKm ?? []).some((s) => routeKm > s.fromKm && routeKm < s.toKm) ||
      (ride.recordFromKm != null && routeKm < ride.recordFromKm))

  const points: TrackPoint[] = []
  const clockOffsetMs = (ride.clockOffsetMin ?? 0) * 60_000
  let lastKept: { lat: number; lng: number } | null = null
  const record = (lat: number, lng: number, t: number, stopped = false) => {
    if (stopped && ride.dropStoppedPoints) return
    if (ride.smartRecordingM && !stopped && lastKept) {
      if (haversineMeters(lastKept.lat, lastKept.lng, lat, lng) < ride.smartRecordingM) return
    }
    lastKept = { lat, lng }
    const jitter = offsetMeters(lat, lng, (rand() - 0.5) * 2 * noiseM, (rand() - 0.5) * 2 * noiseM)
    points.push({
      lat: jitter.lat,
      lng: jitter.lng,
      t: Math.round(t / 1000) * 1000 + clockOffsetMs,
    })
  }

  const leaveAt = ride.startAt + (ride.leaveAfterMin ?? 0) * 60_000
  let t = leaveAt
  const recordingFromStart = ride.recordFromKm == null || ride.recordFromKm <= 0
  /** Travel a bare line at an even speed, recording as it goes. */
  const travel = (line: { lat: number; lng: number }[], fromT: number, kmh: number): number => {
    let at = fromT
    let since = 0
    for (let i = 1; i < line.length; i++) {
      const segM = haversineMeters(line[i - 1].lat, line[i - 1].lng, line[i].lat, line[i].lng)
      const v = kmh / 3.6
      let doneM = 0
      while (doneM < segM) {
        const stepM = Math.min(segM - doneM, (intervalS - since) * v)
        doneM += stepM
        at += (stepM / v) * 1000
        since += stepM / v
        if (since >= intervalS - 1e-6) {
          since = 0
          const f = segM > 0 ? doneM / segM : 1
          record(
            line[i - 1].lat + (line[i].lat - line[i - 1].lat) * f,
            line[i - 1].lng + (line[i].lng - line[i - 1].lng) * f,
            at
          )
        }
      }
    }
    return at
  }
  if (recordingFromStart) {
    const preRollS = (ride.preRollMin ?? 2) * 60
    if (ride.prologue && ride.prologue.points.length > 1) {
      const kmh = ride.prologue.speedKmh ?? speed
      let lenM = 0
      const pp = ride.prologue.points
      for (let i = 1; i < pp.length; i++)
        lenM += haversineMeters(pp[i - 1].lat, pp[i - 1].lng, pp[i].lat, pp[i].lng)
      travel(pp, leaveAt - preRollS * 1000 - (lenM / (kmh / 3.6)) * 1000, kmh)
    }
    for (let s = preRollS; s > 0; s -= intervalS) {
      record(path[0].lat, path[0].lng, leaveAt - s * 1000, true)
    }
  }
  const stops = [...(ride.stops ?? [])].sort((a, b) => a.km - b.km)
  let nextStop = 0
  let sinceSample = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const segM = haversineMeters(a.lat, a.lng, b.lat, b.lng)
    const v = speedAt(a.routeKm) / 3.6
    let doneM = 0
    while (doneM < segM) {
      const stepM = Math.min(segM - doneM, (intervalS - sinceSample) * v)
      doneM += stepM
      t += (stepM / v) * 1000
      sinceSample += stepM / v
      if (sinceSample >= intervalS - 1e-6) {
        sinceSample = 0
        const f = segM > 0 ? doneM / segM : 1
        const routeKm =
          a.routeKm != null && b.routeKm != null ? a.routeKm + (b.routeKm - a.routeKm) * f : null
        if (!silentAt(routeKm)) record(a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f, t)
      }
    }
    const stand = (minutes: number) => {
      const until = t + minutes * 60_000
      while (t + intervalS * 1000 <= until) {
        t += intervalS * 1000
        if (!silentAt(b.routeKm)) record(b.lat, b.lng, t, true)
      }
      t = until
    }
    if (b.waitMin) stand(b.waitMin)
    while (nextStop < stops.length && b.routeKm != null && stops[nextStop].km <= b.routeKm) {
      const stop = stops[nextStop++]
      if (stop.km < (a.routeKm ?? 0)) continue
      stand(stop.minutes)
    }
  }
  const lastPath = path[path.length - 1]
  if (!silentAt(lastPath.routeKm)) record(lastPath.lat, lastPath.lng, t, true)
  const lingerS = (ride.lingerMin ?? 2) * 60
  for (let s = intervalS; s <= lingerS; s += intervalS) {
    if (!silentAt(lastPath.routeKm)) record(lastPath.lat, lastPath.lng, t + s * 1000, true)
  }
  if (ride.epilogue && ride.epilogue.points.length > 1 && endKm >= T) {
    travel(ride.epilogue.points, t + lingerS * 1000, ride.epilogue.speedKmh ?? speed)
  }

  return {
    format: 'gpx',
    kind: 'track',
    points,
    name: 'Simulated ride',
    creator: 'simulator',
    warnings: [],
  }
}

/** Write a track as GPX text, for tests and the demo page's sample files. */
export function toGpx(track: { points: TrackPoint[]; name?: string | null }): string {
  const pts = track.points
    .map(
      (p) =>
        `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${p.t != null ? `<time>${new Date(p.t).toISOString().replace('.000Z', 'Z')}</time>` : ''}</trkpt>`
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="finish-validator simulator" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${track.name ?? 'Ride'}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`
}

/** Two loops that meet at the start: out round the first, through the start, round the second. */
export function makeFigureEightRoute(
  startLat: number,
  startLng: number,
  firstKm: number,
  secondKm: number,
  seed = 1
): RoutePoint[] {
  const shifted = (loop: RoutePoint[]) => {
    const dLat = startLat - loop[0].lat
    const dLng = startLng - loop[0].lng
    return loop.map((p) => ({ lat: p.lat + dLat, lng: p.lng + dLng }))
  }
  // The second loop is mirrored north-south so the two lobes lie on opposite sides of the start.
  const first = shifted(makeLoopRoute(startLat, startLng, firstKm, seed))
  const second = shifted(makeLoopRoute(startLat, startLng, secondKm, seed + 1)).map((p) => ({
    lat: 2 * startLat - p.lat,
    lng: p.lng,
  }))
  return buildRouteLine([...first, ...second.slice(1)])
}

/** A stick out to a loop and the same stick back: the stick is ridden twice, the loop once. */
export function makeLollipopRoute(
  startLat: number,
  startLng: number,
  stickKm: number,
  loopKm: number,
  seed = 1
): RoutePoint[] {
  const n = Math.max(10, Math.round(stickKm * 8))
  const stick: { lat: number; lng: number }[] = []
  for (let i = 0; i <= n; i++) {
    stick.push(offsetMeters(startLat, startLng, 300 * Math.sin(i / 9), -(i / n) * stickKm * 1000))
  }
  const top = stick[stick.length - 1]
  const raw = makeLoopRoute(top.lat, top.lng, loopKm, seed)
  // The loop starts at its northernmost point, so it hangs south of the stick's far end, clear of the stick.
  const loop = raw.map((p) => ({
    lat: top.lat + (p.lat - raw[0].lat),
    lng: top.lng + (p.lng - raw[0].lng),
  }))
  return buildRouteLine([...stick, ...loop.slice(1), ...stick.slice(0, -1).reverse()])
}

/** A staircase of square corners (east, north, east, north...), the worst case for corner cutting. */
export function makeStaircaseRoute(
  startLat: number,
  startLng: number,
  km: number,
  stepM = 600
): RoutePoint[] {
  const pts: { lat: number; lng: number }[] = [{ lat: startLat, lng: startLng }]
  let east = 0
  let north = 0
  for (let i = 0; (i * stepM) / 1000 < km; i++) {
    if (i % 2 === 0) east += stepM
    else north += stepM
    pts.push(offsetMeters(startLat, startLng, east, north))
  }
  return buildRouteLine(pts)
}

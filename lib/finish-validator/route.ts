/**
 * Route-line geometry for the finish validator: building a line with
 * distances, re-expressing it for a reversed or alternate-start ride, and a
 * spatial index that answers "where on the route is this GPS point?".
 * Pure, no I/O. See docs/finish-validator.md.
 */
import { haversineMeters } from '@/lib/geo'
import type { RoutePoint } from './types'

const M_PER_DEG_LAT = 110_540
const M_PER_DEG_LNG_EQUATOR = 111_320

/** Add cumulative distance to a bare line. `totalKm`, when given and close, rescales to the official length. */
export function buildRouteLine(
  points: { lat: number; lng: number }[],
  totalKm?: number | null
): RoutePoint[] {
  const usable = points.filter(
    (p) =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lng) <= 180
  )
  const line: RoutePoint[] = []
  let km = 0
  for (let i = 0; i < usable.length; i++) {
    if (i > 0) {
      km +=
        haversineMeters(usable[i - 1].lat, usable[i - 1].lng, usable[i].lat, usable[i].lng) / 1000
    }
    line.push({ lat: usable[i].lat, lng: usable[i].lng, km })
  }
  // RideWithGPS measures its own length; control distances are in its units.
  // Stretch ours to match when the two agree to within 5%.
  if (totalKm && km > 0) {
    const ratio = totalKm / km
    if (ratio > 0.95 && ratio < 1.05) for (const p of line) p.km *= ratio
  }
  return line
}

export function routeLengthKm(route: RoutePoint[]): number {
  return route.length > 0 ? route[route.length - 1].km : 0
}

/** The point of the line at a given distance (linear interpolation between vertices). */
export function pointAtKm(route: RoutePoint[], km: number): { lat: number; lng: number } {
  if (route.length === 0) return { lat: 0, lng: 0 }
  if (km <= route[0].km) return route[0]
  const last = route[route.length - 1]
  if (km >= last.km) return last
  let lo = 0
  let hi = route.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (route[mid].km <= km) lo = mid
    else hi = mid
  }
  const a = route[lo]
  const b = route[hi]
  const span = b.km - a.km
  const f = span > 0 ? (km - a.km) / span : 0
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f }
}

/**
 * The posted route as this ride travels it. Mirrors `transformControlsForRide`
 * (lib/controlPoints.ts), which does the same to the controls:
 *  - reversed, posted start: d' = T - d
 *  - alternate start o, as posted: d' = (d - o) mod T
 *  - alternate start o, reversed: d' = (o - d) mod T
 *
 * An alternate start only makes sense on a route that ends where it begins.
 * On any other route the line returned here jumps from the posted finish to
 * the posted start; `validateRide` sees the jump and answers with a
 * `route_line_broken` blocker instead of judging a ride against it.
 */
export function routeForRide(
  posted: RoutePoint[],
  opts: { direction: 'as_posted' | 'reversed'; startOffsetKm: number | null }
): RoutePoint[] {
  const T = routeLengthKm(posted)
  const o = opts.startOffsetKm
  const reversed = opts.direction === 'reversed'
  if (o == null || o <= 0 || o >= T) {
    if (!reversed) return posted
    return [...posted].reverse().map((p) => ({ lat: p.lat, lng: p.lng, km: T - p.km }))
  }
  const at = pointAtKm(posted, o)
  const before = posted.filter((p) => p.km < o)
  const after = posted.filter((p) => p.km > o)
  const out: RoutePoint[] = [{ lat: at.lat, lng: at.lng, km: 0 }]
  if (!reversed) {
    for (const p of after) out.push({ lat: p.lat, lng: p.lng, km: p.km - o })
    for (const p of before) out.push({ lat: p.lat, lng: p.lng, km: p.km + T - o })
  } else {
    for (const p of before.reverse()) out.push({ lat: p.lat, lng: p.lng, km: o - p.km })
    for (const p of after.reverse()) out.push({ lat: p.lat, lng: p.lng, km: o - p.km + T })
  }
  out.push({ lat: at.lat, lng: at.lng, km: T })
  return out
}

/** Insert vertices so no segment is longer than `maxSegM`. */
export function densifyRoute(route: RoutePoint[], maxSegM: number): RoutePoint[] {
  const out: RoutePoint[] = []
  for (let i = 0; i < route.length; i++) {
    const b = route[i]
    if (i > 0) {
      const a = route[i - 1]
      const lenM = haversineMeters(a.lat, a.lng, b.lat, b.lng)
      const pieces = Math.ceil(lenM / maxSegM)
      for (let j = 1; j < pieces; j++) {
        const f = j / pieces
        out.push({
          lat: a.lat + (b.lat - a.lat) * f,
          lng: a.lng + (b.lng - a.lng) * f,
          km: a.km + (b.km - a.km) * f,
        })
      }
    }
    out.push(b)
  }
  return out
}

/** One place on the route a GPS point could be: its distance along the route and how far off the line. */
export interface RouteCandidate {
  km: number
  distM: number
}

const VERTEX_SPACING_M = 40
/** Vertices further apart than this along the line belong to different passes of the same spot. */
const SAME_PASS_KM = 0.4
/** How far the line must move away and come back, within one run, to count as a second approach, metres. */
const SEPARATE_APPROACH_M = 30

/**
 * Finds every pass of the route within a corridor of a point. A route that
 * goes out and back along one road, or crosses itself, yields one candidate
 * per pass; the matcher decides which one the rider is on.
 */
export class RouteIndex {
  readonly line: RoutePoint[]
  readonly totalKm: number
  private readonly cells = new Map<number, number[]>()
  private readonly cellLat: number
  private readonly cellLng: number
  private readonly reachM: number
  private scratch = new Int32Array(256)

  constructor(route: RoutePoint[], corridorM: number) {
    this.line = densifyRoute(route, VERTEX_SPACING_M)
    this.totalKm = routeLengthKm(this.line)
    this.reachM = corridorM + VERTEX_SPACING_M
    const midLat = this.line.length > 0 ? this.line[this.line.length >> 1].lat : 0
    const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180))
    this.cellLat = this.reachM / M_PER_DEG_LAT
    this.cellLng = this.reachM / (M_PER_DEG_LNG_EQUATOR * cosLat)
    for (let i = 0; i < this.line.length; i++) {
      const key = this.key(this.line[i].lat, this.line[i].lng)
      const bucket = this.cells.get(key)
      if (bucket) bucket.push(i)
      else this.cells.set(key, [i])
    }
  }

  private cellOf(lat: number, lng: number): [number, number] {
    return [Math.floor(lat / this.cellLat), Math.floor(lng / this.cellLng)]
  }

  private key(lat: number, lng: number): number {
    const [iy, ix] = this.cellOf(lat, lng)
    return iy * 2_000_003 + ix
  }

  /** Distance from a point to segment a→b in metres, and how far along it (0..1). */
  private toSegment(lat: number, lng: number, a: RoutePoint, b: RoutePoint) {
    const kx = M_PER_DEG_LNG_EQUATOR * Math.cos((lat * Math.PI) / 180)
    const ax = (a.lng - lng) * kx
    const ay = (a.lat - lat) * M_PER_DEG_LAT
    const bx = (b.lng - lng) * kx
    const by = (b.lat - lat) * M_PER_DEG_LAT
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const f = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0
    const px = ax + dx * f
    const py = ay + dy * f
    return { distM: Math.sqrt(px * px + py * py), f }
  }

  candidates(lat: number, lng: number, corridorM: number): RouteCandidate[] {
    const iy = Math.floor(lat / this.cellLat)
    const ix = Math.floor(lng / this.cellLng)
    // Collected into one reused buffer and sorted as numbers: this runs for
    // every point of every recording.
    let count = 0
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.cells.get((iy + dy) * 2_000_003 + (ix + dx))
        if (!bucket) continue
        if (count + bucket.length > this.scratch.length) {
          const bigger = new Int32Array(2 * (count + bucket.length))
          bigger.set(this.scratch.subarray(0, count))
          this.scratch = bigger
        }
        for (let k = 0; k < bucket.length; k++) this.scratch[count++] = bucket[k]
      }
    }
    if (count === 0) return []
    const near = this.scratch.subarray(0, count).sort()

    const out: RouteCandidate[] = []
    let groupBest = -1
    let groupBestDist = Infinity
    let prevKm = -Infinity
    const flush = () => {
      if (groupBest < 0) return
      let best: RouteCandidate | null = null
      for (const i of [groupBest - 1, groupBest]) {
        if (i < 0 || i + 1 >= this.line.length) continue
        const a = this.line[i]
        const b = this.line[i + 1]
        const { distM, f } = this.toSegment(lat, lng, a, b)
        if (!best || distM < best.distM) best = { km: a.km + (b.km - a.km) * f, distM }
      }
      if (!best && this.line.length === 1) {
        const only = this.line[0]
        best = { km: only.km, distM: haversineMeters(lat, lng, only.lat, only.lng) }
      }
      if (best && best.distM <= corridorM) out.push(best)
      groupBest = -1
      groupBestDist = Infinity
    }
    // Within one run of neighbouring vertices the nearest one is the
    // candidate, unless the run comes close, moves clearly away and comes
    // close again: a turnaround or a hairpin, where the road out and the
    // road back are both within reach. Each approach is then its own
    // candidate, so the matcher can tell the way out from the way back.
    let peak = -Infinity
    // Flat-earth distance, as in `toSegment`: within a few hundred metres it
    // is the same to well under a metre, and this loop runs for every point
    // of every recording.
    const kx = M_PER_DEG_LNG_EQUATOR * Math.cos((lat * Math.PI) / 180)
    for (const i of near) {
      const v = this.line[i]
      if (v.km - prevKm > SAME_PASS_KM) {
        flush()
        peak = -Infinity
      }
      prevKm = v.km
      const d = Math.hypot((v.lng - lng) * kx, (v.lat - lat) * M_PER_DEG_LAT)
      if (
        groupBest >= 0 &&
        peak - groupBestDist >= SEPARATE_APPROACH_M &&
        peak - d >= SEPARATE_APPROACH_M
      ) {
        flush()
        groupBestDist = d
        groupBest = i
        peak = d
      } else if (d < groupBestDist) {
        groupBestDist = d
        groupBest = i
        peak = d
      } else if (d > peak) {
        peak = d
      }
    }
    flush()
    return out
  }
}

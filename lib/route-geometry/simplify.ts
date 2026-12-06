/**
 * Douglas-Peucker track simplification, so a route's GPS track can be stored
 * as a small line. Pure: no I/O. Distances are measured in metres on a local
 * flat projection, which is accurate enough at the scale of one route.
 */
import type { LatLng } from './types'

export const DEFAULT_TOLERANCE_M = 400

const METRES_PER_DEGREE = 111_320

const isFinitePoint = (p: LatLng) => Number.isFinite(p.lat) && Number.isFinite(p.lng)

/**
 * Keeps the points that bend the line by more than `toleranceM` metres, plus
 * the first and last points. Non-finite points are dropped first. Iterative
 * (explicit stack) because tracks run to about 20,000 points.
 */
export function simplifyTrack(points: LatLng[], toleranceM = DEFAULT_TOLERANCE_M): LatLng[] {
  const pts = points.filter(isFinitePoint)
  if (pts.length <= 2) return pts

  // Equirectangular projection: x shrinks with latitude, y does not.
  const refLat = pts.reduce((sum, p) => sum + p.lat, 0) / pts.length
  const kx = Math.cos((refLat * Math.PI) / 180) * METRES_PER_DEGREE
  const xs = pts.map((p) => p.lng * kx)
  const ys = pts.map((p) => p.lat * METRES_PER_DEGREE)

  /** Distance from point i to the segment's infinite line through a and b. */
  const distance = (i: number, a: number, b: number): number => {
    const dx = xs[b] - xs[a]
    const dy = ys[b] - ys[a]
    const len = Math.hypot(dx, dy)
    // A closed loop has a zero-length baseline: fall back to distance to the point.
    if (len === 0) return Math.hypot(xs[i] - xs[a], ys[i] - ys[a])
    return Math.abs(dx * (ys[a] - ys[i]) - (xs[a] - xs[i]) * dy) / len
  }

  const keep = new Array<boolean>(pts.length).fill(false)
  keep[0] = true
  keep[pts.length - 1] = true

  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length > 0) {
    const [a, b] = stack.pop()!
    let maxDist = -1
    let maxIdx = -1
    for (let i = a + 1; i < b; i++) {
      const d = distance(i, a, b)
      if (d > maxDist) {
        maxDist = d
        maxIdx = i
      }
    }
    if (maxIdx !== -1 && maxDist > toleranceM) {
      keep[maxIdx] = true
      stack.push([a, maxIdx], [maxIdx, b])
    }
  }

  return pts.filter((_, i) => keep[i])
}

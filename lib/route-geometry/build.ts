/**
 * Turns a route's GPS tracks into the small stored geometry used by maps that
 * draw many routes at once. Pure: no I/O.
 */
import { simplifyTrack } from './simplify'
import { encodePolyline } from './polyline'
import type { LatLng, RouteGeometry } from './types'

const round5 = (n: number) => Math.round(n * 1e5) / 1e5

/**
 * Each input track becomes one segment: a plain route passes one track, a
 * multi-leg collection passes one per leg, in order. Tracks with fewer than 2
 * usable points are skipped; null when none survive.
 */
export function buildRouteGeometry(tracks: LatLng[][], toleranceM?: number): RouteGeometry | null {
  const segments: string[] = []
  let minLat = Infinity
  let minLng = Infinity
  let maxLat = -Infinity
  let maxLng = -Infinity
  let start: LatLng | null = null

  for (const track of tracks) {
    const simplified = simplifyTrack(track, toleranceM)
    if (simplified.length < 2) continue
    if (!start) start = simplified[0]
    for (const p of simplified) {
      minLat = Math.min(minLat, p.lat)
      maxLat = Math.max(maxLat, p.lat)
      minLng = Math.min(minLng, p.lng)
      maxLng = Math.max(maxLng, p.lng)
    }
    segments.push(encodePolyline(simplified))
  }

  if (!start) return null
  return {
    segments,
    minLat: round5(minLat),
    minLng: round5(minLng),
    maxLat: round5(maxLat),
    maxLng: round5(maxLng),
    startLat: round5(start.lat),
    startLng: round5(start.lng),
  }
}

/**
 * Identifies the RideWithGPS source a geometry was built from, so a stale one
 * can be detected. A route has either a route id or a collection id (they are
 * mutually exclusive in the database); if both are somehow set, prefer
 * `rwgps_id`.
 */
export function sourceRefFor(route: {
  rwgps_id: string | null
  rwgps_collection_id: string | null
}): string | null {
  if (route.rwgps_id) return `route:${route.rwgps_id}`
  if (route.rwgps_collection_id) return `collection:${route.rwgps_collection_id}`
  return null
}

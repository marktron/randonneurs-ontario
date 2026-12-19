/**
 * Decides what route line, start point and start town a ride gets from its
 * stored geometry. Pure: no I/O. A missing or stale geometry gives no line and
 * the page draws a placeholder; it never calls RideWithGPS.
 */
import { decodePolyline, sourceRefFor } from '@/lib/route-geometry'
import type { LatLng } from '@/lib/route-geometry'
import { distanceKm, startTownFor } from './start-locations'

export interface StoredGeometry {
  source_ref: string
  segments: unknown
  start_lat: number
  start_lng: number
  start_locality: string | null
}

export interface RideGeometryInput {
  eventType: string
  route: { rwgps_id: string | null; rwgps_collection_id: string | null } | null
  geometry: StoredGeometry | null
  event: {
    direction: string
    start_lat: number | null
    start_lng: number | null
  }
}

export interface RideGeometry {
  line: LatLng[][] | null
  start: LatLng | null
  startTown: string | null
}

const NONE: RideGeometry = { line: null, start: null, startTown: null }

export function resolveRideGeometry({
  eventType,
  route,
  geometry,
  event,
}: RideGeometryInput): RideGeometry {
  // A flèche has no coordinates in the database and is never drawn on the map.
  if (eventType === 'fleche') return NONE
  if (!route || !geometry) return NONE
  const ref = sourceRefFor(route)
  if (!ref || ref !== geometry.source_ref) return NONE
  if (!Array.isArray(geometry.segments) || geometry.segments.length === 0) return NONE
  if (!geometry.segments.every((s) => typeof s === 'string')) return NONE

  const line = (geometry.segments as string[]).map(decodePolyline)
  if (line.some((seg) => seg.length === 0)) return NONE

  const hasOwnStart = event.start_lat !== null && event.start_lng !== null
  let start: LatLng
  if (hasOwnStart) {
    start = { lat: event.start_lat as number, lng: event.start_lng as number }
  } else if (event.direction === 'reversed') {
    const last = line[line.length - 1]
    start = last[last.length - 1]
  } else {
    start = { lat: geometry.start_lat, lng: geometry.start_lng }
  }

  // The locality describes the posted start. An alternate start, or the far
  // end of a reversed point-to-point route, is named from the start list alone.
  const posted = { lat: geometry.start_lat, lng: geometry.start_lng }
  const locality = distanceKm(start, posted) <= 2 ? geometry.start_locality : null
  return { line, start, startTown: startTownFor(start, locality) }
}

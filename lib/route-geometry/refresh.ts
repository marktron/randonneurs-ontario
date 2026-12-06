/**
 * Rebuilds one route's stored map geometry from RideWithGPS. Server-only: this
 * file does network and DB work, so it is deliberately not re-exported from
 * `index.ts` (which stays pure).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { fetchRwgpsCollection, fetchRwgpsRouteLine } from '@/lib/rwgps'
import { buildRouteGeometry, sourceRefFor } from './build'
import { decodePolyline } from './polyline'
import type { LatLng } from './types'

export type RefreshResult =
  | {
      status: 'updated'
      sourceRef: string
      locality: string | null
      pointsIn: number
      pointsOut: number
      bytes: number
    }
  | { status: 'unchanged' }
  | { status: 'removed' }
  | { status: 'failed'; error: string }

export interface RefreshableRoute {
  id: string
  rwgps_id: string | null
  rwgps_collection_id: string | null
}

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Brings `route_geometries` in line with the route's RWGPS reference.
 *
 * - No reference: any stored row is deleted ('removed').
 * - Stored source_ref already matches and `force` is off: no network call
 *   ('unchanged').
 * - Otherwise fetches the track (one per member for a collection), simplifies
 *   it and upserts the row ('updated').
 *
 * Never throws. On any failure the existing row is left as it was, and a
 * collection is never stored partially.
 */
export async function refreshRouteGeometry(
  supabase: SupabaseClient<Database>,
  route: RefreshableRoute,
  options: { force?: boolean } = {}
): Promise<RefreshResult> {
  try {
    const sourceRef = sourceRefFor(route)

    if (!sourceRef) {
      const { error } = await supabase.from('route_geometries').delete().eq('route_id', route.id)
      if (error) return { status: 'failed', error: error.message }
      return { status: 'removed' }
    }

    if (!options.force) {
      const { data, error } = await supabase
        .from('route_geometries')
        .select('source_ref')
        .eq('route_id', route.id)
        .maybeSingle()
      if (error) return { status: 'failed', error: error.message }
      if (data?.source_ref === sourceRef) return { status: 'unchanged' }
    }

    const tracks: LatLng[][] = []
    let locality: string | null = null

    if (route.rwgps_id) {
      const line = await fetchRwgpsRouteLine(route.rwgps_id)
      tracks.push(line.points)
      locality = line.locality
    } else {
      const collection = await fetchRwgpsCollection(route.rwgps_collection_id as string)
      if (!collection) {
        return { status: 'failed', error: 'Could not fetch the RideWithGPS collection' }
      }
      for (const [i, member] of collection.routes.entries()) {
        const line = await fetchRwgpsRouteLine(String(member.id))
        tracks.push(line.points)
        if (i === 0) locality = line.locality
      }
    }

    const geometry = buildRouteGeometry(tracks)
    if (!geometry) return { status: 'failed', error: 'No usable track points' }
    // buildRouteGeometry drops tracks with under 2 points; never store a
    // collection with a missing leg.
    if (geometry.segments.length !== tracks.length) {
      return { status: 'failed', error: 'A collection member has no usable track points' }
    }

    const { error } = await supabase.from('route_geometries').upsert(
      {
        route_id: route.id,
        source_ref: sourceRef,
        segments: geometry.segments,
        min_lat: geometry.minLat,
        min_lng: geometry.minLng,
        max_lat: geometry.maxLat,
        max_lng: geometry.maxLng,
        start_lat: geometry.startLat,
        start_lng: geometry.startLng,
        start_locality: locality,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: 'route_id' }
    )
    if (error) return { status: 'failed', error: error.message }

    return {
      status: 'updated',
      sourceRef,
      locality,
      pointsIn: tracks.reduce((n, t) => n + t.length, 0),
      pointsOut: geometry.segments.reduce((n, s) => n + decodePolyline(s).length, 0),
      bytes: geometry.segments.reduce((n, s) => n + s.length, 0),
    }
  } catch (err) {
    return { status: 'failed', error: errorMessage(err) }
  }
}

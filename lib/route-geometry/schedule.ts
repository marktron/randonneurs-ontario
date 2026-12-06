/**
 * Keeps a route's stored map geometry in step after an admin saves it.
 * Server-only; not exported from `index.ts`.
 */
import { after } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { refreshRouteGeometry } from './refresh'

async function refreshSavedRoute(routeId: string): Promise<void> {
  try {
    const supabase = getSupabaseAdmin()
    const { data: route, error } = await supabase
      .from('routes')
      .select('id, rwgps_id, rwgps_collection_id')
      .eq('id', routeId)
      .single()
    if (error || !route) return

    // No force: an unchanged reference costs one small read and no RWGPS call.
    const result = await refreshRouteGeometry(supabase, route)
    if (result.status === 'failed') {
      logError(new Error(`Route geometry refresh failed: ${result.error}`), {
        operation: 'refreshRouteGeometry',
        context: { routeId },
        skipSentry: true,
      })
    }
  } catch (err) {
    logError(err, { operation: 'refreshRouteGeometry', context: { routeId }, skipSentry: true })
  }
}

/**
 * Schedules a geometry refresh to run after the response, so the admin's save
 * does not wait on RideWithGPS. Never throws and never affects the caller's
 * result: a failure is logged without reaching Sentry (an RWGPS outage should
 * not page anyone; the backfill script repairs it).
 */
export function scheduleRouteGeometryRefresh(routeId: string): void {
  try {
    after(() => refreshSavedRoute(routeId))
  } catch (err) {
    logError(err, { operation: 'scheduleRouteGeometryRefresh', skipSentry: true })
  }
}

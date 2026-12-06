'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { requireAdmin } from '@/lib/auth/get-admin'
import { createSlug } from '@/lib/utils'
import { getUrlSlugFromDbSlug } from '@/lib/chapter-config'
import { logAuditEvent } from '@/lib/audit-log'
import { handleActionError, handleSupabaseError, createActionResult, logError } from '@/lib/errors'
import { extractRwgpsRefs } from '@/lib/rwgps'
import { scheduleRouteGeometryRefresh } from '@/lib/route-geometry/schedule'
import type { ActionResult, MergeResult } from '@/types/actions'
import type {
  ChapterSlugOnly,
  Event,
  RouteInsert,
  RouteUpdate,
  RouteWithChapterId,
  EventUpdate,
} from '@/types/queries'

// Helper to revalidate cache tags for routes pages
async function revalidateRoutesTags(chapterId: string | null, routeSlug?: string) {
  // Revalidate general routes cache
  revalidateTag('routes', { expire: 0 })

  // Event detail pages (getEventBySlug) bake the route's rwgps_id /
  // rwgps_collection_id into an 'events'-tagged cache. A route edit must bust
  // that tag too, or the public event page keeps rendering a stale RWGPS embed.
  revalidateTag('events', { expire: 0 })

  if (routeSlug) {
    // Revalidate specific route cache
    revalidateTag(`route-${routeSlug}`, { expire: 0 })
  }

  if (!chapterId) return

  // Get chapter slug
  const { data: chapter } = await getSupabaseAdmin()
    .from('chapters')
    .select('slug')
    .eq('id', chapterId)
    .single()

  if (chapter) {
    const typedChapter = chapter as ChapterSlugOnly
    if (typedChapter.slug) {
      const urlSlug = getUrlSlugFromDbSlug(typedChapter.slug)
      if (urlSlug) {
        // Revalidate chapter-specific routes cache
        revalidateTag(`chapter-${urlSlug}`, { expire: 0 })
        // Also revalidate the path for immediate UI update
        revalidatePath(`/routes/${urlSlug}`)
      }
    }
  }
}

export interface RouteData {
  name: string
  slug: string
  chapterId?: string | null
  distanceKm?: number | null
  collection?: string | null
  description?: string | null
  rwgpsUrl?: string | null // Route or collection URL; the matching id is extracted automatically
  cueSheetUrl?: string | null
  notes?: string | null
  isActive?: boolean
}

/**
 * routes.distance_km is an integer column. The admin form is free to accept a
 * decimal (RWGPS reports e.g. 107.1 km), so normalise to a whole kilometre
 * here rather than letting Postgres reject it with 22P02. Zero/absent → null.
 */
function normaliseDistanceKm(distanceKm: number | null | undefined): number | null {
  if (!distanceKm || !Number.isFinite(distanceKm)) return null
  const rounded = Math.round(distanceKm)
  return rounded > 0 ? rounded : null
}

/**
 * Only a unique-key violation is a slug clash; every other failure should
 * surface the operation's generic message rather than blame the slug.
 */
function slugConflictMessage(error: { code?: string }): string | undefined {
  return error.code === '23505' ? 'A route with this slug already exists' : undefined
}

export async function createRoute(data: RouteData): Promise<ActionResult> {
  const admin = await requireAdmin()

  const {
    name,
    chapterId,
    distanceKm,
    collection,
    description,
    rwgpsUrl,
    cueSheetUrl,
    notes,
    isActive,
  } = data

  if (!name?.trim()) {
    return { success: false, error: 'Route name is required' }
  }

  const slug = data.slug || createSlug(name)
  const rwgpsRefs = extractRwgpsRefs(rwgpsUrl)

  // Generate the id here so the geometry refresh knows which row to rebuild
  // without a second round trip.
  const routeId = crypto.randomUUID()

  const insertData: RouteInsert = {
    id: routeId,
    name: name.trim(),
    slug,
    chapter_id: chapterId || null,
    distance_km: normaliseDistanceKm(distanceKm),
    collection: collection || null,
    description: description || null,
    rwgps_id: rwgpsRefs.rwgpsId,
    rwgps_collection_id: rwgpsRefs.rwgpsCollectionId,
    cue_sheet_url: cueSheetUrl || null,
    notes: notes || null,
    is_active: isActive ?? true,
  }

  const { error } = await getSupabaseAdmin().from('routes').insert(insertData)

  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'createRoute', userMessage: slugConflictMessage(error) },
      'Failed to create route'
    )
  }

  // Build the map geometry after the response; never blocks or fails the save.
  scheduleRouteGeometryRefresh(routeId)

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/routes')

  // Revalidate cache tags for routes pages (chapterId may be null — the helper
  // still busts the shared 'routes'/'events' tags in that case).
  await revalidateRoutesTags(chapterId || null, slug)

  await logAuditEvent({
    adminId: admin.id,
    action: 'create',
    entityType: 'route',
    description: `Created route: ${name}`,
  })

  return createActionResult()
}

export async function updateRoute(
  routeId: string,
  data: Partial<RouteData>
): Promise<ActionResult> {
  const admin = await requireAdmin()

  const updateData: Record<string, unknown> = {}

  if (data.name !== undefined) {
    updateData.name = data.name.trim()
  }
  if (data.slug !== undefined) {
    updateData.slug = data.slug
  }
  if (data.chapterId !== undefined) {
    updateData.chapter_id = data.chapterId || null
  }
  if (data.distanceKm !== undefined) {
    updateData.distance_km = normaliseDistanceKm(data.distanceKm)
  }
  if (data.collection !== undefined) {
    updateData.collection = data.collection || null
  }
  if (data.description !== undefined) {
    updateData.description = data.description || null
  }
  if (data.rwgpsUrl !== undefined) {
    const rwgpsRefs = extractRwgpsRefs(data.rwgpsUrl)
    updateData.rwgps_id = rwgpsRefs.rwgpsId
    updateData.rwgps_collection_id = rwgpsRefs.rwgpsCollectionId
  }
  if (data.cueSheetUrl !== undefined) {
    updateData.cue_sheet_url = data.cueSheetUrl || null
  }
  if (data.notes !== undefined) {
    updateData.notes = data.notes || null
  }
  if (data.isActive !== undefined) {
    updateData.is_active = data.isActive
  }

  const typedUpdateData: RouteUpdate = updateData

  const { error } = await getSupabaseAdmin()
    .from('routes')
    .update(typedUpdateData)
    .eq('id', routeId)

  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'updateRoute', userMessage: slugConflictMessage(error) },
      'Failed to update route'
    )
  }

  // A changed RWGPS reference means the stored map geometry may be stale.
  if (data.rwgpsUrl !== undefined) {
    scheduleRouteGeometryRefresh(routeId)
  }

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/routes')
  revalidatePath(`/admin/routes/${routeId}`)

  // Fetch route to get chapter, slug, and name for cache tag revalidation and audit log
  const { data: route } = await getSupabaseAdmin()
    .from('routes')
    .select('name, chapter_id, slug')
    .eq('id', routeId)
    .single()

  if (route) {
    const typedRoute = route as RouteWithChapterId & { slug: string }
    await revalidateRoutesTags(typedRoute.chapter_id, typedRoute.slug)
  }

  const updatedRouteName = data.name || (route as { name: string } | null)?.name || routeId

  await logAuditEvent({
    adminId: admin.id,
    action: 'update',
    entityType: 'route',
    entityId: routeId,
    description: `Updated route: ${updatedRouteName}`,
  })

  return { success: true }
}

export async function deleteRoute(routeId: string): Promise<ActionResult> {
  const admin = await requireAdmin()

  // Fetch route to get chapter info and name before deleting
  const { data: route } = await getSupabaseAdmin()
    .from('routes')
    .select('name, chapter_id')
    .eq('id', routeId)
    .single()

  // Check if route is used by any events
  const { data: events } = await getSupabaseAdmin()
    .from('events')
    .select('id')
    .eq('route_id', routeId)
    .limit(1)

  if (events && events.length > 0) {
    return {
      success: false,
      error: 'Cannot delete route that is used by events. Mark it as inactive instead.',
    }
  }

  const { error } = await getSupabaseAdmin().from('routes').delete().eq('id', routeId)

  if (error) {
    return handleSupabaseError(error, { operation: 'deleteRoute' }, 'Failed to delete route')
  }

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/routes')

  // Revalidate cache tags for routes pages
  if (route) {
    const typedRoute = route as RouteWithChapterId
    await revalidateRoutesTags(typedRoute.chapter_id)
  }

  await logAuditEvent({
    adminId: admin.id,
    action: 'delete',
    entityType: 'route',
    entityId: routeId,
    description: `Deleted route: ${(route as { name: string } | null)?.name || routeId}`,
  })

  return createActionResult()
}

export async function toggleRouteActive(routeId: string, isActive: boolean): Promise<ActionResult> {
  const admin = await requireAdmin()

  const updateData: RouteUpdate = { is_active: isActive }
  const { error } = await getSupabaseAdmin().from('routes').update(updateData).eq('id', routeId)

  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'toggleRouteActive' },
      'Failed to update route status'
    )
  }

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/routes')

  // Fetch route to get chapter, slug, and name for cache tag revalidation and audit log
  const { data: route } = await getSupabaseAdmin()
    .from('routes')
    .select('name, chapter_id, slug')
    .eq('id', routeId)
    .single()

  if (route) {
    const typedRoute = route as RouteWithChapterId & { slug: string }
    await revalidateRoutesTags(typedRoute.chapter_id, typedRoute.slug)
  }

  const routeName = (route as { name: string } | null)?.name || routeId

  await logAuditEvent({
    adminId: admin.id,
    action: 'update',
    entityType: 'route',
    entityId: routeId,
    description: `Set route ${isActive ? 'active' : 'inactive'}: ${routeName}`,
  })

  return createActionResult()
}

export interface MergeRoutesData {
  targetRouteId: string // Route to keep
  sourceRouteIds: string[] // All routes being merged (including target)
  routeData: RouteData // Updated route properties
}

export async function mergeRoutes(data: MergeRoutesData): Promise<MergeResult> {
  const admin = await requireAdmin()

  const { targetRouteId, sourceRouteIds, routeData } = data

  // Validate we have at least 2 routes to merge
  if (sourceRouteIds.length < 2) {
    return { success: false, error: 'At least 2 routes are required to merge' }
  }

  // Validate target is in the source list
  if (!sourceRouteIds.includes(targetRouteId)) {
    return { success: false, error: 'Target route must be one of the selected routes' }
  }

  // Routes to delete (all except target)
  const routesToDelete = sourceRouteIds.filter((id) => id !== targetRouteId)

  try {
    // Step 1: Update all events that reference any of the source routes to use target route
    const eventUpdateData: EventUpdate = { route_id: targetRouteId }
    const { data: updatedEvents, error: updateEventsError } = await getSupabaseAdmin()
      .from('events')
      .update(eventUpdateData)
      .in('route_id', routesToDelete)
      .select('id')

    if (updateEventsError) {
      return handleSupabaseError(
        updateEventsError,
        { operation: 'mergeRoutes.updateEvents' },
        'Failed to update events'
      )
    }

    const updatedEventsCount = updatedEvents?.length || 0

    // Step 2: Delete the other routes first (to free up slug if needed)
    const { error: deleteError } = await getSupabaseAdmin()
      .from('routes')
      .delete()
      .in('id', routesToDelete)

    if (deleteError) {
      return handleSupabaseError(
        deleteError,
        { operation: 'mergeRoutes.deleteRoutes' },
        'Failed to delete old routes'
      )
    }

    // Step 3: Update the target route with new properties
    const rwgpsRefs = extractRwgpsRefs(routeData.rwgpsUrl)

    const routeUpdateData: RouteUpdate = {
      name: routeData.name.trim(),
      slug: routeData.slug,
      chapter_id: routeData.chapterId || null,
      distance_km: normaliseDistanceKm(routeData.distanceKm),
      collection: routeData.collection || null,
      description: routeData.description || null,
      rwgps_id: rwgpsRefs.rwgpsId,
      rwgps_collection_id: rwgpsRefs.rwgpsCollectionId,
      cue_sheet_url: routeData.cueSheetUrl || null,
      notes: routeData.notes || null,
      is_active: routeData.isActive ?? true,
    }

    const { error: updateRouteError } = await getSupabaseAdmin()
      .from('routes')
      .update(routeUpdateData)
      .eq('id', targetRouteId)

    if (updateRouteError) {
      return handleSupabaseError(
        updateRouteError,
        {
          operation: 'mergeRoutes.updateRoute',
          userMessage: slugConflictMessage(updateRouteError),
        },
        'Failed to update merged route'
      )
    }

    // The merge rewrites the target's RWGPS reference.
    scheduleRouteGeometryRefresh(targetRouteId)

    revalidatePath('/admin/routes')
    revalidatePath('/admin/events')

    // Merging reassigns events to the target route and rewrites its properties,
    // so the public routes and event caches both need busting.
    await revalidateRoutesTags(routeData.chapterId || null, routeData.slug)

    await logAuditEvent({
      adminId: admin.id,
      action: 'merge',
      entityType: 'route',
      entityId: targetRouteId,
      description: `Merged ${sourceRouteIds.length} routes into: ${routeData.name}`,
    })

    return {
      success: true,
      updatedEventsCount,
      deletedRoutesCount: routesToDelete.length,
    }
  } catch (err) {
    return handleActionError(
      err,
      { operation: 'mergeRoutes' },
      'An unexpected error occurred while merging routes'
    )
  }
}

export async function getRouteEventCounts(routeIds: string[]): Promise<Record<string, number>> {
  const { data, error } = await getSupabaseAdmin()
    .from('events')
    .select('route_id')
    .in('route_id', routeIds)

  if (error) {
    logError(error, { operation: 'getRouteEventCounts' })
    return {}
  }

  // Count events per route
  const counts: Record<string, number> = {}
  const typedData = (data as Pick<Event, 'route_id'>[]) || []
  for (const event of typedData) {
    if (event.route_id) {
      counts[event.route_id] = (counts[event.route_id] || 0) + 1
    }
  }

  return counts
}

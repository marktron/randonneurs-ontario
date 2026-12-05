/**
 * Import an event's brevet card controls from its RideWithGPS route.
 *
 * Two callers: the admin "Import from RideWithGPS" action
 * (`importEventControlsFromRwgps` in lib/actions/event-controls.ts), which
 * returns the controls for review and saves nothing, and permanent
 * registration, which saves them straight onto a newly created or taken-over
 * ride (`autoImportEventControls`). Plain module (no `'use server'`) with no
 * admin gate: callers gate it.
 */
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { fetchRwgpsRouteForImport } from '@/lib/rwgps'
import {
  transformControlsForRide,
  START_BEYOND_ROUTE_WARNING,
  START_OFF_TRACK_WARNING,
  type RideStart,
} from '@/lib/controlPoints'
import { buildRouteTrack, checkStoredStart, roundKm } from '@/lib/routeTrack'
import { DEFAULT_CONTROL_RADIUS_M } from '@/lib/brevet-card'
import type { EventControlInsert } from '@/types/queries'

export interface ImportedControl {
  name: string
  distanceKm: number
  lat: number | null
  lng: number | null
  /** POI description from RWGPS, pre-filled into the control's notes. */
  notes: string | null
  /** RWGPS route id of the collection leg this control came from; null on single-route imports. */
  legRwgpsId: string | null
  /** Display heading for the leg (e.g. "Leg 3: CCE 200 - Gravenhurst"); null on single-route imports. */
  legName: string | null
}

export type RwgpsControlsImport =
  | { ok: true; controls: ImportedControl[]; warning?: string }
  | { ok: false; reason: 'event_not_found' | 'no_rwgps_id' }

const UNIQUE_VIOLATION = '23505'

/**
 * The event's controls as the rider will ride them: fetched from the route's
 * RWGPS id, reversed for a reversed ride and rotated around a rider-chosen
 * start. The stored start is re-checked against the current track; when it
 * no longer fits, `warning` says so.
 *
 * Throws when the RWGPS fetch fails, with a user-facing message (e.g. "No
 * control points found in the RWGPS route…").
 */
export async function loadRwgpsControlsForEvent(eventId: string): Promise<RwgpsControlsImport> {
  const { data: event, error: eventError } = await getSupabaseAdmin()
    .from('events')
    .select(
      'id, name, distance_km, direction, start_offset_km, start_lat, start_lng, start_location, routes (rwgps_id)'
    )
    .eq('id', eventId)
    .single()

  if (eventError || !event) {
    return { ok: false, reason: 'event_not_found' }
  }

  const typedEvent = event as {
    id: string
    name: string
    distance_km: number
    direction: string
    start_offset_km: number | null
    start_lat: number | null
    start_lng: number | null
    start_location: string | null
    routes: { rwgps_id: string | null } | null
  }

  const rwgpsId = typedEvent.routes?.rwgps_id
  if (!rwgpsId) {
    return { ok: false, reason: 'no_rwgps_id' }
  }

  const { controls: parsed, totalKm: rwgpsKm, points } = await fetchRwgpsRouteForImport(rwgpsId)

  const posted: ImportedControl[] = parsed.map((c) => ({
    name: c.name,
    distanceKm: parseFloat(c.distance),
    lat: c.lat,
    lng: c.lng,
    notes: c.notes,
    legRwgpsId: null,
    legName: null,
  }))

  // The RWGPS track length is the route's real length. When RWGPS omits it,
  // fall back to the furthest thing we know about.
  const totalKm = roundKm(
    rwgpsKm > 0 ? rwgpsKm : Math.max(typedEvent.distance_km, ...posted.map((c) => c.distanceKm))
  )

  // The rider chose their start against the track as it was at registration.
  // Re-check it against the track as it is now.
  let start: RideStart | null = null
  let warning: string | undefined
  if (
    typedEvent.start_offset_km != null &&
    typedEvent.start_lat != null &&
    typedEvent.start_lng != null
  ) {
    const stored = {
      offsetKm: Number(typedEvent.start_offset_km),
      lat: typedEvent.start_lat,
      lng: typedEvent.start_lng,
    }
    const track = buildRouteTrack(points, totalKm)
    const status = track
      ? checkStoredStart(track, stored)
      : stored.offsetKm > totalKm - 0.1
        ? 'beyond_route'
        : 'ok'
    if (status === 'beyond_route') {
      warning = START_BEYOND_ROUTE_WARNING
    } else {
      start = { ...stored, name: typedEvent.start_location?.trim() || 'Start' }
      if (status === 'off_track') warning = START_OFF_TRACK_WARNING
    }
  }

  const controls = transformControlsForRide(posted, {
    direction: typedEvent.direction === 'reversed' ? 'reversed' : 'as_posted',
    totalKm,
    start,
  })

  return { ok: true, controls, ...(warning ? { warning } : {}) }
}

/**
 * New `event_controls` rows for single-route controls, shaped as
 * `saveEventControls` shapes new rows: in distance order, positions from 1,
 * the default check-in radius. Every row carries the same keys.
 */
function toControlRows(eventId: string, controls: ImportedControl[]): EventControlInsert[] {
  return [...controls]
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .map((control, i) => ({
      event_id: eventId,
      position: i + 1,
      name: control.name.trim(),
      distance_km: control.distanceKm,
      lat: control.lat,
      lng: control.lng,
      radius_m: DEFAULT_CONTROL_RADIUS_M,
      notes: control.notes?.trim() || null,
      leg_rwgps_id: null,
      leg_name: null,
    }))
}

export type AutoImportOutcome = 'saved' | 'skipped' | 'failed'

/** How long registration waits for the import before carrying on without it. */
export const AUTO_IMPORT_TIMEOUT_MS = 8000
const AUTO_IMPORT_OPERATION = 'autoImportEventControls'

/**
 * Import the event's controls from RideWithGPS and save them, so a new
 * permanent ride's brevet card (digital and printed) is ready without an
 * admin. Best effort: never throws.
 *
 * - Writes only when the event has no controls, so it never overwrites an
 *   admin's edits or controls with check-ins.
 * - Skips quietly when the route has no RWGPS id (collection routes stay
 *   manual).
 * - Logs and gives up on an RWGPS or database failure; the admin can still
 *   import by hand.
 * - Saves even when the stored start no longer fits the track, and logs the
 *   warning the admin import would have shown.
 * - Stops waiting after `timeoutMs`, because the RWGPS fetch has no timeout
 *   of its own and registration awaits this. An import that finishes later
 *   may still save its controls.
 */
export async function autoImportEventControls(
  eventId: string,
  timeoutMs: number = AUTO_IMPORT_TIMEOUT_MS
): Promise<AutoImportOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs)
  })
  try {
    const outcome = await Promise.race([importAndSave(eventId), timedOut])
    if (outcome !== 'timeout') return outcome
    logError(new Error(`Control import took longer than ${timeoutMs} ms`), {
      operation: AUTO_IMPORT_OPERATION,
      context: { eventId, step: 'timeout' },
    })
    return 'failed'
  } finally {
    clearTimeout(timer)
  }
}

async function importAndSave(eventId: string): Promise<AutoImportOutcome> {
  const operation = AUTO_IMPORT_OPERATION
  try {
    const supabase = getSupabaseAdmin()

    const { count, error: countError } = await supabase
      .from('event_controls')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
    if (countError || count == null) {
      logError(countError ?? new Error('No control count returned'), {
        operation,
        context: { eventId, step: 'countExisting' },
      })
      return 'failed'
    }
    if (count > 0) return 'skipped'

    const imported = await loadRwgpsControlsForEvent(eventId)
    if (!imported.ok) {
      if (imported.reason === 'no_rwgps_id') return 'skipped'
      logError(new Error('Event not found'), { operation, context: { eventId } })
      return 'failed'
    }
    if (imported.warning) {
      logError(new Error(imported.warning), {
        operation,
        context: { eventId, step: 'startCheck' },
      })
    }
    if (imported.controls.length === 0) {
      logError(new Error('RideWithGPS returned no controls'), { operation, context: { eventId } })
      return 'failed'
    }

    const { error: insertError } = await supabase
      .from('event_controls')
      .insert(toControlRows(eventId, imported.controls))
    if (insertError) {
      // Someone else saved controls for this event between our count and
      // insert (UNIQUE (event_id, position)): theirs stand.
      if (insertError.code === UNIQUE_VIOLATION) return 'skipped'
      logError(insertError, {
        operation,
        context: { eventId, step: 'insert', supabaseCode: insertError.code },
      })
      return 'failed'
    }
    return 'saved'
  } catch (error) {
    logError(error, { operation, context: { eventId } })
    return 'failed'
  }
}

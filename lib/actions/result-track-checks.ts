'use server'

import { getSupabaseAdmin } from '@/lib/supabase-server'
import { requireAdmin } from '@/lib/auth/get-admin'
import { handleSupabaseError, createActionResult } from '@/lib/errors'
import { checkResultTrack } from '@/lib/finish-validator/check-result'
import {
  eventChangedSince,
  toResultTrackCheck,
  type EventNow,
  type ResultTrackCheck,
  type ResultTrackCheckRow,
} from '@/lib/finish-validator/track-check'
import { resolveRiderStart, type PreRideStart } from '@/lib/brevet-card'
import { sourceRefFor } from '@/lib/route-geometry'
import type { ActionResult } from '@/types/actions'

const CHECK_COLUMNS =
  'result_id, verdict, summary, elapsed_minutes, report, source, track_ref, route_source, validator_version, checked_at'

interface EventBasisRow {
  event_date: string
  start_time: string | null
  routes: { rwgps_id: string | null; rwgps_collection_id: string | null } | null
}

/**
 * The event as it stands now, per rider, for `eventChangedSince`: the start
 * of each rider's clock (their approved pre-ride start when they have one),
 * the saved controls and the route. Database only, nothing is fetched.
 * Null when it cannot be read; the checks are then shown as they are.
 */
async function loadEventNow(eventId: string): Promise<((riderId: string) => EventNow) | null> {
  const supabase = getSupabaseAdmin()
  const [event, registrations, controls] = await Promise.all([
    supabase
      .from('events')
      .select('event_date, start_time, routes (rwgps_id, rwgps_collection_id)')
      .eq('id', eventId)
      .single(),
    supabase
      .from('registrations')
      .select('rider_id, pre_ride_date, pre_ride_start_time')
      .eq('event_id', eventId)
      .not('pre_ride_date', 'is', null),
    supabase.from('event_controls').select('created_at, updated_at').eq('event_id', eventId),
  ])
  if (event.error || !event.data || registrations.error || controls.error) return null

  const eventRow = event.data as unknown as EventBasisRow
  const preRides = new Map<string, PreRideStart>()
  for (const reg of (registrations.data ?? []) as unknown as (PreRideStart & {
    rider_id: string
  })[]) {
    preRides.set(reg.rider_id, reg)
  }
  const controlRows = (controls.data ?? []) as { created_at: string; updated_at: string }[]
  let controlsChangedAt: string | null = null
  let latest = -Infinity
  for (const row of controlRows) {
    for (const stamp of [row.created_at, row.updated_at]) {
      const ms = stamp ? new Date(stamp).getTime() : NaN
      if (Number.isFinite(ms) && ms > latest) {
        latest = ms
        controlsChangedAt = stamp
      }
    }
  }
  const routeRef = eventRow.routes ? sourceRefFor(eventRow.routes) : null

  return (riderId: string) => {
    // The same rule as the check itself (`loadRideSpecForEvent`): an approved
    // pre-ride start replaces the event's. An event with no start time has no clock.
    const preRide = preRides.get(riderId)
    const start =
      preRide || eventRow.start_time
        ? resolveRiderStart(
            eventRow,
            preRide ?? { pre_ride_date: null, pre_ride_start_time: null }
          ).getTime()
        : NaN
    return {
      startAt: Number.isFinite(start) ? start : null,
      savedControls: controlRows.length,
      controlsChangedAt,
      routeRef,
    }
  }
}

/**
 * The stored track checks of an event's results, keyed by result id. Results
 * that were never checked are absent. Each check says whether the event has
 * changed since it ran (`eventChanged`). See docs/finish-validator.md.
 */
export async function getEventTrackChecksForAdmin(
  eventId: string
): Promise<ActionResult<Record<string, ResultTrackCheck>>> {
  await requireAdmin()
  const supabase = getSupabaseAdmin()

  const { data: results, error: resultsError } = await supabase
    .from('results')
    .select('id, rider_id')
    .eq('event_id', eventId)
  if (resultsError) {
    return handleSupabaseError(
      resultsError,
      { operation: 'getEventTrackChecksForAdmin.results', context: { eventId } },
      'Failed to load track checks'
    )
  }
  const resultRows = (results ?? []) as { id: string; rider_id: string }[]
  const resultIds = resultRows.map((r) => r.id)
  // Avoid an empty `.in()` filter.
  if (resultIds.length === 0) return createActionResult({})

  const { data: rows, error } = await supabase
    .from('result_track_checks')
    .select(CHECK_COLUMNS)
    .in('result_id', resultIds)
  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'getEventTrackChecksForAdmin.checks', context: { eventId } },
      'Failed to load track checks'
    )
  }

  const checkRows = (rows ?? []) as unknown as ResultTrackCheckRow[]
  // Only read the event when there is a check to compare it with.
  const eventNow = checkRows.length > 0 ? await loadEventNow(eventId) : null
  const riderOf = new Map(resultRows.map((r) => [r.id, r.rider_id]))

  const checks: Record<string, ResultTrackCheck> = {}
  for (const row of checkRows) {
    const check = toResultTrackCheck(row)
    checks[row.result_id] = eventNow
      ? {
          ...check,
          eventChanged: eventChangedSince(check, eventNow(riderOf.get(row.result_id) ?? '')),
        }
      : check
  }
  return createActionResult(checks)
}

/**
 * Run the track check for one result again and return what was stored.
 * `data` is null when the result no longer has a track (its old check is
 * removed). The check is advice only: it never changes the result, so it is
 * allowed on a submitted event and writes no audit entry.
 */
export async function recheckResultTrack(
  resultId: string
): Promise<ActionResult<ResultTrackCheck | null>> {
  await requireAdmin()
  if (!resultId) return { success: false, error: 'Result not found' }

  const outcome = await checkResultTrack(resultId)
  if (outcome.ok) return createActionResult<ResultTrackCheck | null>(outcome.check)
  if (outcome.reason === 'no_track') return createActionResult<ResultTrackCheck | null>(null)
  return { success: false, error: outcome.message }
}

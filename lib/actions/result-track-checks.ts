'use server'

import { getSupabaseAdmin } from '@/lib/supabase-server'
import { requireAdmin } from '@/lib/auth/get-admin'
import { handleSupabaseError, createActionResult } from '@/lib/errors'
import { checkResultTrack } from '@/lib/finish-validator/check-result'
import {
  toResultTrackCheck,
  type ResultTrackCheck,
  type ResultTrackCheckRow,
} from '@/lib/finish-validator/track-check'
import type { ActionResult } from '@/types/actions'

const CHECK_COLUMNS =
  'result_id, verdict, summary, elapsed_minutes, report, source, track_ref, route_source, validator_version, checked_at'

/**
 * The stored track checks of an event's results, keyed by result id. Results
 * that were never checked are absent. See docs/finish-validator.md.
 */
export async function getEventTrackChecksForAdmin(
  eventId: string
): Promise<ActionResult<Record<string, ResultTrackCheck>>> {
  await requireAdmin()
  const supabase = getSupabaseAdmin()

  const { data: results, error: resultsError } = await supabase
    .from('results')
    .select('id')
    .eq('event_id', eventId)
  if (resultsError) {
    return handleSupabaseError(
      resultsError,
      { operation: 'getEventTrackChecksForAdmin.results', context: { eventId } },
      'Failed to load track checks'
    )
  }
  const resultIds = ((results ?? []) as { id: string }[]).map((r) => r.id)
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

  const checks: Record<string, ResultTrackCheck> = {}
  for (const row of (rows ?? []) as unknown as ResultTrackCheckRow[]) {
    checks[row.result_id] = toResultTrackCheck(row)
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

'use server'

/**
 * Admin actions for rides a member finished with another club
 * (`external_results`). Full admins only, like the rider page they sit on.
 * Rows are written as approved. See docs/external-results.md.
 */
import { revalidatePath, revalidateTag } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { requireAdmin } from '@/lib/auth/get-admin'
import { isFullAdmin } from '@/lib/auth/roles'
import { logAuditEvent } from '@/lib/audit-log'
import { handleSupabaseError, createActionResult, logError } from '@/lib/errors'
import { torontoDateString } from '@/lib/brmTimes'
import type { ActionResult } from '@/types/actions'
import {
  validateExternalResult,
  type ExternalResultColumns,
  type ExternalResultInput,
} from '@/lib/external-results/types'
import {
  parseRusaResults,
  rusaResultsUrl,
  RUSA_ORGANIZER,
  type RusaRide,
} from '@/lib/external-results/rusa'

const NOT_ALLOWED = 'Only admins can change rides with other clubs'
const DUPLICATE = 'This rider already has a ride with that certificate number from that club'

type Rider = { id: string; slug: string; first_name: string; last_name: string }

async function requireFullAdmin() {
  const admin = await requireAdmin()
  return isFullAdmin(admin.role) ? admin : null
}

async function findRider(riderId: string): Promise<Rider | null> {
  const { data } = await getSupabaseAdmin()
    .from('riders')
    .select('id, slug, first_name, last_name')
    .eq('id', riderId)
    .maybeSingle()
  return data
}

/**
 * The rider page caches per rider. `revalidateResultsTags` takes an event id,
 * which these rows do not have, so the rider's tag is busted directly.
 */
function revalidateRider(rider: Rider) {
  revalidateTag(`rider-${rider.slug}`, { expire: 0 })
  revalidatePath(`/admin/riders/${rider.id}`)
}

function riderName(rider: Rider): string {
  return `${rider.first_name} ${rider.last_name}`.trim()
}

function describeRide(row: ExternalResultColumns): string {
  return `${row.event_name} (${row.organizer}, ${row.ride_date}, ${row.distance_km} km)`
}

export async function createExternalResult(
  riderId: string,
  input: ExternalResultInput
): Promise<ActionResult> {
  const admin = await requireFullAdmin()
  if (!admin) return { success: false, error: NOT_ALLOWED }

  const checked = validateExternalResult(input, torontoDateString(new Date()))
  if (!checked.ok) return { success: false, error: checked.error }

  const rider = await findRider(riderId)
  if (!rider) return { success: false, error: 'Rider not found' }

  const now = new Date().toISOString()
  const { error } = await getSupabaseAdmin()
    .from('external_results')
    .insert({
      ...checked.value,
      rider_id: rider.id,
      source_url: null,
      status: 'approved',
      reviewed_by: admin.id,
      reviewed_at: now,
      created_by: admin.id,
    })
  if (error) {
    return handleSupabaseError(
      error,
      {
        operation: 'createExternalResult',
        userMessage: error.code === '23505' ? DUPLICATE : undefined,
      },
      'Failed to add the ride'
    )
  }

  revalidateRider(rider)
  await logAuditEvent({
    adminId: admin.id,
    action: 'create',
    entityType: 'rider',
    entityId: rider.id,
    description: `Added out-of-club ride for ${riderName(rider)}: ${describeRide(checked.value)}`,
  })
  return createActionResult()
}

export async function updateExternalResult(
  id: string,
  input: ExternalResultInput
): Promise<ActionResult> {
  const admin = await requireFullAdmin()
  if (!admin) return { success: false, error: NOT_ALLOWED }

  const checked = validateExternalResult(input, torontoDateString(new Date()))
  if (!checked.ok) return { success: false, error: checked.error }

  const { data: updated, error } = await getSupabaseAdmin()
    .from('external_results')
    .update(checked.value)
    .eq('id', id)
    .select('rider_id')
    .maybeSingle()
  if (error) {
    return handleSupabaseError(
      error,
      {
        operation: 'updateExternalResult',
        userMessage: error.code === '23505' ? DUPLICATE : undefined,
      },
      'Failed to update the ride'
    )
  }
  if (!updated) return { success: false, error: 'Ride not found' }

  const rider = await findRider(updated.rider_id)
  if (rider) {
    revalidateRider(rider)
    await logAuditEvent({
      adminId: admin.id,
      action: 'update',
      entityType: 'rider',
      entityId: rider.id,
      description: `Updated out-of-club ride for ${riderName(rider)}: ${describeRide(checked.value)}`,
    })
  }
  return createActionResult()
}

export async function deleteExternalResult(id: string): Promise<ActionResult> {
  const admin = await requireFullAdmin()
  if (!admin) return { success: false, error: NOT_ALLOWED }

  const { data: deleted, error } = await getSupabaseAdmin()
    .from('external_results')
    .delete()
    .eq('id', id)
    .select('rider_id, event_name, organizer, ride_date, distance_km')
    .maybeSingle()
  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'deleteExternalResult' },
      'Failed to delete the ride'
    )
  }
  if (!deleted) return { success: false, error: 'Ride not found' }

  const rider = await findRider(deleted.rider_id)
  if (rider) {
    revalidateRider(rider)
    await logAuditEvent({
      adminId: admin.id,
      action: 'delete',
      entityType: 'rider',
      entityId: rider.id,
      description: `Deleted out-of-club ride for ${riderName(rider)}: ${deleted.event_name} (${deleted.organizer}, ${deleted.ride_date}, ${deleted.distance_km} km)`,
    })
  }
  return createActionResult()
}

export interface RusaImportPreview {
  /** The canonical URL that was fetched; passed back when saving. */
  sourceUrl: string
  /** The member name on RUSA's page, to check against the rider. */
  memberName: string | null
  rides: Array<
    RusaRide & {
      alreadyImported: boolean
      /**
       * The rider has a club result on this date. RUSA lists rides it did not
       * run, such as Paris-Brest-Paris, which the club records too; importing
       * one would count it twice.
       */
      inClubResults: boolean
    }
  >
}

const MAX_PAGE_BYTES = 2_000_000

/**
 * Fetch a RUSA member results page and return its rides for review. Nothing
 * is saved. The request goes to a URL rebuilt from the member id, so a pasted
 * link cannot point this server anywhere else, and redirects are refused.
 */
export async function previewRusaImport(
  riderId: string,
  pastedUrl: string
): Promise<ActionResult<RusaImportPreview>> {
  const admin = await requireFullAdmin()
  if (!admin) return { success: false, error: NOT_ALLOWED }

  const sourceUrl = rusaResultsUrl(pastedUrl)
  if (!sourceUrl) {
    return {
      success: false,
      error:
        'Paste a RUSA member results link, like https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=1234',
    }
  }

  let html: string
  try {
    const response = await fetch(sourceUrl, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; results-import)', Accept: 'text/html' },
    })
    if (!response.ok) {
      return { success: false, error: `RUSA answered ${response.status}. Try again later.` }
    }
    html = await response.text()
  } catch (error) {
    logError(error, { operation: 'previewRusaImport', skipSentry: true })
    return { success: false, error: 'Could not reach rusa.org. Try again later.' }
  }
  if (html.length > MAX_PAGE_BYTES) {
    return { success: false, error: 'The RUSA page is larger than expected' }
  }

  const page = parseRusaResults(html)
  if (page.rides.length === 0) {
    return { success: false, error: 'No results found on that RUSA page' }
  }

  const { data: existing, error } = await getSupabaseAdmin()
    .from('external_results')
    .select('homologation_number')
    .eq('rider_id', riderId)
    // Case-insensitive, like the match the save makes (and the unique index):
    // a ride typed in by hand as 'randonneurs usa' is still the same ride.
    .ilike('organizer', RUSA_ORGANIZER)
    .not('homologation_number', 'is', null)
  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'previewRusaImport' },
      'Failed to read existing rides'
    )
  }
  const known = new Set((existing ?? []).map((r) => (r.homologation_number ?? '').toLowerCase()))

  const { data: clubResults, error: clubError } = await getSupabaseAdmin()
    .from('results')
    .select('events!inner ( event_date )')
    .eq('rider_id', riderId)
    .neq('status', 'dns')
  if (clubError) {
    return handleSupabaseError(
      clubError,
      { operation: 'previewRusaImport.clubResults' },
      'Failed to read existing rides'
    )
  }
  const clubDates = new Set((clubResults ?? []).map((r) => r.events.event_date))

  return createActionResult({
    sourceUrl,
    memberName: page.memberName,
    rides: page.rides.map((ride) => ({
      ...ride,
      alreadyImported:
        !!ride.homologationNumber && known.has(ride.homologationNumber.toLowerCase()),
      inClubResults: !!ride.date && clubDates.has(ride.date),
    })),
  })
}

export interface ImportSummary {
  added: number
  updated: number
}

/**
 * Save reviewed rides from an import. A ride whose certificate number this
 * rider already has from the same club (ignoring case) is updated; the rest
 * are inserted. All rows are checked first and then saved in one transaction,
 * so a bad row or a failure part way saves nothing.
 */
export async function importExternalResults(
  riderId: string,
  pastedUrl: string,
  rides: ExternalResultInput[]
): Promise<ActionResult<ImportSummary>> {
  const admin = await requireFullAdmin()
  if (!admin) return { success: false, error: NOT_ALLOWED }

  const sourceUrl = rusaResultsUrl(pastedUrl)
  if (!sourceUrl) return { success: false, error: 'The import link is not a RUSA results link' }
  if (rides.length === 0) return { success: false, error: 'Choose at least one ride' }
  if (rides.length > 500) return { success: false, error: 'Too many rides in one import' }

  const today = torontoDateString(new Date())
  const rows: ExternalResultColumns[] = []
  for (const [index, ride] of rides.entries()) {
    const checked = validateExternalResult(ride, today)
    if (!checked.ok) {
      const label = ride.eventName?.trim() || ride.rideDate || `row ${index + 1}`
      return { success: false, error: `${label}: ${checked.error}` }
    }
    rows.push(checked.value)
  }

  const keyOf = (row: Pick<ExternalResultColumns, 'organizer' | 'homologation_number'>) =>
    row.homologation_number
      ? `${row.organizer.toLowerCase()}|${row.homologation_number.toLowerCase()}`
      : null
  const seen = new Set<string>()
  for (const row of rows) {
    const key = keyOf(row)
    if (!key) continue
    if (seen.has(key)) {
      return { success: false, error: `Certificate ${row.homologation_number} appears twice` }
    }
    seen.add(key)
  }

  const rider = await findRider(riderId)
  if (!rider) return { success: false, error: 'Rider not found' }

  // One transaction in the database (import_external_results): either every
  // ride is saved or none is. A retry after a failure therefore cannot
  // duplicate the rides that have no certificate number to match on.
  const { data, error } = await getSupabaseAdmin().rpc('import_external_results', {
    p_rider_id: rider.id,
    p_admin_id: admin.id,
    p_source_url: sourceUrl,
    p_rows: rows,
  })
  const summary = data?.[0]
  if (error || !summary) {
    return handleSupabaseError(
      error,
      {
        operation: 'importExternalResults',
        userMessage: 'Import failed. Nothing was saved, so it is safe to run it again.',
      },
      'Import failed. Nothing was saved, so it is safe to run it again.'
    )
  }

  revalidateRider(rider)
  await logAuditEvent({
    adminId: admin.id,
    action: 'create',
    entityType: 'rider',
    entityId: rider.id,
    description: `Imported out-of-club rides for ${riderName(rider)} from ${sourceUrl}: ${summary.added} added, ${summary.updated} updated`,
  })
  return createActionResult({ added: summary.added, updated: summary.updated })
}

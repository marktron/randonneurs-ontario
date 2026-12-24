'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { requireAdmin } from '@/lib/auth/get-admin'
import { logAuditEvent } from '@/lib/audit-log'
import { handleSupabaseError, createActionResult, logError } from '@/lib/errors'
import { revalidateResultsTags } from '@/lib/revalidate-results'
import type { ActionResult } from '@/types/actions'
import { seasonOfEventDate } from '@/lib/season'
import { getMembershipForRider, isTrialUsed } from '@/lib/memberships/service'
import { assertEventMutable } from '@/lib/actions/event-mutability'
import type {
  RegistrationInsert,
  ResultInsert,
  ResultUpdate,
  ResultWithEventId,
} from '@/types/queries'

export type ResultStatus = 'pending' | 'finished' | 'dnf' | 'dns' | 'otl' | 'dq'

/**
 * Value for `results.organizer_edited_at` when an organizer writes a row.
 *
 * A stamped row belongs to the organizer: the rider's result link can no
 * longer change it (`submitRiderResult`). A row left or put back at `pending`
 * is not a ruling, so it carries no stamp and the rider can still submit.
 */
function organizerStamp(status: ResultStatus | null | undefined): string | null {
  return status && status !== 'pending' ? new Date().toISOString() : null
}

export interface CreateResultData {
  eventId: string
  riderId: string
  finishTime?: string | null
  status: ResultStatus
  teamName?: string | null
  note?: string | null
  season: number
  distanceKm: number
}

export interface UpdateResultData {
  finishTime?: string | null
  status?: ResultStatus
  teamName?: string | null
  note?: string | null
  distanceKm?: number
}

export async function createResult(data: CreateResultData): Promise<ActionResult> {
  const admin = await requireAdmin()

  const { eventId, riderId, finishTime, status, teamName, note, season, distanceKm } = data

  // Results on a submitted event are homologated and frozen.
  const mutable = await assertEventMutable(eventId)
  if (!mutable.ok) {
    return { success: false, error: mutable.error }
  }

  // Check if result already exists for this rider/event
  const { data: existing } = await getSupabaseAdmin()
    .from('results')
    .select('id')
    .eq('event_id', eventId)
    .eq('rider_id', riderId)
    .single()

  if (existing) {
    return { success: false, error: 'A result already exists for this rider in this event' }
  }

  const insertData: ResultInsert = {
    event_id: eventId,
    rider_id: riderId,
    finish_time: finishTime || null,
    status,
    team_name: teamName || null,
    note: note || null,
    season,
    distance_km: distanceKm,
    organizer_edited_at: organizerStamp(status),
  }

  const { error } = await getSupabaseAdmin().from('results').insert(insertData)

  if (error) {
    return handleSupabaseError(error, { operation: 'createResult' }, 'Failed to create result')
  }

  revalidatePath(`/admin/events/${eventId}`)

  // Revalidate public results pages
  await revalidateResultsTags(eventId)

  // Look up names for audit log
  const [{ data: eventData }, { data: riderData }] = await Promise.all([
    getSupabaseAdmin().from('events').select('name').eq('id', eventId).single(),
    getSupabaseAdmin().from('riders').select('first_name, last_name').eq('id', riderId).single(),
  ])
  const eventName = (eventData as { name: string } | null)?.name || eventId
  const riderName = riderData
    ? `${(riderData as { first_name: string; last_name: string }).first_name} ${(riderData as { first_name: string; last_name: string }).last_name}`
    : riderId

  await logAuditEvent({
    adminId: admin.id,
    action: 'create',
    entityType: 'result',
    entityId: eventId,
    description: `Created result for ${eventName}: ${riderName}, status ${status}`,
  })

  return createActionResult()
}

export interface AddRegistrationData {
  eventId: string
  riderId: string
}

export type AdminMembershipStatus = 'valid' | 'none' | 'trial-used' | 'check-failed'

/** Statuses an existing registration row can be revived from. */
const REVIVABLE_REGISTRATION_STATUSES = ['cancelled', 'incomplete: membership']

/**
 * Resolve what status an admin-written registration row should get.
 *
 * Admin "Add rider" and "Restore" bypass the rider-facing form, so nothing
 * has checked membership yet. This mirrors `finalizeRegistration`
 * (lib/actions/registration/finalize.ts): no membership on file, or a Trial
 * Member who already used their trial, both land on
 * 'incomplete: membership' rather than 'registered' — otherwise the rider
 * would silently appear on start lists/cards without a valid membership. A
 * CCN failure also degrades to incomplete so a bad API call never blocks the
 * admin from adding the rider; the "Missing membership" badge lets them
 * re-check later via `revalidateMembership`.
 */
async function resolveAdminRegistrationStatus(
  riderId: string,
  eventId: string
): Promise<{
  status: 'registered' | 'incomplete: membership'
  membershipStatus: AdminMembershipStatus
}> {
  const [{ data: riderData }, { data: eventData }] = await Promise.all([
    getSupabaseAdmin().from('riders').select('first_name, last_name').eq('id', riderId).single(),
    getSupabaseAdmin()
      .from('events')
      .select('chapter_id, season, event_date')
      .eq('id', eventId)
      .single(),
  ])
  const rider = riderData as { first_name: string; last_name: string } | null
  const event = eventData as {
    chapter_id: string | null
    season: number | null
    event_date: string
  } | null

  if (!rider) {
    logError(new Error('Rider not found for admin registration status check'), {
      operation: 'resolveAdminRegistrationStatus',
      context: { riderId, eventId },
    })
    return { status: 'incomplete: membership', membershipStatus: 'check-failed' }
  }

  try {
    const season = event ? (event.season ?? seasonOfEventDate(event.event_date)) : null
    if (season === null) {
      throw new Error('Event not found for admin registration status check')
    }
    const membership = await getMembershipForRider({
      riderId,
      firstName: rider.first_name,
      lastName: rider.last_name,
      season,
      chapterId: event?.chapter_id ?? undefined,
    })

    if (!membership.found) {
      return { status: 'incomplete: membership', membershipStatus: 'none' }
    }

    if (membership.type === 'Trial Member' && (await isTrialUsed(riderId, season))) {
      return { status: 'incomplete: membership', membershipStatus: 'trial-used' }
    }

    return { status: 'registered', membershipStatus: 'valid' }
  } catch (error) {
    logError(error, {
      operation: 'resolveAdminRegistrationStatus',
      context: { riderId, eventId },
    })
    return { status: 'incomplete: membership', membershipStatus: 'check-failed' }
  }
}

function membershipAuditSuffix(membershipStatus: AdminMembershipStatus): string {
  switch (membershipStatus) {
    case 'none':
      return ' — membership missing'
    case 'trial-used':
      return ' — trial already used'
    case 'check-failed':
      return ' — membership check failed'
    case 'valid':
      return ''
  }
}

/**
 * Flip an existing registration row back to a resolved status.
 *
 * `registrations` has a UNIQUE (event_id, rider_id), so a rider who cancelled
 * already owns the row for that event — re-adding them means updating it, not
 * inserting a second one. The row's notes/team fields are left alone so the
 * restored registration is exactly what the rider originally submitted.
 *
 * Cancellations between 2026-03-18 and 2026-03-27 nulled `management_token`
 * and those rows persist, so regenerate one when it is missing — otherwise the
 * revived registration has no working manage link.
 */
async function reviveRegistrationRow(
  registrationId: string,
  managementToken: string | null,
  status: 'registered' | 'incomplete: membership',
  operation: string,
  failureMessage: string
): Promise<ActionResult<never> | null> {
  const { error } = await getSupabaseAdmin()
    .from('registrations')
    .update({
      status,
      cancelled_at: null,
      ...(managementToken ? {} : { management_token: crypto.randomUUID() }),
    })
    .eq('id', registrationId)

  if (error) {
    // Never carries a `data` payload — safe to widen to any caller's success type.
    return handleSupabaseError(error, { operation }, failureMessage) as ActionResult<never>
  }
  return null
}

export async function addRegistration(
  data: AddRegistrationData
): Promise<ActionResult<{ membershipStatus: AdminMembershipStatus }>> {
  const admin = await requireAdmin()

  const { eventId, riderId } = data

  // Check if registration already exists for this rider/event
  const { data: existing } = await getSupabaseAdmin()
    .from('registrations')
    .select('id, status, management_token')
    .eq('event_id', eventId)
    .eq('rider_id', riderId)
    .single()

  const existingReg = existing as {
    id: string
    status: string | null
    management_token: string | null
  } | null

  // A rider who cancelled (or never cleared membership) keeps their row, so
  // re-adding them has to revive it. Only a live 'registered' row is a true
  // duplicate. Mirrors the rider-facing re-registration path in
  // lib/actions/registration/finalize.ts.
  const revived = Boolean(
    existingReg && REVIVABLE_REGISTRATION_STATUSES.includes(existingReg.status ?? '')
  )

  let membershipStatus: AdminMembershipStatus = 'valid'

  if (existingReg && revived) {
    const resolved = await resolveAdminRegistrationStatus(riderId, eventId)
    membershipStatus = resolved.membershipStatus
    const failure = await reviveRegistrationRow(
      existingReg.id,
      existingReg.management_token,
      resolved.status,
      'addRegistration.revive',
      'Failed to add registration'
    )
    if (failure) return failure
  } else if (existingReg) {
    return { success: false, error: 'This rider is already registered for this event' }
  } else {
    const resolved = await resolveAdminRegistrationStatus(riderId, eventId)
    membershipStatus = resolved.membershipStatus

    const insertData: RegistrationInsert = {
      event_id: eventId,
      rider_id: riderId,
      status: resolved.status,
    }

    const { error } = await getSupabaseAdmin().from('registrations').insert(insertData)

    if (error) {
      return handleSupabaseError(
        error,
        { operation: 'addRegistration' },
        'Failed to add registration'
      )
    }
  }

  revalidatePath(`/admin/events/${eventId}`)

  // Look up names for the audit log (the slug also drives cache invalidation)
  const [{ data: eventData }, { data: riderData }] = await Promise.all([
    getSupabaseAdmin().from('events').select('name, slug').eq('id', eventId).single(),
    getSupabaseAdmin().from('riders').select('first_name, last_name').eq('id', riderId).single(),
  ])
  const typedEventData = eventData as { name: string; slug: string } | null
  const eventName = typedEventData?.name || eventId

  // The public event page (/register/[slug]) is cached and invalidated by tag,
  // so an admin-added registration has to bust the same tags the rider-facing
  // registration flow does (lib/actions/register.ts) — otherwise the new rider
  // is missing from the "Registered" list until the ISR window expires.
  revalidateTag('registrations', { expire: 0 })
  revalidateTag('events', { expire: 0 }) // chapter calendar registration counts
  if (typedEventData?.slug) {
    revalidateTag(`event-${typedEventData.slug}`, { expire: 0 })
    revalidatePath(`/register/${typedEventData.slug}`)
  }
  const riderName = riderData
    ? `${(riderData as { first_name: string; last_name: string }).first_name} ${(riderData as { first_name: string; last_name: string }).last_name}`
    : riderId

  await logAuditEvent({
    adminId: admin.id,
    action: revived ? 'update' : 'create',
    entityType: 'result',
    entityId: eventId,
    description:
      (revived
        ? `Restored registration for ${eventName}: ${riderName}`
        : `Added registration for ${eventName}: ${riderName}`) +
      membershipAuditSuffix(membershipStatus),
  })

  return createActionResult({ membershipStatus })
}

export async function updateResult(
  resultId: string,
  data: UpdateResultData
): Promise<ActionResult> {
  const admin = await requireAdmin()

  // The freeze is per event, so look up which event this result belongs to.
  // The event and rider names feed the audit entry; the update can't change them.
  const { data: target, error: targetError } = await getSupabaseAdmin()
    .from('results')
    .select('event_id, status, events (name), riders (first_name, last_name)')
    .eq('id', resultId)
    .single()
  if (targetError || !target) {
    return { success: false, error: 'Result not found' }
  }
  const typedTarget = target as ResultWithEventId & {
    status: ResultStatus | null
    events: { name: string } | null
    riders: { first_name: string; last_name: string } | null
  }
  const mutable = await assertEventMutable(typedTarget.event_id)
  if (!mutable.ok) {
    return { success: false, error: mutable.error }
  }

  const updateData: ResultUpdate = {
    finish_time: data.finishTime,
    status: data.status,
    team_name: data.teamName,
    note: data.note,
    // An organizer editing a result makes it authoritative: clear the card
    // pre-fill marker so a later rider undo can never revert it.
    prefilled_at: null,
    // ...and the rider's result link can no longer overwrite it. A partial
    // edit (a note, a distance) keeps the stored status, so judge by the
    // status the row ends up with.
    organizer_edited_at: organizerStamp(data.status ?? typedTarget.status),
    ...(data.distanceKm !== undefined && { distance_km: data.distanceKm }),
  }

  const { error } = await getSupabaseAdmin().from('results').update(updateData).eq('id', resultId)

  if (error) {
    return handleSupabaseError(error, { operation: 'updateResult' }, 'Failed to update result')
  }

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/events')
  await revalidateResultsTags(typedTarget.event_id)

  const updateEvent = typedTarget.events
  const updateRider = typedTarget.riders
  const updateDesc = [
    updateEvent ? updateEvent.name : null,
    updateRider ? `${updateRider.first_name} ${updateRider.last_name}` : null,
  ]
    .filter(Boolean)
    .join(', ')

  await logAuditEvent({
    adminId: admin.id,
    action: 'update',
    entityType: 'result',
    entityId: resultId,
    description: `Updated result${updateDesc ? `: ${updateDesc}` : ''}`,
  })

  return createActionResult()
}

/**
 * Update team_name on a registration record (for fleche events).
 * Allows admins to correct team assignments before results are entered.
 */
export async function updateRegistrationTeamName(
  registrationId: string,
  teamName: string | null
): Promise<ActionResult> {
  await requireAdmin()

  const { error } = await getSupabaseAdmin()
    .from('registrations')
    .update({ team_name: teamName })
    .eq('id', registrationId)

  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'updateRegistrationTeamName' },
      'Failed to update team name'
    )
  }

  revalidatePath('/admin/events')
  revalidateTag('registrations', { expire: 0 })

  return createActionResult()
}

export async function adminCancelRegistration(registrationId: string): Promise<ActionResult> {
  const admin = await requireAdmin()

  // Fetch registration with rider and event info for audit log
  const { data: registration, error: fetchError } = await getSupabaseAdmin()
    .from('registrations')
    .select('id, status, event_id, riders (first_name, last_name), events (name, slug)')
    .eq('id', registrationId)
    .single()

  if (fetchError || !registration) {
    return handleSupabaseError(
      fetchError,
      { operation: 'adminCancelRegistration' },
      'Registration not found'
    )
  }

  const reg = registration as {
    id: string
    status: string | null
    event_id: string
    riders: { first_name: string; last_name: string } | null
    events: { name: string; slug: string } | null
  }

  if (reg.status !== 'registered' && reg.status !== 'incomplete: membership') {
    return { success: false, error: 'This registration has already been cancelled' }
  }

  const { error: updateError } = await getSupabaseAdmin()
    .from('registrations')
    .update({
      status: 'cancelled',
      cancelled_at: new Date().toISOString(),
    })
    .eq('id', registrationId)

  if (updateError) {
    return handleSupabaseError(
      updateError,
      { operation: 'adminCancelRegistration' },
      'Failed to cancel registration'
    )
  }

  revalidatePath('/admin/events')
  revalidateTag('registrations', { expire: 0 })
  revalidateTag('events', { expire: 0 })
  if (reg.events?.slug) {
    revalidateTag(`event-${reg.events.slug}`, { expire: 0 })
    revalidatePath(`/register/${reg.events.slug}`)
  }

  const riderName = reg.riders
    ? `${reg.riders.first_name} ${reg.riders.last_name}`
    : 'Unknown rider'
  const eventName = reg.events?.name || reg.event_id

  await logAuditEvent({
    adminId: admin.id,
    action: 'update',
    entityType: 'registration',
    entityId: registrationId,
    description: `Cancelled registration for ${eventName}: ${riderName}`,
  })

  return createActionResult()
}

/**
 * Put a cancelled registration back on the start list.
 *
 * Riders can already un-cancel themselves by simply re-registering (the public
 * flow revives the row), but organizers had no equivalent — the rider still
 * owns the unique (event_id, rider_id) row, so "Add rider" reported them as
 * already registered. This is the organizer-side counterpart to
 * `adminCancelRegistration`.
 */
export async function adminRestoreRegistration(
  registrationId: string
): Promise<ActionResult<{ membershipStatus: AdminMembershipStatus }>> {
  const admin = await requireAdmin()

  const { data: registration, error: fetchError } = await getSupabaseAdmin()
    .from('registrations')
    .select(
      'id, status, event_id, rider_id, management_token, riders (first_name, last_name), events (name, slug)'
    )
    .eq('id', registrationId)
    .single()

  if (fetchError || !registration) {
    return handleSupabaseError(
      fetchError,
      { operation: 'adminRestoreRegistration' },
      'Registration not found'
    )
  }

  const reg = registration as {
    id: string
    status: string | null
    event_id: string
    rider_id: string
    management_token: string | null
    riders: { first_name: string; last_name: string } | null
    events: { name: string; slug: string } | null
  }

  if (reg.status !== 'cancelled') {
    return { success: false, error: 'This registration is not cancelled' }
  }

  const resolved = await resolveAdminRegistrationStatus(reg.rider_id, reg.event_id)

  const failure = await reviveRegistrationRow(
    reg.id,
    reg.management_token,
    resolved.status,
    'adminRestoreRegistration',
    'Failed to restore registration'
  )
  if (failure) return failure

  revalidatePath('/admin/events')
  revalidatePath(`/admin/events/${reg.event_id}`)
  revalidateTag('registrations', { expire: 0 })
  revalidateTag('events', { expire: 0 })
  if (reg.events?.slug) {
    revalidateTag(`event-${reg.events.slug}`, { expire: 0 })
    revalidatePath(`/register/${reg.events.slug}`)
  }

  const riderName = reg.riders
    ? `${reg.riders.first_name} ${reg.riders.last_name}`
    : 'Unknown rider'
  const eventName = reg.events?.name || reg.event_id

  await logAuditEvent({
    adminId: admin.id,
    action: 'update',
    entityType: 'registration',
    entityId: registrationId,
    description:
      `Restored registration for ${eventName}: ${riderName}` +
      membershipAuditSuffix(resolved.membershipStatus),
  })

  return createActionResult({ membershipStatus: resolved.membershipStatus })
}

export async function deleteResult(resultId: string): Promise<ActionResult> {
  const admin = await requireAdmin()

  // Fetch event_id and names before deleting for revalidation and audit log
  const { data: result } = await getSupabaseAdmin()
    .from('results')
    .select('event_id, events (name), riders (first_name, last_name)')
    .eq('id', resultId)
    .single()

  if (!result) {
    return { success: false, error: 'Result not found' }
  }
  const mutable = await assertEventMutable((result as ResultWithEventId).event_id)
  if (!mutable.ok) {
    return { success: false, error: mutable.error }
  }

  const { error } = await getSupabaseAdmin().from('results').delete().eq('id', resultId)

  if (error) {
    return handleSupabaseError(error, { operation: 'deleteResult' }, 'Failed to delete result')
  }

  // Revalidate admin pages (still use revalidatePath for admin routes)
  revalidatePath('/admin/events')

  // Revalidate cache tags for results pages
  if (result) {
    const typedResult = result as ResultWithEventId
    if (typedResult.event_id) {
      await revalidateResultsTags(typedResult.event_id)
    }
  }

  const deleteEvent = (result as { events: { name: string } | null } | null)?.events
  const deleteRider = (
    result as { riders: { first_name: string; last_name: string } | null } | null
  )?.riders
  const deleteDesc = [
    deleteEvent ? deleteEvent.name : null,
    deleteRider ? `${deleteRider.first_name} ${deleteRider.last_name}` : null,
  ]
    .filter(Boolean)
    .join(', ')

  await logAuditEvent({
    adminId: admin.id,
    action: 'delete',
    entityType: 'result',
    entityId: resultId,
    description: `Deleted result${deleteDesc ? `: ${deleteDesc}` : ''}`,
  })

  return createActionResult()
}

export async function createBulkResults(
  eventId: string,
  results: Array<{
    riderId: string
    finishTime?: string | null
    status: ResultStatus
    teamName?: string | null
    note?: string | null
  }>,
  season: number,
  distanceKm: number
): Promise<ActionResult> {
  const admin = await requireAdmin()

  const mutable = await assertEventMutable(eventId)
  if (!mutable.ok) {
    return { success: false, error: mutable.error }
  }

  const insertData: ResultInsert[] = results.map((r) => ({
    event_id: eventId,
    rider_id: r.riderId,
    finish_time: r.finishTime || null,
    status: r.status,
    team_name: r.teamName || null,
    note: r.note || null,
    season,
    distance_km: distanceKm,
    // Every row gets the key: a mixed-key bulk insert would null it elsewhere.
    organizer_edited_at: organizerStamp(r.status),
  }))

  const { error } = await getSupabaseAdmin().from('results').insert(insertData)

  if (error) {
    return handleSupabaseError(
      error,
      { operation: 'createBulkResults' },
      'Failed to create results'
    )
  }

  revalidatePath(`/admin/events/${eventId}`)

  // Revalidate public results pages
  await revalidateResultsTags(eventId)

  const { data: bulkEventData } = await getSupabaseAdmin()
    .from('events')
    .select('name')
    .eq('id', eventId)
    .single()
  const bulkEventName = (bulkEventData as { name: string } | null)?.name || eventId

  await logAuditEvent({
    adminId: admin.id,
    action: 'create',
    entityType: 'result',
    entityId: eventId,
    description: `Created ${results.length} bulk results for ${bulkEventName}`,
  })

  return { success: true }
}

export async function revalidateMembership(
  registrationId: string
): Promise<ActionResult<{ membershipFound: boolean; trialUsed?: boolean }>> {
  await requireAdmin()

  const supabase = getSupabaseAdmin()

  const { data: registration, error: fetchError } = await supabase
    .from('registrations')
    .select(
      'id, status, rider_id, event_id, riders (first_name, last_name), events (chapter_id, season, event_date)'
    )
    .eq('id', registrationId)
    .single()

  if (fetchError || !registration) {
    return handleSupabaseError(
      fetchError,
      { operation: 'revalidateMembership' },
      'Registration not found'
    )
  }

  const reg = registration as {
    id: string
    status: string | null
    rider_id: string
    event_id: string
    riders: { first_name: string; last_name: string } | null
    events: { chapter_id: string | null; season: number | null; event_date: string } | null
  }

  if (reg.status !== 'incomplete: membership') {
    return { success: false, error: 'Registration does not have missing membership status' }
  }

  if (!reg.riders) {
    return { success: false, error: 'Rider not found' }
  }

  if (!reg.events) {
    return { success: false, error: 'Event not found' }
  }
  const season = reg.events.season ?? seasonOfEventDate(reg.events.event_date)

  let membership: Awaited<ReturnType<typeof getMembershipForRider>>
  try {
    membership = await getMembershipForRider({
      riderId: reg.rider_id,
      firstName: reg.riders.first_name,
      lastName: reg.riders.last_name,
      season,
      chapterId: reg.events.chapter_id ?? undefined,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'CCN API error'
    return { success: false, error: message }
  }

  if (!membership.found) {
    return { success: true, data: { membershipFound: false } }
  }

  if (membership.type === 'Trial Member' && (await isTrialUsed(reg.rider_id, season))) {
    return { success: true, data: { membershipFound: true, trialUsed: true } }
  }

  const { error: updateError } = await supabase
    .from('registrations')
    .update({ status: 'registered' })
    .eq('id', registrationId)

  if (updateError) {
    return handleSupabaseError(
      updateError,
      { operation: 'revalidateMembership' },
      'Failed to update registration'
    )
  }

  revalidatePath(`/admin/events/${reg.event_id}`)
  revalidateTag('registrations', { expire: 0 })

  return { success: true, data: { membershipFound: true } }
}

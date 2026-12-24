/**
 * Rider email changes that need confirming from the address on file.
 *
 * The registration match dialog links a registration to an existing rider on
 * the strength of a name. That is enough to link a ride, not enough to move
 * the rider's email: the email is where result and card links go, and it is
 * the identity a rider account signs in with. So when the rider already has
 * an email and the form submitted a different one, the record stays as it is
 * and the address on file is asked to confirm.
 *
 * Plain module (no 'use server'): `requestRiderEmailChange` is called from
 * the registration action, and the token-keyed entry points are wrapped by
 * `lib/actions/rider-email-change.ts`.
 */
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { SITE_URL } from '@/lib/site-url'
import { emailIlikePattern } from '@/lib/utils/validation'
import { sendRiderEmailChangeEmail } from '@/lib/email/send-rider-email-change-email'

export const EMAIL_CHANGE_TTL_DAYS = 14
/** A repeat request re-sends the email at most this often. */
const RESEND_AFTER_MS = 24 * 60 * 60 * 1000

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface RequestRow {
  id: string
  rider_id: string
  previous_email: string
  new_email: string
  token: string
  last_sent_at: string | null
  expires_at: string
  confirmed_at: string | null
}

const REQUEST_COLUMNS =
  'id, rider_id, previous_email, new_email, token, last_sent_at, expires_at, confirmed_at'

export function buildEmailChangeConfirmUrl(token: string): string {
  return `${SITE_URL}/registration/confirm-email/${token}`
}

function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
}

function expiryFromNow(): string {
  return new Date(Date.now() + EMAIL_CHANGE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString()
}

/**
 * Record that `newEmail` was submitted for a rider who already has
 * `currentEmail`, and ask `currentEmail` to confirm.
 *
 * One open request exists per rider and new address. A repeat inside 24 hours
 * sends nothing, so repeated registrations cannot flood the address on file;
 * after that, or once the link has expired, the link is refreshed and sent
 * again. Never throws: a failure here must not fail the registration.
 */
export async function requestRiderEmailChange(params: {
  riderId: string
  riderFirstName: string
  currentEmail: string
  newEmail: string
  rideName: string
  chapterSlug: string | null
}): Promise<{ requested: boolean; sent: boolean }> {
  const { riderId, currentEmail, newEmail } = params
  const supabase = getSupabaseAdmin()

  try {
    const findOpen = async (): Promise<RequestRow | null> => {
      const { data } = await supabase
        .from('rider_email_change_requests')
        .select(REQUEST_COLUMNS)
        .eq('rider_id', riderId)
        .ilike('new_email', emailIlikePattern(newEmail))
        .is('confirmed_at', null)
        .maybeSingle()
      return (data as RequestRow | null) ?? null
    }

    let request = await findOpen()
    const now = Date.now()

    if (request) {
      const expired = new Date(request.expires_at).getTime() <= now
      const sentRecently =
        request.last_sent_at !== null &&
        now - new Date(request.last_sent_at).getTime() < RESEND_AFTER_MS
      if (!expired && sentRecently) {
        return { requested: true, sent: false }
      }
      // Refresh: a new token so an old, possibly leaked link stops working,
      // and the address on file as it is today.
      const { data: refreshed, error } = await supabase
        .from('rider_email_change_requests')
        .update({
          token: crypto.randomUUID(),
          previous_email: currentEmail,
          expires_at: expiryFromNow(),
        })
        .eq('id', request.id)
        .is('confirmed_at', null)
        .select(REQUEST_COLUMNS)
        .maybeSingle()
      if (error || !refreshed) {
        if (error) logError(error, { operation: 'requestRiderEmailChange.refresh' })
        return { requested: true, sent: false }
      }
      request = refreshed as RequestRow
    } else {
      const { data: inserted, error } = await supabase
        .from('rider_email_change_requests')
        .insert({
          rider_id: riderId,
          previous_email: currentEmail,
          new_email: newEmail,
          expires_at: expiryFromNow(),
        })
        .select(REQUEST_COLUMNS)
        .single()
      if (error || !inserted) {
        // 23505: a concurrent submit created the open request and is sending.
        if (error?.code === '23505') return { requested: true, sent: false }
        logError(error, { operation: 'requestRiderEmailChange.insert', context: { riderId } })
        return { requested: false, sent: false }
      }
      request = inserted as RequestRow
    }

    const result = await sendRiderEmailChangeEmail({
      to: currentEmail,
      chapterSlug: params.chapterSlug,
      riderFirstName: params.riderFirstName,
      rideName: params.rideName,
      newEmail,
      confirmUrl: buildEmailChangeConfirmUrl(request.token),
      expiresInDays: EMAIL_CHANGE_TTL_DAYS,
    })
    if (!result.success) {
      return { requested: true, sent: false }
    }

    await supabase
      .from('rider_email_change_requests')
      .update({ last_sent_at: new Date().toISOString() })
      .eq('id', request.id)

    return { requested: true, sent: true }
  } catch (error) {
    logError(error, { operation: 'requestRiderEmailChange', context: { riderId } })
    return { requested: false, sent: false }
  }
}

export type EmailChangeStatus =
  | 'pending' // can be confirmed now
  | 'confirmed' // already done
  | 'expired' // link too old
  | 'stale' // the rider's email is no longer the one this request was sent to
  | 'in-use' // another rider record already has the new address
  | 'invalid' // no such link

export interface EmailChangeView {
  status: EmailChangeStatus
  riderFirstName?: string
  previousEmail?: string
  newEmail?: string
}

interface Loaded {
  request: RequestRow
  rider: { id: string; first_name: string; last_name: string; email: string | null }
}

async function load(token: string): Promise<Loaded | null> {
  if (!UUID_RE.test(token)) return null
  const supabase = getSupabaseAdmin()

  const { data: request } = await supabase
    .from('rider_email_change_requests')
    .select(REQUEST_COLUMNS)
    .eq('token', token)
    .maybeSingle()
  if (!request) return null

  const { data: rider } = await supabase
    .from('riders')
    .select('id, first_name, last_name, email')
    .eq('id', (request as RequestRow).rider_id)
    .maybeSingle()
  if (!rider) return null

  return { request: request as RequestRow, rider: rider as Loaded['rider'] }
}

async function newEmailTakenByAnotherRider(request: RequestRow): Promise<boolean> {
  const { data } = await getSupabaseAdmin()
    .from('riders')
    .select('id')
    .ilike('email', emailIlikePattern(request.new_email))
    .neq('id', request.rider_id)
    .limit(1)
  return !!data && data.length > 0
}

async function statusOf({ request, rider }: Loaded): Promise<EmailChangeStatus> {
  if (request.confirmed_at) return 'confirmed'
  // The rider already has the new address (an admin set it, or a double
  // click landed twice): nothing left to do.
  if (sameEmail(rider.email, request.new_email)) return 'confirmed'
  if (new Date(request.expires_at).getTime() <= Date.now()) return 'expired'
  if (!sameEmail(rider.email, request.previous_email)) return 'stale'
  if (await newEmailTakenByAnotherRider(request)) return 'in-use'
  return 'pending'
}

/** What the confirm page shows for a token. Reads only. */
export async function loadEmailChange(token: string): Promise<EmailChangeView> {
  const loaded = await load(token)
  if (!loaded) return { status: 'invalid' }
  return {
    status: await statusOf(loaded),
    riderFirstName: loaded.rider.first_name,
    previousEmail: loaded.request.previous_email,
    newEmail: loaded.request.new_email,
  }
}

/**
 * Move the rider to the new address. Safe to call twice: the rider update is
 * conditional on the email still being the one the link was sent to, and a
 * request whose rider already has the new address reports `confirmed`.
 */
export async function applyEmailChange(token: string): Promise<EmailChangeStatus> {
  const loaded = await load(token)
  if (!loaded) return 'invalid'

  const status = await statusOf(loaded)
  const { request, rider } = loaded
  const supabase = getSupabaseAdmin()

  if (status === 'pending') {
    const { data: updated, error } = await supabase
      .from('riders')
      .update({ email: request.new_email })
      .eq('id', rider.id)
      .ilike('email', emailIlikePattern(request.previous_email))
      .select('id')
    if (error) {
      logError(error, { operation: 'applyEmailChange.updateRider', context: { riderId: rider.id } })
      throw error
    }
    if (!updated || updated.length === 0) {
      // Lost a race with another write to this rider's email. Re-read.
      const again = await load(token)
      return again && sameEmail(again.rider.email, request.new_email) ? 'confirmed' : 'stale'
    }

    // Same audit trail as a claim made in the match dialog.
    await supabase.from('rider_merges').insert({
      rider_id: rider.id,
      submitted_first_name: rider.first_name,
      submitted_last_name: rider.last_name,
      submitted_email: request.new_email,
      previous_first_name: rider.first_name,
      previous_last_name: rider.last_name,
      previous_email: request.previous_email,
      merge_source: 'registration',
    })
  }

  if ((status === 'pending' || status === 'confirmed') && !request.confirmed_at) {
    await supabase
      .from('rider_email_change_requests')
      .update({ confirmed_at: new Date().toISOString() })
      .eq('id', request.id)
      .is('confirmed_at', null)
  }

  return status === 'pending' ? 'confirmed' : status
}

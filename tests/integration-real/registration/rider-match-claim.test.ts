import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from '../helpers/supabase'
import { TORONTO_CHAPTER_ID, daysFromNow, buildCompleteRegistrationData } from './helpers'

/**
 * The registration match dialog must not let a name alone take over a rider.
 *
 * `completeRegistrationWithRider` takes a rider id from the browser. Before
 * this suite existed it overwrote that rider's name, email, phone and
 * emergency contact for any caller whose submitted name was close enough.
 * The rules now:
 *
 * - a rider with no email on file can be claimed (email and contact are set,
 *   the name is never overwritten)
 * - a rider who already has an email keeps everything; the registration is
 *   linked and the address on file is asked to confirm the new one
 * - a hidden rider cannot be selected at all
 */

vi.mock('@/lib/email/send-registration-email')
vi.mock('@/lib/email/send-rider-email-change-email')
vi.mock('@/lib/ccn/client')
vi.mock('@/lib/actions/rider-match')

const IDS = {
  route: '7f000000-0000-4000-8000-000000000001',
  eventA: '7f000000-0000-4000-8000-000000000002',
  eventB: '7f000000-0000-4000-8000-000000000003',
  withEmail: '7f000000-0000-4000-8000-000000000004',
  noEmail: '7f000000-0000-4000-8000-000000000005',
  hidden: '7f000000-0000-4000-8000-000000000006',
  other: '7f000000-0000-4000-8000-000000000007',
}
const RIDER_IDS = [IDS.withEmail, IDS.noEmail, IDS.hidden, IDS.other]
const EVENT_IDS = [IDS.eventA, IDS.eventB]

const ROUTE_SLUG = 'inttest-claim-route'
const EVENT_SLUGS = ['inttest-claim-event-a', 'inttest-claim-event-b']
const EVENT_NAMES = ['IntTest Claim Event A', 'IntTest Claim Event B']
const SLUGS = [
  'inttest-claim-with-email',
  'inttest-claim-no-email',
  'inttest-claim-hidden',
  'inttest-claim-other',
]
const ON_FILE = 'inttest-claim-onfile@example.com'
const NEW_EMAIL = 'inttest-claim-new@example.com'
const OTHER_EMAIL = 'inttest-claim-other@example.com'
const EMAILS = [ON_FILE, NEW_EMAIL, OTHER_EMAIL]

const admin = getTestSupabase()

function getAnonSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    throw new Error('[integration-real] Missing SUPABASE env vars. Is local Supabase running?')
  }
  return createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

async function cleanup(): Promise<void> {
  await admin.from('rider_email_change_requests').delete().in('rider_id', RIDER_IDS)
  await admin.from('rider_merges').delete().in('rider_id', RIDER_IDS)
  await admin.from('rider_memberships').delete().in('rider_id', RIDER_IDS)
  await admin.from('registrations').delete().in('event_id', EVENT_IDS)
  await admin.from('registrations').delete().in('rider_id', RIDER_IDS)
  await admin.from('events').delete().in('id', EVENT_IDS)
  await admin.from('events').delete().in('slug', EVENT_SLUGS)
  await admin.from('events').delete().in('name', EVENT_NAMES)
  await admin.from('routes').delete().eq('id', IDS.route)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('riders').delete().in('id', RIDER_IDS)
  await admin.from('riders').delete().in('slug', SLUGS)
  await admin.from('riders').delete().in('email', EMAILS)
}

async function seed(): Promise<void> {
  await checked(
    admin.from('routes').insert({
      id: IDS.route,
      slug: ROUTE_SLUG,
      name: 'IntTest Claim Route',
      chapter_id: TORONTO_CHAPTER_ID,
      distance_km: 200,
      is_active: true,
    }),
    'seed route'
  )
  await checked(
    admin.from('events').insert(
      [0, 1].map((i) => ({
        id: EVENT_IDS[i],
        slug: EVENT_SLUGS[i],
        name: EVENT_NAMES[i],
        chapter_id: TORONTO_CHAPTER_ID,
        route_id: IDS.route,
        event_type: 'brevet',
        distance_km: 200,
        event_date: daysFromNow(30 + i),
        start_time: '08:00',
        start_location: 'Test Start',
        status: 'scheduled',
      }))
    ),
    'seed events'
  )
  // Same keys on every row: a mixed-key bulk insert bypasses column defaults.
  const rider = (
    id: string,
    slug: string,
    last: string,
    email: string | null,
    hidden: boolean
  ) => ({
    id,
    slug,
    first_name: 'Claimtest',
    last_name: last,
    email,
    hidden,
    phone: email ? '416-555-0100' : null,
    emergency_contact_name: email ? 'Original Contact' : null,
    emergency_contact_phone: email ? '416-555-0101' : null,
  })
  await checked(
    admin
      .from('riders')
      .insert([
        rider(IDS.withEmail, SLUGS[0], 'Onfile', ON_FILE, false),
        rider(IDS.noEmail, SLUGS[1], 'Historical', null, false),
        rider(IDS.hidden, SLUGS[2], 'Concealed', null, true),
      ]),
    'seed riders'
  )
}

async function riderRow(id: string) {
  const { data } = await admin
    .from('riders')
    .select('first_name, last_name, email, phone, emergency_contact_name, emergency_contact_phone')
    .eq('id', id)
    .single()
  return data as Record<string, string | null>
}

async function openRequests(riderId: string) {
  const { data } = await admin
    .from('rider_email_change_requests')
    .select('id, previous_email, new_email, token, expires_at, confirmed_at, last_sent_at')
    .eq('rider_id', riderId)
  return (data ?? []) as Array<{
    id: string
    previous_email: string
    new_email: string
    token: string
    expires_at: string
    confirmed_at: string | null
    last_sent_at: string | null
  }>
}

describe('rider match claim (real DB)', () => {
  let sendConfirmation: ReturnType<typeof vi.fn>
  let sendEmailChange: ReturnType<typeof vi.fn>

  async function register(overrides: {
    selectedRiderId: string
    lastName: string
    eventId?: string
    email?: string
    firstName?: string
  }) {
    const { completeRegistrationWithRider } = await import('@/lib/actions/register')
    return completeRegistrationWithRider(
      buildCompleteRegistrationData({
        eventId: overrides.eventId ?? IDS.eventA,
        selectedRiderId: overrides.selectedRiderId,
        email: overrides.email ?? NEW_EMAIL,
        firstName: overrides.firstName ?? 'Claimtest',
        lastName: overrides.lastName,
        phone: '647-555-0199',
        emergencyContactName: 'Submitted Contact',
        emergencyContactPhone: '647-555-0198',
      })
    )
  }

  beforeAll(async () => {
    const emailMod = await import('@/lib/email/send-registration-email')
    sendConfirmation = vi.mocked(emailMod.sendRegistrationConfirmationEmail)
    const changeMod = await import('@/lib/email/send-rider-email-change-email')
    sendEmailChange = vi.mocked(changeMod.sendRiderEmailChangeEmail)
  })

  beforeEach(async () => {
    const { resetRateLimitStores } = await import('@/lib/rate-limit')
    resetRateLimitStores()
    vi.resetAllMocks()
    sendConfirmation.mockResolvedValue({ success: true })
    sendEmailChange.mockResolvedValue({ success: true })
    const ccn = await import('@/lib/ccn/client')
    vi.mocked(ccn.getMembershipSeasonStatus).mockResolvedValue({ status: 'open', eventId: 99999 })
    vi.mocked(ccn.searchCCNMembership).mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })
    const match = await import('@/lib/actions/rider-match')
    vi.mocked(match.searchRiderCandidates).mockResolvedValue({ candidates: [] })

    await cleanup()
    await seed()
  })

  afterAll(async () => {
    await cleanup()
  })

  describe('rider who already has an email', () => {
    it('links the registration but leaves the rider record untouched', async () => {
      const before = await riderRow(IDS.withEmail)

      const result = await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile' })

      expect(result.success).toBe(true)
      expect(result.emailChangePending).toBe(true)
      expect(await riderRow(IDS.withEmail)).toEqual(before)

      const { data: reg } = await admin
        .from('registrations')
        .select('status')
        .eq('event_id', IDS.eventA)
        .eq('rider_id', IDS.withEmail)
        .single()
      expect(reg?.status).toBe('registered')
    })

    it('does not overwrite the name when the submitted one is close but different', async () => {
      const result = await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfille' })

      expect(result.success).toBe(true)
      expect((await riderRow(IDS.withEmail)).last_name).toBe('Onfile')
    })

    it('asks the address on file to confirm, with a link carrying the token', async () => {
      await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile' })

      const requests = await openRequests(IDS.withEmail)
      expect(requests).toHaveLength(1)
      expect(requests[0]).toMatchObject({
        previous_email: ON_FILE,
        new_email: NEW_EMAIL,
        confirmed_at: null,
      })
      expect(new Date(requests[0].expires_at).getTime()).toBeGreaterThan(Date.now())

      expect(sendEmailChange).toHaveBeenCalledTimes(1)
      const payload = sendEmailChange.mock.calls[0][0] as Record<string, string>
      expect(payload.to).toBe(ON_FILE)
      expect(payload.newEmail).toBe(NEW_EMAIL)
      expect(payload.confirmUrl).toContain(`/registration/confirm-email/${requests[0].token}`)

      // The registration confirmation still goes to the address that was typed.
      const confirmation = sendConfirmation.mock.calls[0][0] as Record<string, string>
      expect(confirmation.registrantEmail).toBe(NEW_EMAIL)
    })

    it('does not email the address on file again for a second registration the same day', async () => {
      await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile' })
      await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile', eventId: IDS.eventB })

      expect(await openRequests(IDS.withEmail)).toHaveLength(1)
      expect(sendEmailChange).toHaveBeenCalledTimes(1)
    })

    it('keeps the request table closed to the anon role', async () => {
      await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile' })
      expect(await openRequests(IDS.withEmail)).toHaveLength(1)

      const { data } = await getAnonSupabase().from('rider_email_change_requests').select('*')
      expect(data ?? []).toHaveLength(0)
    })
  })

  describe('rider with no email on file', () => {
    it('sets email and contact details, keeps the stored name, and logs the claim', async () => {
      const result = await register({ selectedRiderId: IDS.noEmail, lastName: 'Historicel' })

      expect(result.success).toBe(true)
      expect(result.emailChangePending).toBeUndefined()
      expect(await riderRow(IDS.noEmail)).toMatchObject({
        first_name: 'Claimtest',
        last_name: 'Historical',
        email: NEW_EMAIL,
        emergency_contact_name: 'Submitted Contact',
      })
      expect(sendEmailChange).not.toHaveBeenCalled()
      expect(await openRequests(IDS.noEmail)).toHaveLength(0)

      const { data: merges } = await admin
        .from('rider_merges')
        .select('submitted_last_name, previous_last_name, previous_email, submitted_email')
        .eq('rider_id', IDS.noEmail)
      expect(merges).toEqual([
        {
          submitted_last_name: 'Historicel',
          previous_last_name: 'Historical',
          previous_email: null,
          submitted_email: NEW_EMAIL,
        },
      ])
    })
  })

  describe('hidden rider', () => {
    it('cannot be selected', async () => {
      const before = await riderRow(IDS.hidden)

      const result = await register({ selectedRiderId: IDS.hidden, lastName: 'Concealed' })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Selected rider not found')
      expect(await riderRow(IDS.hidden)).toEqual(before)
      const { data: regs } = await admin
        .from('registrations')
        .select('id')
        .eq('rider_id', IDS.hidden)
      expect(regs ?? []).toHaveLength(0)
    })
  })

  describe('confirming from the address on file', () => {
    async function requestToken(): Promise<string> {
      await register({ selectedRiderId: IDS.withEmail, lastName: 'Onfile' })
      return (await openRequests(IDS.withEmail))[0].token
    }

    it('moves only the email, marks the request confirmed, and is safe to repeat', async () => {
      const token = await requestToken()
      const { confirmRiderEmailChange } = await import('@/lib/actions/rider-email-change')
      const { loadEmailChange } = await import('@/lib/riders/email-change')

      expect((await loadEmailChange(token)).status).toBe('pending')
      // Loading the page changes nothing.
      expect((await riderRow(IDS.withEmail)).email).toBe(ON_FILE)

      expect(await confirmRiderEmailChange(token)).toEqual({ success: true })

      expect(await riderRow(IDS.withEmail)).toMatchObject({
        last_name: 'Onfile',
        email: NEW_EMAIL,
        phone: '416-555-0100',
        emergency_contact_name: 'Original Contact',
      })
      const [request] = await openRequests(IDS.withEmail)
      expect(request.confirmed_at).not.toBeNull()

      const { data: merges } = await admin
        .from('rider_merges')
        .select('previous_email, submitted_email')
        .eq('rider_id', IDS.withEmail)
      expect(merges).toEqual([{ previous_email: ON_FILE, submitted_email: NEW_EMAIL }])

      expect(await confirmRiderEmailChange(token)).toEqual({ success: true })
      expect((await loadEmailChange(token)).status).toBe('confirmed')
      const { data: mergesAfter } = await admin
        .from('rider_merges')
        .select('id')
        .eq('rider_id', IDS.withEmail)
      expect(mergesAfter).toHaveLength(1)
    })

    it('refuses an expired link', async () => {
      const token = await requestToken()
      await admin
        .from('rider_email_change_requests')
        .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
        .eq('token', token)

      const { confirmRiderEmailChange } = await import('@/lib/actions/rider-email-change')
      const result = await confirmRiderEmailChange(token)

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/expired/)
      expect((await riderRow(IDS.withEmail)).email).toBe(ON_FILE)
    })

    it('refuses when the email on the record changed after the link was sent', async () => {
      const token = await requestToken()
      await admin.from('riders').update({ email: OTHER_EMAIL }).eq('id', IDS.withEmail)

      const { confirmRiderEmailChange } = await import('@/lib/actions/rider-email-change')
      const result = await confirmRiderEmailChange(token)

      expect(result.success).toBe(false)
      expect((await riderRow(IDS.withEmail)).email).toBe(OTHER_EMAIL)
    })

    it('refuses when another rider record already has the new address', async () => {
      const token = await requestToken()
      await checked(
        admin.from('riders').insert({
          id: IDS.other,
          slug: SLUGS[3],
          first_name: 'Claimtest',
          last_name: 'Duplicate',
          email: NEW_EMAIL,
        }),
        'seed duplicate rider'
      )

      const { confirmRiderEmailChange } = await import('@/lib/actions/rider-email-change')
      const result = await confirmRiderEmailChange(token)

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/Another rider record/)
      expect((await riderRow(IDS.withEmail)).email).toBe(ON_FILE)
    })

    it('refuses an unknown or malformed token', async () => {
      const { confirmRiderEmailChange } = await import('@/lib/actions/rider-email-change')

      expect((await confirmRiderEmailChange('not-a-token')).success).toBe(false)
      expect((await confirmRiderEmailChange('7f000000-0000-4000-8000-0000000000ff')).success).toBe(
        false
      )
    })
  })
})

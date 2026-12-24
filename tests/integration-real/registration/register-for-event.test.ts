import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { getTestSupabase, checked } from '../helpers/supabase'
import {
  TORONTO_CHAPTER_ID,
  daysFromNow,
  buildRegistrationData,
  assertEmailPayload,
  assertManagementUrl,
} from './helpers'
import { nextSeasonClosedMessage } from '@/lib/memberships/season-gate'

vi.mock('@/lib/email/send-registration-email')
vi.mock('@/lib/ccn/client')
vi.mock('@/lib/actions/rider-match')

const IDS = {
  rider: '00000000-1a20-4000-a000-000000000001',
  route: '00000000-1a20-4000-a000-000000000002',
  scheduledEvent: '00000000-1a20-4000-a000-000000000003',
  completedEvent: '00000000-1a20-4000-a000-000000000004',
  membership: '00000000-1a20-4000-a000-000000000005',
  nextSeasonEvent: '00000000-1a20-4000-a000-000000000006',
}
const EVENT_IDS = [IDS.scheduledEvent, IDS.completedEvent, IDS.nextSeasonEvent]

describe('registerForEvent (real DB)', () => {
  const supabase = getTestSupabase()
  const futureDate = daysFromNow(30)
  const pastDate = daysFromNow(-7)
  // Seasons come from the fixture dates, not today's year, so the suite holds
  // in any month (mid-December: +30d is already next year).
  const SEASON = Number(futureDate.slice(0, 4))
  const NEXT_SEASON = SEASON + 1
  const nextSeasonDate = `${NEXT_SEASON}-01-15`
  const nextSeasonSlug = `inttest-reg-nextseason-200km-${nextSeasonDate}`

  let sendEmail: ReturnType<typeof vi.fn>
  let sendCancellationEmail: ReturnType<typeof vi.fn>
  let searchCCNMembership: ReturnType<typeof vi.fn>
  let getMembershipSeasonStatus: ReturnType<typeof vi.fn>
  let searchRiderCandidates: ReturnType<typeof vi.fn>

  beforeAll(async () => {
    // Set up mocks
    const emailMod = await import('@/lib/email/send-registration-email')
    sendEmail = vi.mocked(emailMod.sendRegistrationConfirmationEmail)
    sendCancellationEmail = vi.mocked(emailMod.sendCancellationConfirmationEmail)

    const ccnMod = await import('@/lib/ccn/client')
    searchCCNMembership = vi.mocked(ccnMod.searchCCNMembership)
    getMembershipSeasonStatus = vi.mocked(ccnMod.getMembershipSeasonStatus)
    // Default: CCN sells every season, so the next-season gate never blocks
    // a fixture that crosses into next year. Next-season tests override this.
    getMembershipSeasonStatus.mockResolvedValue({ status: 'open', eventId: 99999 })

    const matchMod = await import('@/lib/actions/rider-match')
    searchRiderCandidates = vi.mocked(matchMod.searchRiderCandidates)
    searchRiderCandidates.mockResolvedValue({ candidates: [] })

    // Email mocks must return a Promise so .catch() works
    sendEmail.mockResolvedValue({ success: true })
    sendCancellationEmail.mockResolvedValue({ success: true })

    // Clean up leftover test data
    await supabase.from('rider_merges').delete().eq('rider_id', IDS.rider)
    await supabase.from('rider_memberships').delete().eq('rider_id', IDS.rider)
    await supabase.from('results').delete().eq('rider_id', IDS.rider)
    await supabase.from('registrations').delete().eq('rider_id', IDS.rider)
    await supabase.from('registrations').delete().in('event_id', EVENT_IDS)
    await supabase.from('events').delete().in('id', EVENT_IDS)
    await supabase.from('events').delete().eq('slug', nextSeasonSlug)
    await supabase.from('routes').delete().eq('id', IDS.route)
    await supabase.from('riders').delete().eq('id', IDS.rider)
    // Remove any stray riders sharing the seeded email left behind by an
    // interrupted run. Duplicates make the email lookup in findOrCreateRider
    // ambiguous and silently break the "reuse rider" path.
    await supabase.from('riders').delete().ilike('email', 'test-rider@example.com')

    // Seed
    await checked(
      supabase.from('riders').insert({
        id: IDS.rider,
        slug: 'inttest-reg-rider',
        first_name: 'Test',
        last_name: 'Rider',
        email: 'test-rider@example.com',
      }),
      'insert rider'
    )

    await checked(
      supabase.from('routes').insert({
        id: IDS.route,
        slug: 'inttest-reg-route',
        name: 'IntTest Reg Route',
        chapter_id: TORONTO_CHAPTER_ID,
        distance_km: 200,
        is_active: true,
      }),
      'insert route'
    )

    await checked(
      supabase.from('events').insert({
        id: IDS.scheduledEvent,
        slug: `inttest-reg-brevet-200km-${futureDate}`,
        name: 'IntTest Reg Brevet',
        chapter_id: TORONTO_CHAPTER_ID,
        route_id: IDS.route,
        event_type: 'brevet',
        distance_km: 200,
        event_date: futureDate,
        start_time: '08:00',
        start_location: 'Test Start',
        status: 'scheduled',
      }),
      'insert scheduled event'
    )

    await checked(
      supabase.from('events').insert({
        id: IDS.completedEvent,
        slug: `inttest-reg-completed-200km-${pastDate}`,
        name: 'IntTest Completed Event',
        chapter_id: TORONTO_CHAPTER_ID,
        route_id: IDS.route,
        event_type: 'brevet',
        distance_km: 200,
        event_date: pastDate,
        status: 'completed',
      }),
      'insert completed event'
    )

    await checked(
      supabase.from('events').insert({
        id: IDS.nextSeasonEvent,
        slug: nextSeasonSlug,
        name: 'IntTest Next Season Brevet',
        chapter_id: TORONTO_CHAPTER_ID,
        route_id: IDS.route,
        event_type: 'brevet',
        distance_km: 200,
        event_date: nextSeasonDate,
        start_time: '08:00',
        start_location: 'Test Start',
        status: 'scheduled',
      }),
      'insert next-season event'
    )
  })

  afterEach(async () => {
    // Clean up per-test data
    await supabase.from('rider_merges').delete().eq('rider_id', IDS.rider)
    await supabase.from('rider_memberships').delete().eq('rider_id', IDS.rider)
    await supabase.from('registrations').delete().in('event_id', EVENT_IDS)
    // Delete riders created during tests (but not the seeded rider)
    await supabase.from('riders').delete().eq('email', 'new-rider@example.com')
    await supabase.from('riders').delete().eq('email', 'other@example.com')
    vi.resetAllMocks()
    // Re-establish default mocks after reset
    searchRiderCandidates.mockResolvedValue({ candidates: [] })
    sendEmail.mockResolvedValue({ success: true })
    sendCancellationEmail.mockResolvedValue({ success: true })
    getMembershipSeasonStatus.mockResolvedValue({ status: 'open', eventId: 99999 })
  })

  afterAll(async () => {
    await supabase.from('rider_merges').delete().eq('rider_id', IDS.rider)
    await supabase.from('rider_memberships').delete().eq('rider_id', IDS.rider)
    await supabase.from('results').delete().eq('rider_id', IDS.rider)
    await supabase.from('registrations').delete().eq('rider_id', IDS.rider)
    await supabase.from('registrations').delete().in('event_id', EVENT_IDS)
    await supabase.from('events').delete().in('id', EVENT_IDS)
    await supabase.from('events').delete().eq('slug', nextSeasonSlug)
    await supabase.from('routes').delete().eq('id', IDS.route)
    await supabase.from('riders').delete().eq('id', IDS.rider)
    await supabase.from('riders').delete().eq('email', 'new-rider@example.com')
    await supabase.from('riders').delete().eq('email', 'other@example.com')
  })

  it('registers with valid membership — success, email with membershipStatus valid', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))

    expect(result.success).toBe(true)

    // Verify registration in DB
    const { data: reg } = await supabase
      .from('registrations')
      .select(
        'status, rider_id, share_registration, notes, team_name, is_team_captain, brevet_card_type'
      )
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.status).toBe('registered')
    expect(reg?.share_registration).toBe(false)
    expect(reg?.notes).toBeNull()
    expect(reg?.team_name).toBeNull()
    expect(reg?.is_team_captain).toBe(false)
    expect(reg?.brevet_card_type).toBe('paper')

    // Verify email
    expect(sendEmail).toHaveBeenCalledTimes(1)
    assertEmailPayload(sendEmail, {
      membershipStatus: 'valid',
      registrantName: 'Test Rider',
      registrantEmail: 'test-rider@example.com',
      eventName: 'IntTest Reg Brevet',
      eventDistance: 200,
      eventLocation: 'Test Start',
    })
    assertManagementUrl(sendEmail)
  })

  it('registers with brevetCardType: "digital" — stored as digital', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({ eventId: IDS.scheduledEvent, brevetCardType: 'digital' })
    )

    expect(result.success).toBe(true)

    const { data: reg } = await supabase
      .from('registrations')
      .select('brevet_card_type')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.brevet_card_type).toBe('digital')
  })

  it('registers with an unrecognised brevetCardType — coerced to "paper" server-side', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        // @ts-expect-error deliberately bogus value to verify server-side coercion
        brevetCardType: 'hologram',
      })
    )

    expect(result.success).toBe(true)

    const { data: reg } = await supabase
      .from('registrations')
      .select('brevet_card_type')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.brevet_card_type).toBe('paper')
  })

  it('CCN returns not-found — incomplete membership, email with none', async () => {
    searchCCNMembership.mockResolvedValue({ found: false })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))

    expect(result.success).toBe(false)
    expect(result.membershipError).toBe('no-membership')

    // Verify incomplete registration in DB
    const { data: reg } = await supabase
      .from('registrations')
      .select('status')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.status).toBe('incomplete: membership')

    // Email still sent
    expect(sendEmail).toHaveBeenCalledTimes(1)
    assertEmailPayload(sendEmail, { membershipStatus: 'none' })
  })

  it('trial member with trial used — incomplete membership, email with trial-used', async () => {
    // Set up: rider has a Trial Member membership
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 99,
      type: 'Trial Member',
      city: 'Toronto',
      country: 'Canada',
    })
    // And a prior finished result (trial used)
    await checked(
      supabase.from('results').insert({
        id: '00000000-1a20-4000-a000-000000000010',
        rider_id: IDS.rider,
        event_id: IDS.completedEvent,
        status: 'finished',
        season: SEASON,
        distance_km: 200,
      }),
      'insert finished result for trial'
    )

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))

    expect(result.success).toBe(false)
    expect(result.membershipError).toBe('trial-used')
    expect(result.membershipSeason).toBe(SEASON)

    const { data: reg } = await supabase
      .from('registrations')
      .select('status')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.status).toBe('incomplete: membership')

    expect(sendEmail).toHaveBeenCalledTimes(1)
    assertEmailPayload(sendEmail, { membershipStatus: 'trial-used' })

    // Clean up the result
    await supabase.from('results').delete().eq('id', '00000000-1a20-4000-a000-000000000010')
  })

  it('CCN API throws — returns Registration failed, no registration created', async () => {
    searchCCNMembership.mockRejectedValue(new Error('CCN API error: 500'))

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))

    expect(result.success).toBe(false)
    expect(result.error).toBe('Registration failed')

    // No registration should exist
    const { data: regs } = await supabase
      .from('registrations')
      .select('id')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
    expect(regs).toEqual([])

    // No email sent
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('returns needsRiderMatch when searchRiderCandidates finds candidates', async () => {
    searchRiderCandidates.mockResolvedValue({
      candidates: [
        {
          id: '00000000-1a20-4000-a000-000000000020',
          first_name: 'Test',
          last_name: 'Rider',
          city: 'Toronto',
        },
      ],
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        email: 'unknown@example.com', // no email match → triggers fuzzy search
      })
    )

    expect(result.success).toBe(false)
    expect(result.needsRiderMatch).toBe(true)
    expect(result.matchCandidates).toHaveLength(1)

    // No registration created
    const { data: regs } = await supabase
      .from('registrations')
      .select('id')
      .eq('event_id', IDS.scheduledEvent)
    expect(regs).toEqual([])
  })

  it('duplicate registration returns error', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')

    // First registration succeeds
    const result1 = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    expect(result1.success).toBe(true)

    // Second registration returns duplicate error
    const result2 = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    expect(result2.success).toBe(false)
    expect(result2.error).toContain('already registered')
  })

  it('event not found returns error', async () => {
    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({ eventId: '00000000-0000-0000-0000-000000000000' })
    )

    expect(result.success).toBe(false)
    expect(result.error).toBe('Event not found')
  })

  it('completed event returns error', async () => {
    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.completedEvent }))

    expect(result.success).toBe(false)
    expect(result.error).toBe('Registration is not open for this event')
  })

  it('missing required fields returns error', async () => {
    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({ eventId: IDS.scheduledEvent, firstName: '' })
    )

    expect(result.success).toBe(false)
    expect(result.error).toBe('Missing required fields')
  })

  it('duplicate team name as captain returns error', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')

    // First captain registration
    await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        teamName: 'Speed Demons',
        isTeamCaptain: true,
      })
    )

    // Second captain with same team name (case-insensitive)
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        email: 'other@example.com',
        firstName: 'Other',
        teamName: 'speed demons',
        isTeamCaptain: true,
      })
    )

    expect(result.success).toBe(false)
    expect(result.error).toContain('speed demons')
    expect(result.error).toContain('already exists')
  })

  it('new rider created when no email match and no fuzzy match', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        email: 'new-rider@example.com',
        firstName: 'New',
        lastName: 'Person',
      })
    )

    expect(result.success).toBe(true)

    // Verify new rider exists in DB
    const { data: rider } = await supabase
      .from('riders')
      .select('first_name, last_name, email, slug')
      .eq('email', 'new-rider@example.com')
      .single()

    expect(rider).toBeTruthy()
    expect(rider!.first_name).toBe('New')
    expect(rider!.last_name).toBe('Person')
    expect(rider!.slug).toBe('new-person')
  })

  it('existing rider found by email — reuses rider, creates audit entry', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        // Same email as the seeded rider, with a slight name variation. The
        // fuzzy score must clear the 0.8 reuse threshold (Test Ryder vs Test
        // Rider ≈ 0.9) so the existing rider is reused and the name difference
        // is recorded in rider_merges — rather than a brand-new rider being
        // created (which is what happens when the name is too dissimilar).
        email: 'test-rider@example.com',
        firstName: 'Test',
        lastName: 'Ryder',
      })
    )

    expect(result.success).toBe(true)

    // Verify rider_merges audit entry was created
    const { data: merges } = await supabase
      .from('rider_merges')
      .select('submitted_first_name, submitted_last_name, previous_first_name, previous_last_name')
      .eq('rider_id', IDS.rider)

    expect(merges).toHaveLength(1)
    expect(merges![0]).toMatchObject({
      submitted_first_name: 'Test',
      submitted_last_name: 'Ryder',
      previous_first_name: 'Test',
      previous_last_name: 'Rider',
    })

    // Registration should be linked to the existing rider
    const { data: reg } = await supabase
      .from('registrations')
      .select('rider_id')
      .eq('event_id', IDS.scheduledEvent)
      .single()
    expect(reg?.rider_id).toBe(IDS.rider)
  })

  it('keeps the stored gender when the optional field is left blank', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })
    await checked(
      supabase.from('riders').update({ gender: 'F' }).eq('id', IDS.rider),
      'set stored gender'
    )
    const storedGender = async () => {
      const { data } = await supabase.from('riders').select('gender').eq('id', IDS.rider).single()
      return (data as { gender: string | null }).gender
    }

    try {
      const { registerForEvent } = await import('@/lib/actions/register')

      // A returning rider on a new browser: no saved form data, field left blank.
      const blank = await registerForEvent(
        buildRegistrationData({ eventId: IDS.scheduledEvent, gender: undefined })
      )
      expect(blank.success).toBe(true)
      expect(await storedGender()).toBe('F')

      // A gender that is submitted still updates the record.
      await supabase.from('registrations').delete().in('event_id', EVENT_IDS)
      const changed = await registerForEvent(
        buildRegistrationData({ eventId: IDS.scheduledEvent, gender: 'X' })
      )
      expect(changed.success).toBe(true)
      expect(await storedGender()).toBe('X')
    } finally {
      await supabase.from('riders').update({ gender: null }).eq('id', IDS.rider)
    }
  })

  it('matches existing rider when stored email has mixed case', async () => {
    // Reproduces a bug where a rider stored with mixed-case domain (e.g.
    // `rider@Example.com`) would not be found when registering with the
    // lowercased version, causing a duplicate rider to be created.
    const mixedCaseRiderId = '00000000-1a20-4000-a000-000000000099'
    const storedEmail = 'casetest@MixedCase.com'
    const submittedEmail = 'casetest@mixedcase.com'

    // Clean up before, in case a prior run left state behind
    await supabase.from('rider_merges').delete().eq('rider_id', mixedCaseRiderId)
    await supabase
      .from('registrations')
      .delete()
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', mixedCaseRiderId)
    await supabase.from('riders').delete().eq('id', mixedCaseRiderId)
    await supabase.from('riders').delete().ilike('email', submittedEmail)

    await checked(
      supabase.from('riders').insert({
        id: mixedCaseRiderId,
        slug: 'inttest-case-rider',
        first_name: 'Case',
        last_name: 'Test',
        email: storedEmail, // stored with mixed case in domain
      }),
      'insert mixed-case rider'
    )

    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(
      buildRegistrationData({
        eventId: IDS.scheduledEvent,
        email: submittedEmail, // user submits lowercase
        firstName: 'Case',
        lastName: 'Test',
      })
    )

    expect(result.success).toBe(true)

    // The existing rider should be reused — no duplicate created
    const { data: matches } = await supabase
      .from('riders')
      .select('id')
      .ilike('email', submittedEmail)
    expect(matches).toHaveLength(1)
    expect(matches![0].id).toBe(mixedCaseRiderId)

    // Registration should be linked to the pre-existing rider
    const { data: reg } = await supabase
      .from('registrations')
      .select('rider_id')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', mixedCaseRiderId)
      .single()
    expect(reg?.rider_id).toBe(mixedCaseRiderId)

    // Cleanup
    await supabase.from('rider_merges').delete().eq('rider_id', mixedCaseRiderId)
    await supabase
      .from('registrations')
      .delete()
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', mixedCaseRiderId)
    await supabase.from('riders').delete().eq('id', mixedCaseRiderId)
  })

  it('re-registration after cancellation revives the row and preserves management token', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const { cancelRegistration } = await import('@/lib/actions/manage-registration')

    // 1. Register
    const result1 = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    expect(result1.success).toBe(true)

    // Grab the management token
    const { data: regBefore } = await supabase
      .from('registrations')
      .select('management_token, status')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(regBefore?.status).toBe('registered')
    const originalToken = regBefore!.management_token

    // 2. Cancel
    const cancelResult = await cancelRegistration(originalToken)
    expect(cancelResult.success).toBe(true)

    // Verify cancelled state
    const { data: regCancelled } = await supabase
      .from('registrations')
      .select('status, cancelled_at, management_token')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(regCancelled?.status).toBe('cancelled')
    expect(regCancelled?.cancelled_at).not.toBeNull()
    expect(regCancelled?.management_token).toBe(originalToken)

    // 3. Re-register
    const result2 = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    expect(result2.success).toBe(true)

    // Verify revived state
    const { data: regAfter } = await supabase
      .from('registrations')
      .select('status, cancelled_at, management_token')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(regAfter?.status).toBe('registered')
    expect(regAfter?.cancelled_at).toBeNull()
    expect(regAfter?.management_token).toBe(originalToken)

    // Confirmation email sent for re-registration
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })

  it('re-registration regenerates the management token when the cancelled row has none', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')

    // Seed a cancelled registration whose token was nulled — cancellations
    // between 2026-03-18 and 2026-03-27 wiped management_token, and those
    // rows still exist in production.
    await checked(
      supabase.from('registrations').insert({
        event_id: IDS.scheduledEvent,
        rider_id: IDS.rider,
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        management_token: null,
      }),
      'insert cancelled registration without token'
    )

    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    expect(result.success).toBe(true)

    // The revived row must have a fresh token, not NULL
    const { data: regAfter } = await supabase
      .from('registrations')
      .select('status, cancelled_at, management_token')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(regAfter?.status).toBe('registered')
    expect(regAfter?.cancelled_at).toBeNull()
    expect(regAfter?.management_token).not.toBeNull()

    // The confirmation email must link the fresh token
    expect(sendEmail).toHaveBeenCalledTimes(1)
    const emailPayload = sendEmail.mock.calls[0][0] as { managementUrl: string }
    expect(emailPayload.managementUrl).toContain(regAfter!.management_token)
  })

  it('re-registration after cancellation still blocks true duplicates', async () => {
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const { cancelRegistration } = await import('@/lib/actions/manage-registration')

    // Register → cancel → re-register
    await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))
    const { data: reg } = await supabase
      .from('registrations')
      .select('management_token')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    await cancelRegistration(reg!.management_token)
    const reRegResult = await registerForEvent(
      buildRegistrationData({ eventId: IDS.scheduledEvent })
    )
    expect(reRegResult.success).toBe(true)

    // Now a third registration attempt should be blocked as duplicate
    const duplicateResult = await registerForEvent(
      buildRegistrationData({ eventId: IDS.scheduledEvent })
    )
    expect(duplicateResult.success).toBe(false)
    expect(duplicateResult.error).toContain('already registered')
  })
  // --- Season-aware membership ---

  it('next-season event is refused while CCN is not selling that season', async () => {
    getMembershipSeasonStatus.mockResolvedValue({ status: 'none' })
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 42,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.nextSeasonEvent }))

    expect(result).toEqual({ success: false, error: nextSeasonClosedMessage(NEXT_SEASON) })
    expect(getMembershipSeasonStatus).toHaveBeenCalledWith(NEXT_SEASON)

    const { data: regs } = await supabase
      .from('registrations')
      .select('id')
      .eq('event_id', IDS.nextSeasonEvent)
      .eq('rider_id', IDS.rider)
    expect(regs).toEqual([])
    expect(searchCCNMembership).not.toHaveBeenCalled()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('next-season event registers when CCN is selling that season', async () => {
    getMembershipSeasonStatus.mockResolvedValue({ status: 'open', eventId: 99999 })
    searchCCNMembership.mockResolvedValue({
      found: true,
      membershipId: 102042,
      type: 'Individual Membership',
      city: 'Toronto',
      country: 'Canada',
    })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.nextSeasonEvent }))

    expect(result.success).toBe(true)
    expect(searchCCNMembership).toHaveBeenCalledWith('Test', 'Rider', NEXT_SEASON)

    const { data: reg } = await supabase
      .from('registrations')
      .select('status')
      .eq('event_id', IDS.nextSeasonEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.status).toBe('registered')

    const { data: memberships } = await supabase
      .from('rider_memberships')
      .select('season, ccn_id')
      .eq('rider_id', IDS.rider)
    expect(memberships).toEqual([{ season: NEXT_SEASON, ccn_id: 102042 }])
  })

  it('a prior-season membership does not satisfy the current season', async () => {
    await checked(
      supabase.from('rider_memberships').insert({
        id: IDS.membership,
        rider_id: IDS.rider,
        season: SEASON - 1,
        ccn_id: 102041,
        membership_type: 'Individual Membership',
        city: 'Toronto',
        country: 'Canada',
      }),
      'insert prior-season membership'
    )
    searchCCNMembership.mockResolvedValue({ found: false })

    const { registerForEvent } = await import('@/lib/actions/register')
    const result = await registerForEvent(buildRegistrationData({ eventId: IDS.scheduledEvent }))

    expect(result.success).toBe(false)
    expect(result.membershipError).toBe('no-membership')
    expect(result.membershipSeason).toBe(SEASON)
    expect(searchCCNMembership).toHaveBeenCalledWith('Test', 'Rider', SEASON)

    const { data: reg } = await supabase
      .from('registrations')
      .select('status')
      .eq('event_id', IDS.scheduledEvent)
      .eq('rider_id', IDS.rider)
      .single()
    expect(reg?.status).toBe('incomplete: membership')

    expect(sendEmail).toHaveBeenCalledTimes(1)
    assertEmailPayload(sendEmail, { membershipStatus: 'none', membershipSeason: SEASON })
  })
})

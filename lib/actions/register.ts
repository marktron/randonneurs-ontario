/**
 * Event Registration Server Actions
 *
 * This module handles all event registration logic including:
 * - Registering for scheduled events (brevets, populaires)
 * - Registering for permanent rides
 * - Finding or creating rider records
 * - Sending confirmation emails
 *
 * REGISTRATION FLOW:
 * 1. Validate input data
 * 2. Verify event exists and is open for registration
 * 3. Find existing rider by email OR create new rider
 * 4. Check for duplicate registration
 * 5. Create registration record
 * 6. Send confirmation email (async, non-blocking)
 * 7. Revalidate cache to update UI
 *
 * PERMANENT RIDES:
 * Permanent rides are self-scheduled events. When a rider registers:
 * 1. System creates an event record for that route/date if needed
 * 2. Multiple riders can share the same event if same route/date
 * 3. Registration closes at 8 p.m. Eastern the day before the ride
 *
 * The three entry points share one flow. Per-step logic lives in
 * `./registration/*`: input validation, rider resolution, and the
 * membership → register → email → revalidate tail (`finalizeRegistration`).
 * The functions below only do what genuinely differs: identifier validation,
 * event/route lookup, and assembling the base email payload.
 *
 * @see docs/DATA_LAYER.md for more on server actions
 */
'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { formatEventType } from '@/lib/utils'
import { fuzzyNameScore } from '@/lib/utils/fuzzy-match'
import { createTorontoDate } from '@/lib/brmTimes'
import { seasonOfEventDate } from '@/lib/season'
import { registrationSeasonBlock } from '@/lib/memberships/season-gate'
import { isRealChapterDbSlug } from '@/lib/chapter-config'
import { handleActionError, handleSupabaseError, logError } from '@/lib/errors'
import type {
  RiderUpdate,
  EventInsert,
  EventWithRelations,
  RouteWithChapter,
  RiderMergeInsert,
} from '@/types/queries'
import type { RiderMatchCandidate } from './rider-match'
import {
  emailFingerprint,
  logSilentDrop,
  formatEventDate,
  formatEventTime,
  buildRouteUrl,
} from './registration/helpers'
import {
  validateContactFields,
  isRegistrationRateLimited,
  REGISTRATION_RATE_LIMIT_ERROR,
  validateTeamNameLength,
  validateStartLocationLength,
  validateStartTime,
} from './registration/validation'
import {
  insertNewRider,
  findOrCreateRider,
  type FindOrCreateRiderMatchResult,
} from './registration/rider'
import { finalizeRegistration } from './registration/finalize'
import { requestRiderEmailChange } from '@/lib/riders/email-change'
import { formatRideName } from '@/lib/events/format'
import { createOrJoinPermanentEvent, type ResolveRideStart } from './registration/permanent-event'
import type { BaseEmailPayload } from './registration/types'
import { normalizeBrevetCardType, type BrevetCardType } from '@/lib/brevet-card'
import { loadRouteTrack } from '@/lib/data/route-track'
import { canonicalStart } from '@/lib/routeTrack'
import {
  permanentEventSlug,
  formatPermanentStartLocation,
  permanentStartMismatch,
} from '@/lib/permanent-start'

export interface RegistrationData {
  eventId: string
  firstName: string
  lastName: string
  email: string
  phone: string
  gender?: string
  shareRegistration: boolean
  notes?: string
  emergencyContactName: string
  emergencyContactPhone: string
  teamName?: string
  isTeamCaptain?: boolean
  /** Set once the rider has confirmed a suspected email typo. */
  emailConfirmed?: boolean
  /** Honeypot field — must be empty. Non-empty value means bot; we silently drop. */
  homepageUrl?: string
  /** Paper (default) or digital brevet card. Unrecognised values fall back to paper server-side. */
  brevetCardType?: BrevetCardType
}

/**
 * A permanent ride's start as stored when the rider-match dialog opened.
 * The form echoes it back unchanged so completion can refuse a ride whose
 * start has changed since.
 */
export interface PermanentRideStart {
  startTime: string | null
  offsetKm: number | null
}

export interface RegistrationResult {
  success: boolean
  error?: string
  /** Set when email not found but fuzzy name matches exist */
  needsRiderMatch?: boolean
  /** Potential rider matches for user to select from */
  matchCandidates?: RiderMatchCandidate[]
  /** Original form data to resubmit after selection */
  pendingData?: RegistrationData & { rideStart?: PermanentRideStart }
  /** Set when membership verification fails */
  membershipError?: 'no-membership' | 'trial-used'
  /** Season the membership was checked for; set whenever `membershipError` is. */
  membershipSeason?: number
  /**
   * Set when the submitted email looks like a typo of a common provider. The
   * form asks the rider to confirm and resubmits with `emailConfirmed: true`.
   */
  emailSuggestion?: string
  /**
   * Set when the rider picked in the match dialog already has a different
   * email on file. Their record was not changed; the address on file was
   * asked to confirm the new one.
   */
  emailChangePending?: boolean
}

// Fields shared by the scheduled-event confirmation email for a given event.
function eventEmailBase(
  event: EventWithRelations,
  fullName: string,
  normalizedEmail: string,
  notes?: string
): BaseEmailPayload {
  return {
    registrantName: fullName,
    registrantEmail: normalizedEmail,
    eventName: event.name,
    eventDate: formatEventDate(event.event_date),
    eventTime: formatEventTime(event.start_time),
    eventLocation:
      event.event_type === 'permanent'
        ? formatPermanentStartLocation(event)
        : event.start_location || 'TBD',
    eventDistance: event.distance_km,
    eventType: formatEventType(event.event_type),
    chapterName: event.chapters?.name || '',
    chapterSlug: event.chapters?.slug || '',
    routeUrl: buildRouteUrl(event.routes?.rwgps_id, event.routes?.rwgps_collection_id),
    notes: notes || undefined,
  }
}

// Real geographic chapter id for the membership lookup, or undefined when the
// event's chapter is not a real chapter (e.g. permanents/special programs).
function realChapterIdFor(
  chapterSlug: string | null | undefined,
  chapterId: string | null | undefined
): string | undefined {
  return isRealChapterDbSlug(chapterSlug) ? (chapterId ?? undefined) : undefined
}

// Shared event SELECT for the scheduled-event entry points.
const EVENT_SELECT = `
  id, slug, status, name, event_date, season, start_time,
  start_location, distance_km, event_type, chapter_id,
  direction, start_offset_km,
  chapters (slug, name),
  routes (slug, rwgps_id, rwgps_collection_id)
`

// ============================================================================
// SERVER ACTIONS
// ============================================================================

/**
 * Register a rider for a scheduled event (brevet, populaire, etc.)
 *
 * This is the main registration handler called from the registration form.
 * It handles the complete flow: validation → rider lookup/creation →
 * registration creation → email confirmation.
 *
 * @param data - Registration form data
 * @returns Success/error result
 */
export async function registerForEvent(data: RegistrationData): Promise<RegistrationResult> {
  // Silent honeypot guard. Bots that fill the hidden field see a success
  // response; no DB write happens and no email is sent.
  if (data.homepageUrl && data.homepageUrl.trim() !== '') {
    logSilentDrop('honeypot', 'registerForEvent', {
      eventId: data.eventId,
      emailHash: emailFingerprint(data.email),
    })
    return { success: true }
  }

  const { eventId, gender, shareRegistration, notes, teamName, isTeamCaptain } = data

  // Step 1: Validate required fields
  if (!eventId) {
    return { success: false, error: 'Missing required fields' }
  }

  const validation = validateContactFields(data)
  if (!validation.ok) {
    return { success: false, error: validation.error, emailSuggestion: validation.emailSuggestion }
  }
  const {
    trimmedFirstName,
    trimmedLastName,
    normalizedEmail,
    normalizedPhone,
    normalizedEmergencyPhone,
  } = validation.value
  const trimmedTeamName = teamName?.trim() || undefined

  const teamNameError = validateTeamNameLength(trimmedTeamName)
  if (teamNameError) {
    return { success: false, error: teamNameError }
  }

  // Rate limit: 10 registration attempts per email per 15 minutes
  if (isRegistrationRateLimited(normalizedEmail)) {
    return { success: false, error: REGISTRATION_RATE_LIMIT_ERROR }
  }

  // Block duplicate team names with a helpful message
  if (trimmedTeamName && isTeamCaptain) {
    const { data: existingTeam } = await getSupabaseAdmin()
      .from('registrations')
      .select('id')
      .eq('event_id', eventId)
      .ilike('team_name', trimmedTeamName)
      .eq('status', 'registered')
      .limit(1)
      .maybeSingle()

    if (existingTeam) {
      return {
        success: false,
        error: `A team named "${trimmedTeamName}" already exists. Use "Join team" to register with this team.`,
      }
    }
  }

  // Check if event exists and is scheduled (fetch details for confirmation email)
  const { data: eventData, error: eventError } = await getSupabaseAdmin()
    .from('events')
    .select(EVENT_SELECT)
    .eq('id', eventId)
    .single()

  if (eventError || !eventData) {
    return handleSupabaseError(
      eventError,
      { operation: 'registerForEvent.eventLookup', userMessage: 'Event not found' },
      'Event not found'
    )
  }

  const event = eventData as EventWithRelations

  if (event.status !== 'scheduled') {
    return { success: false, error: 'Registration is not open for this event' }
  }

  // Membership is verified for the event's own season; next-season events
  // stay closed until CCN is selling that season's memberships.
  const season = event.season ?? seasonOfEventDate(event.event_date)
  const seasonBlock = await registrationSeasonBlock(season)
  if (seasonBlock) {
    return { success: false, error: seasonBlock }
  }

  // Find or create rider, then run the shared finalization flow
  try {
    const riderResult = await findOrCreateRider(
      normalizedEmail,
      trimmedFirstName,
      trimmedLastName,
      gender,
      normalizedPhone,
      data.emergencyContactName.trim(),
      normalizedEmergencyPhone
    )

    if (!riderResult.success) {
      const matchResult = riderResult as FindOrCreateRiderMatchResult
      return {
        success: false,
        needsRiderMatch: true,
        matchCandidates: matchResult.matchCandidates,
        pendingData: data,
      }
    }

    return await finalizeRegistration({
      eventId,
      riderId: riderResult.riderId,
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      season,
      realChapterId: realChapterIdFor(event.chapters?.slug, event.chapter_id),
      shareRegistration,
      notes,
      teamName: trimmedTeamName,
      isTeamCaptain,
      brevetCardType: normalizeBrevetCardType(data.brevetCardType),
      emailBase: eventEmailBase(
        event,
        `${trimmedFirstName} ${trimmedLastName}`,
        normalizedEmail,
        notes
      ),
      duplicateMessage: 'You are already registered for this event',
      emailErrorOperation: 'registerForEvent.sendEmail',
      emailErrorContext: { eventId, email: normalizedEmail },
      revalidate: () => {
        revalidateTag('registrations', { expire: 0 })
        revalidateTag('events', { expire: 0 }) // Revalidate chapter calendar caches (registration counts)
        revalidateTag(`event-${event.slug}`, { expire: 0 })
        revalidatePath(`/register/${event.slug}`)
      },
    })
  } catch (error) {
    return handleActionError(error, { operation: 'registerForEvent' }, 'Registration failed')
  }
}

export interface PermanentRegistrationData {
  routeId: string
  eventDate: string // YYYY-MM-DD
  startTime: string // HH:MM
  startLocation?: string // Optional - only if different from route start
  /** Km along the posted route where the rider starts; requires startLocation as the place name. */
  startOffsetKm?: number | null
  direction: 'as_posted' | 'reversed'
  firstName: string
  lastName: string
  email: string
  phone: string
  gender?: string
  shareRegistration: boolean
  notes?: string
  emergencyContactName: string
  emergencyContactPhone: string
  /** Set once the rider has confirmed a suspected email typo. */
  emailConfirmed?: boolean
  /** Honeypot field — must be empty. Non-empty value means bot; we silently drop. */
  homepageUrl?: string
  /** Paper (default) or digital brevet card. Unrecognised values fall back to paper server-side. */
  brevetCardType?: BrevetCardType
}

export async function registerForPermanent(
  data: PermanentRegistrationData
): Promise<RegistrationResult> {
  if (data.homepageUrl && data.homepageUrl.trim() !== '') {
    logSilentDrop('honeypot', 'registerForPermanent', {
      routeId: data.routeId,
      eventDate: data.eventDate,
      emailHash: emailFingerprint(data.email),
    })
    return { success: true }
  }

  const {
    routeId,
    eventDate,
    startTime,
    startLocation,
    startOffsetKm,
    direction,
    gender,
    shareRegistration,
    notes,
  } = data

  // Validate required fields
  if (!routeId || !eventDate || !startTime) {
    return { success: false, error: 'Missing required fields' }
  }

  const startTimeError = validateStartTime(startTime)
  if (startTimeError) {
    return { success: false, error: startTimeError }
  }

  const validation = validateContactFields(data)
  if (!validation.ok) {
    return { success: false, error: validation.error, emailSuggestion: validation.emailSuggestion }
  }
  const {
    trimmedFirstName,
    trimmedLastName,
    normalizedEmail,
    normalizedPhone,
    normalizedEmergencyPhone,
  } = validation.value

  const startLocationError = validateStartLocationLength(startLocation?.trim())
  if (startLocationError) {
    return { success: false, error: startLocationError }
  }

  // Rate limit: 10 registration attempts per email per 15 minutes
  if (isRegistrationRateLimited(normalizedEmail)) {
    return { success: false, error: REGISTRATION_RATE_LIMIT_ERROR }
  }

  // Validate registration deadline: 8 p.m. Eastern the day before the ride
  const [eyear, emonth, eday] = eventDate.split('-').map(Number)
  const deadline = createTorontoDate(eyear, emonth - 1, eday - 1, 20, 0)

  if (new Date() > deadline) {
    return {
      success: false,
      error: 'Registration for permanent rides closes at 8 p.m. Eastern the day before the ride',
    }
  }

  // Next-season gate, before the route lookup so a blocked date never
  // creates an event row.
  const season = seasonOfEventDate(eventDate)
  const seasonBlock = await registrationSeasonBlock(season)
  if (seasonBlock) {
    return { success: false, error: seasonBlock }
  }

  // Fetch route details
  const { data: routeData, error: routeError } = await getSupabaseAdmin()
    .from('routes')
    .select(
      `
      id, name, slug, distance_km, chapter_id, rwgps_id, rwgps_collection_id,
      chapters (slug, name)
    `
    )
    .eq('id', routeId)
    .eq('is_active', true)
    .single()

  if (routeError || !routeData) {
    return handleSupabaseError(
      routeError,
      { operation: 'registerForPermanent.routeLookup' },
      'Route not found or is not active'
    )
  }

  const route = routeData as RouteWithChapter

  if (!route.chapter_id) {
    return { success: false, error: 'Route does not have an assigned chapter' }
  }

  // Generate event name and slug (reversed rides get a distinct slug)
  const eventName = direction === 'reversed' ? `${route.name} (Reversed)` : route.name
  const eventSlug = permanentEventSlug(route.slug, eventDate, direction)

  const baseEvent: EventInsert = {
    slug: eventSlug,
    name: eventName,
    event_type: 'permanent',
    status: 'scheduled',
    route_id: route.id,
    chapter_id: route.chapter_id,
    distance_km: route.distance_km || 0,
    event_date: eventDate,
    direction: direction === 'reversed' ? 'reversed' : 'as_posted',
  }

  // Place the alternate start on the route's track. Only needed to create a
  // ride or take one over; joining compares the stored start. The client
  // sends only a distance; coordinates always come from the track.
  const resolveStart: ResolveRideStart = async () => {
    const posted = { start_location: null, start_offset_km: null, start_lat: null, start_lng: null }
    if (startOffsetKm == null) return { ok: true, start: posted }
    const track = route.rwgps_id ? await loadRouteTrack(route.rwgps_id) : null
    if (!track) {
      return {
        ok: false,
        error:
          'We could not load the route map to place your start. Try again, or register from the posted start.',
      }
    }
    if (!track.isLoop) {
      return { ok: false, error: 'An alternate start is only available on loop routes' }
    }
    // Null when the point is the posted start itself: no alternate start.
    const start = canonicalStart(track, startOffsetKm)
    if (!start) return { ok: true, start: posted }
    const name = startLocation?.trim()
    if (!name) return { ok: false, error: 'Please name your start location' }
    return {
      ok: true,
      start: {
        start_location: name,
        start_offset_km: start.offsetKm,
        start_lat: start.lat,
        start_lng: start.lng,
      },
    }
  }

  // An offset under 0.1 km is the posted start, as on the track.
  const requestedOffsetKm =
    startOffsetKm != null && Number.isFinite(startOffsetKm) && Math.round(startOffsetKm * 10) >= 1
      ? startOffsetKm
      : null

  // One ride per route, date and direction: join it only on the same start.
  const rideResult = await createOrJoinPermanentEvent(
    baseEvent,
    { startTime, offsetKm: requestedOffsetKm },
    resolveStart
  )
  if (!rideResult.ok) {
    if (rideResult.cause) {
      return handleSupabaseError(
        rideResult.cause as Parameters<typeof handleSupabaseError>[0],
        { operation: 'registerForPermanent.createEvent', context: { routeId, eventSlug } },
        rideResult.error
      )
    }
    return { success: false, error: rideResult.error }
  }
  const ride = rideResult.event
  const eventId = ride.id

  // Find or create rider, then run the shared finalization flow
  try {
    const riderResult = await findOrCreateRider(
      normalizedEmail,
      trimmedFirstName,
      trimmedLastName,
      gender,
      normalizedPhone,
      data.emergencyContactName.trim(),
      normalizedEmergencyPhone
    )

    if (!riderResult.success) {
      const matchResult = riderResult as FindOrCreateRiderMatchResult
      return {
        success: false,
        needsRiderMatch: true,
        matchCandidates: matchResult.matchCandidates,
        pendingData: {
          eventId, // Event has already been created/found at this point
          firstName: trimmedFirstName,
          lastName: trimmedLastName,
          email: data.email,
          phone: data.phone,
          gender,
          shareRegistration,
          notes,
          emergencyContactName: data.emergencyContactName,
          emergencyContactPhone: data.emergencyContactPhone,
          brevetCardType: data.brevetCardType,
          rideStart: { startTime: ride.start_time, offsetKm: ride.start_offset_km },
        },
      }
    }

    return await finalizeRegistration({
      eventId,
      riderId: riderResult.riderId,
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      season,
      // Permanent rides use the route's chapter — only pass if it's a real chapter
      realChapterId: realChapterIdFor(route.chapters?.slug, route.chapter_id),
      shareRegistration,
      notes,
      brevetCardType: normalizeBrevetCardType(data.brevetCardType),
      // Permanents have no teams; leave team fields unset.
      emailBase: {
        registrantName: `${trimmedFirstName} ${trimmedLastName}`,
        registrantEmail: normalizedEmail,
        eventName,
        eventDate: formatEventDate(eventDate),
        eventTime: formatEventTime(ride.start_time),
        eventLocation: formatPermanentStartLocation(ride),
        eventDistance: route.distance_km || 0,
        eventType: 'Permanent',
        chapterName: route.chapters?.name || '',
        chapterSlug: route.chapters?.slug || '',
        routeUrl: buildRouteUrl(route.rwgps_id, route.rwgps_collection_id),
        notes: notes || undefined,
      },
      duplicateMessage: 'You are already registered for this permanent ride',
      emailErrorOperation: 'registerForPermanent.sendEmail',
      emailErrorContext: { routeId, email: normalizedEmail },
      revalidate: () => {
        revalidateTag('registrations', { expire: 0 })
        revalidateTag('events', { expire: 0 }) // Revalidate events cache (used by getPermanentEvents)
        revalidateTag('permanents', { expire: 0 }) // Revalidate permanents calendar cache
        revalidateTag(`event-${eventSlug}`, { expire: 0 })
        revalidatePath(`/register/${eventSlug}`)
        revalidatePath('/calendar/permanents')
      },
    })
  } catch (error) {
    return handleActionError(error, { operation: 'registerForPermanent' }, 'Registration failed')
  }
}

// ============================================================================
// COMPLETE REGISTRATION WITH SELECTED RIDER
// ============================================================================

export interface CompleteRegistrationData {
  eventId: string
  selectedRiderId: string | null // null = create new rider
  firstName: string
  lastName: string
  email: string
  phone: string
  gender?: string
  shareRegistration: boolean
  notes?: string
  emergencyContactName: string
  emergencyContactPhone: string
  teamName?: string
  isTeamCaptain?: boolean
  /** Set once the rider has confirmed a suspected email typo. */
  emailConfirmed?: boolean
  /** Honeypot field — must be empty. Non-empty value means bot; we silently drop. */
  homepageUrl?: string
  /** Paper (default) or digital brevet card. Unrecognised values fall back to paper server-side. */
  brevetCardType?: BrevetCardType
  /** Echoed from `pendingData` for a permanent; the start the rider agreed to. */
  rideStart?: PermanentRideStart
}

/**
 * Complete a registration after user has selected a rider from fuzzy matches.
 * Called when email wasn't found and user chose from potential matches.
 *
 * If selectedRiderId is provided:
 * - Updates that rider's email/name/gender
 * - Creates audit log entry in rider_merges
 * - Uses that rider for registration
 *
 * If selectedRiderId is null:
 * - Creates a new rider (user confirmed they're new)
 */
export async function completeRegistrationWithRider(
  data: CompleteRegistrationData
): Promise<RegistrationResult> {
  if (data.homepageUrl && data.homepageUrl.trim() !== '') {
    logSilentDrop('honeypot', 'completeRegistrationWithRider', {
      eventId: data.eventId,
      emailHash: emailFingerprint(data.email),
    })
    return { success: true }
  }

  const { eventId, selectedRiderId, gender, shareRegistration, notes, teamName, isTeamCaptain } =
    data

  // Validate required fields
  if (!eventId) {
    return { success: false, error: 'Missing required fields' }
  }

  const validation = validateContactFields(data)
  if (!validation.ok) {
    return { success: false, error: validation.error, emailSuggestion: validation.emailSuggestion }
  }
  const {
    trimmedFirstName,
    trimmedLastName,
    normalizedEmail,
    normalizedPhone,
    normalizedEmergencyPhone,
  } = validation.value
  const parsedGender = gender === 'M' || gender === 'F' || gender === 'X' ? gender : null
  const trimmedTeamName = teamName?.trim() || undefined

  const teamNameError = validateTeamNameLength(trimmedTeamName)
  if (teamNameError) {
    return { success: false, error: teamNameError }
  }

  // Rate limit: shared with the other entry points so this path can't be used
  // to get around the per-email cap.
  if (isRegistrationRateLimited(normalizedEmail)) {
    return { success: false, error: REGISTRATION_RATE_LIMIT_ERROR }
  }

  // All DB work is wrapped so any helper throw (insertNewRider,
  // createRegistrationRecord) becomes a clean ActionResult with Sentry logging,
  // matching registerForEvent / registerForPermanent.
  try {
    // Check if event exists and is scheduled
    const { data: eventData, error: eventError } = await getSupabaseAdmin()
      .from('events')
      .select(EVENT_SELECT)
      .eq('id', eventId)
      .single()

    if (eventError || !eventData) {
      return { success: false, error: 'Event not found' }
    }

    const event = eventData as EventWithRelations

    if (event.status !== 'scheduled') {
      return { success: false, error: 'Registration is not open for this event' }
    }

    // Same next-season gate as registerForEvent, before any rider write.
    const season = event.season ?? seasonOfEventDate(event.event_date)
    const seasonBlock = await registrationSeasonBlock(season)
    if (seasonBlock) {
      return { success: false, error: seasonBlock }
    }

    // The ride may have been taken over while the rider was choosing a match.
    if (event.event_type === 'permanent' && data.rideStart) {
      const mismatch = permanentStartMismatch(event, data.rideStart)
      if (mismatch) return { success: false, error: mismatch }
    }

    let riderId: string
    let emailChangePending = false

    if (selectedRiderId) {
      // The id comes from the browser, so nothing about it is trusted: the
      // rider must be one the match search could have offered (not hidden,
      // name close to the submitted one), and a name is only enough to link
      // a ride. See docs/registration-forms.md, "Rider match claims".
      riderId = selectedRiderId

      const { data: currentRider, error: fetchError } = await getSupabaseAdmin()
        .from('riders')
        .select('first_name, last_name, email, hidden')
        .eq('id', selectedRiderId)
        .single()

      const rider = currentRider as {
        first_name: string
        last_name: string
        email: string | null
        hidden: boolean | null
      } | null

      // A hidden rider is never offered by the match search, so selecting
      // one is not something the dialog can do. Same message as a bad id.
      if (fetchError || !rider || rider.hidden) {
        return { success: false, error: 'Selected rider not found' }
      }

      const nameScore = fuzzyNameScore(
        trimmedFirstName,
        trimmedLastName,
        rider.first_name,
        rider.last_name
      )
      if (nameScore < 0.7) {
        return { success: false, error: 'Selected rider does not match the submitted name' }
      }

      const emailOnFile = rider.email?.trim() || null

      if (emailOnFile && emailOnFile.toLowerCase() !== normalizedEmail) {
        // The rider already has an email and this is a different one. Link
        // the registration, change nothing on the rider, and ask the address
        // on file to confirm. Awaited so the request row exists before the
        // success message promises an email.
        await requestRiderEmailChange({
          riderId: selectedRiderId,
          riderFirstName: rider.first_name,
          currentEmail: emailOnFile,
          newEmail: normalizedEmail,
          rideName: formatRideName(event.name, event.distance_km),
          chapterSlug: event.chapters?.slug ?? null,
        })
        emailChangePending = true
      } else {
        if (!emailOnFile) {
          // Claiming a historical record that has no email. Log what was
          // submitted against what was stored; the stored name is kept.
          const mergeInsert: RiderMergeInsert = {
            rider_id: selectedRiderId,
            submitted_first_name: trimmedFirstName,
            submitted_last_name: trimmedLastName,
            submitted_email: normalizedEmail,
            previous_first_name: rider.first_name,
            previous_last_name: rider.last_name,
            previous_email: rider.email,
            merge_source: 'registration',
          }
          await getSupabaseAdmin().from('rider_merges').insert(mergeInsert)
        }

        // Contact details only, never the name. Gender is written only when
        // the form sent one, so a blank optional field cannot erase it.
        const updateData: RiderUpdate = {
          email: normalizedEmail,
          phone: normalizedPhone || null,
          emergency_contact_name: data.emergencyContactName?.trim() || null,
          emergency_contact_phone: normalizedEmergencyPhone || null,
          ...(parsedGender ? { gender: parsedGender } : {}),
        }
        let update = getSupabaseAdmin().from('riders').update(updateData).eq('id', selectedRiderId)
        // Only fill an email that is still empty: if a concurrent claim set
        // one first, this write must not replace it.
        if (!emailOnFile) update = update.is('email', null)
        const { error: updateError } = await update

        // Surface (don't throw) — the rider already exists, so registration can
        // proceed; log the failed write so a schema/RLS problem doesn't pass
        // silently.
        if (updateError) {
          logError(updateError, {
            operation: 'registerForEvent.updateMatchedRider',
            context: { riderId: selectedRiderId, supabaseCode: updateError.code },
          })
        }
      }
    } else {
      // User confirmed they're a new rider - create new rider record.
      // insertNewRider logs to Sentry and throws on failure; surface a friendly message.
      try {
        const newRider = await insertNewRider({
          first_name: trimmedFirstName,
          last_name: trimmedLastName,
          email: normalizedEmail,
          gender: parsedGender,
          phone: normalizedPhone || null,
          emergency_contact_name: data.emergencyContactName?.trim() || null,
          emergency_contact_phone: normalizedEmergencyPhone || null,
        })
        riderId = newRider.id
      } catch {
        return { success: false, error: 'Failed to create rider profile' }
      }
    }

    const result = await finalizeRegistration({
      eventId,
      riderId,
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      season,
      realChapterId: realChapterIdFor(event.chapters?.slug, event.chapter_id),
      shareRegistration,
      notes,
      teamName: trimmedTeamName,
      isTeamCaptain,
      brevetCardType: normalizeBrevetCardType(data.brevetCardType),
      emailBase: eventEmailBase(
        event,
        `${trimmedFirstName} ${trimmedLastName}`,
        normalizedEmail,
        notes
      ),
      duplicateMessage: 'You are already registered for this event',
      emailErrorOperation: 'completeRegistrationWithRider.sendEmail',
      emailErrorContext: { eventId, email: normalizedEmail },
      revalidate: () => {
        revalidateTag('registrations', { expire: 0 })
        revalidateTag('events', { expire: 0 }) // Revalidate chapter calendar caches (registration counts)
        revalidateTag(`event-${event.slug}`, { expire: 0 })
        revalidatePath(`/register/${event.slug}`)
      },
    })
    return emailChangePending ? { ...result, emailChangePending: true } : result
  } catch (error) {
    return handleActionError(
      error,
      { operation: 'completeRegistrationWithRider' },
      'Registration failed'
    )
  }
}

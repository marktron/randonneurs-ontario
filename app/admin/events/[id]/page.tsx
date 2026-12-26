import { requireAdmin } from '@/lib/auth/get-admin'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { getFirstTimeRiderIds } from '@/lib/data/first-time-riders'
import { parseLocalDate } from '@/lib/utils'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, FileText, Pencil, Calendar, Clock, Users, Stamp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EventResultsManager } from '@/components/admin/event-results-manager'
import { EventStatusSelect } from '@/components/admin/event-status-select'
import { EventDeleteButton } from '@/components/admin/event-delete-button'
import { SendResultRemindersButton } from '@/components/admin/send-result-reminders-button'
import { getEventCheckinsForAdmin } from '@/lib/actions/control-checkins'
import { getEventControlsForAdmin } from '@/lib/actions/event-controls'
import { getEventTrackChecksForAdmin } from '@/lib/actions/result-track-checks'
import { buildCheckinEvidence } from '@/lib/checkin-evidence'
import { buildBackUrl } from '@/lib/admin/event-list-urls'
import type { EventStatus } from '@/lib/actions/events'
import type {
  EventDetailForAdmin,
  RegistrationWithRiderForAdmin,
  ResultWithRiderForAdmin,
  CancelledRegistrationForAdmin,
} from '@/types/queries'

async function getEventDetails(eventId: string): Promise<EventDetailForAdmin | null> {
  const { data: event } = await getSupabaseAdmin()
    .from('events')
    .select(
      `
      id,
      name,
      event_date,
      start_time,
      distance_km,
      event_type,
      status,
      season,
      erw_event_id,
      erw_canonical_url,
      description,
      chapters (id, name)
    `
    )
    .eq('id', eventId)
    .single()

  return event as EventDetailForAdmin | null
}

async function getRegistrations(eventId: string): Promise<RegistrationWithRiderForAdmin[]> {
  const { data } = await getSupabaseAdmin()
    .from('registrations')
    .select(
      `
      id,
      rider_id,
      registered_at,
      status,
      notes,
      team_name,
      is_team_captain,
      share_registration,
      brevet_card_type,
      riders (id, first_name, last_name, email, phone, emergency_contact_name, emergency_contact_phone, rider_memberships (membership_type, season))
    `
    )
    .eq('event_id', eventId)
    .in('status', ['registered', 'incomplete: membership'])
    .order('registered_at', { ascending: true })

  return (data as RegistrationWithRiderForAdmin[]) ?? []
}

async function getCancelledRegistrations(
  eventId: string
): Promise<CancelledRegistrationForAdmin[]> {
  const { data } = await getSupabaseAdmin()
    .from('registrations')
    .select(
      `
      id,
      rider_id,
      cancelled_at,
      riders (first_name, last_name, email)
    `
    )
    .eq('event_id', eventId)
    .eq('status', 'cancelled')
    .order('cancelled_at', { ascending: true })

  return (data as CancelledRegistrationForAdmin[]) ?? []
}

async function getResults(eventId: string): Promise<ResultWithRiderForAdmin[]> {
  const { data } = await getSupabaseAdmin()
    .from('results')
    .select(
      `
      id,
      rider_id,
      finish_time,
      status,
      team_name,
      distance_km,
      note,
      gpx_url,
      gpx_file_path,
      control_card_front_path,
      control_card_back_path,
      rider_notes,
      submitted_at,
      submission_token,
      riders (id, first_name, last_name, email)
    `
    )
    .eq('event_id', eventId)
    .order('finish_time', { ascending: true, nullsFirst: false })

  return (data as ResultWithRiderForAdmin[]) ?? []
}

interface EventPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{
    from_season?: string
    from_chapter?: string
    from_when?: string
    from_view?: string
  }>
}

export default async function EventDetailPage({ params, searchParams }: EventPageProps) {
  const [{ id }, search] = await Promise.all([params, searchParams])
  await requireAdmin()
  const backUrl = buildBackUrl(
    search.from_season,
    search.from_chapter,
    search.from_when,
    search.from_view
  )

  const [
    event,
    registrations,
    cancelledRegistrations,
    results,
    controlsResult,
    checkinsResult,
    trackChecksResult,
  ] = await Promise.all([
    getEventDetails(id),
    getRegistrations(id),
    getCancelledRegistrations(id),
    getResults(id),
    getEventControlsForAdmin(id),
    getEventCheckinsForAdmin(id),
    getEventTrackChecksForAdmin(id),
  ])

  if (!event) {
    notFound()
  }

  const checkinEvidence = buildCheckinEvidence(
    controlsResult.success && controlsResult.data ? controlsResult.data : [],
    checkinsResult.success && checkinsResult.data ? checkinsResult.data : []
  )

  // Submitted events are frozen: updateEvent and deleteEvent refuse them, so
  // the page offers neither. See docs/guide.md "Correcting a submitted event".
  const isSubmitted = event.status === 'submitted'

  const participantRiderIds = Array.from(
    new Set([...registrations.map((r) => r.rider_id), ...results.map((r) => r.rider_id)])
  )
  const firstTimeRiderIds = await getFirstTimeRiderIds(id, participantRiderIds)

  // Riders who will actually receive a reminder email: registered, result still
  // pending with a submission token, and an email address on file
  const remindableRiderIds = new Set(
    results.filter((r) => r.status === 'pending' && r.submission_token).map((r) => r.rider_id)
  )
  const pendingReminderCount = registrations.filter(
    (r) => r.status === 'registered' && remindableRiderIds.has(r.rider_id) && r.riders?.email
  ).length

  return (
    <div className="space-y-6">
      <Link
        href={backUrl}
        className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4 mr-1" />
        Back to Events
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">{event.name}</h1>
          <p className="text-muted-foreground">
            {event.chapters?.name} &middot; {event.distance_km}km {event.event_type}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isSubmitted && (
            <Button variant="outline" asChild>
              <Link href={`/admin/events/${event.id}/edit`}>
                <Pencil className="h-4 w-4 mr-2" />
                Edit
              </Link>
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link href={`/admin/events/${event.id}/control-cards`}>
              <FileText className="h-4 w-4 mr-2" />
              Paper Cards
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/admin/events/${event.id}/brevet-card`}>
              <Stamp className="h-4 w-4 mr-2" />
              Digital Cards
            </Link>
          </Button>
          {event.status === 'completed' && (
            <SendResultRemindersButton
              eventId={event.id}
              eventName={event.name}
              pendingCount={pendingReminderCount}
            />
          )}
          <EventStatusSelect
            eventId={event.id}
            initialStatus={event.status as EventStatus}
            resultsCount={results.length}
            initialDescription={event.description ?? null}
          />
          {!isSubmitted && (
            <EventDeleteButton
              eventId={event.id}
              eventName={event.name}
              isPastEvent={event.event_date < new Date().toISOString().split('T')[0]}
              registrationsCount={registrations.length}
            />
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4" />
          <span>
            {parseLocalDate(event.event_date).toLocaleDateString('en-CA', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4" />
          <span>{event.start_time?.slice(0, 5) || 'TBD'}</span>
        </div>
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4" />
          <span>
            {(() => {
              const registeredRiderIds = new Set(registrations.map((r) => r.rider_id))
              const resultsOnlyCount = results.filter(
                (r) => !registeredRiderIds.has(r.rider_id)
              ).length
              const total = registrations.length + resultsOnlyCount
              const submittedCount = results.filter(
                (r) => r.status && r.status !== 'pending'
              ).length
              return `${submittedCount} ${submittedCount === 1 ? 'result' : 'results'} / ${total} ${total === 1 ? 'rider' : 'riders'}`
            })()}
          </span>
        </div>
      </div>

      <EventResultsManager
        eventId={event.id}
        eventName={event.name}
        eventDate={event.event_date}
        eventType={event.event_type}
        eventStatus={event.status}
        isPastEvent={event.event_date < new Date().toISOString().split('T')[0]}
        season={event.season}
        distanceKm={event.distance_km}
        registrations={registrations}
        cancelledRegistrations={cancelledRegistrations}
        results={results}
        firstTimeRiderIds={firstTimeRiderIds}
        checkinEvidence={checkinEvidence}
        trackChecks={
          trackChecksResult.success && trackChecksResult.data ? trackChecksResult.data : {}
        }
      />
    </div>
  )
}

import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { closeHours, createTorontoDate } from '@/lib/brmTimes'
import { getAcpTimeLimitMinutes } from '@/lib/events/finish-time'
import { createPendingResultsAndSendEmails } from '@/lib/events/complete-event'
import { authorizeCronRequest } from '@/lib/cron-auth'
import { logError } from '@/lib/errors'
import type { EventForCronCompletion, EventUpdate } from '@/types/queries'

/**
 * Cron endpoint to automatically mark events as 'completed' once their
 * closing time has passed, and send result submission emails to riders.
 *
 * Closing time is event_date + start_time + the event's time limit (see
 * completionLimitMinutes).
 * All times are interpreted as Toronto timezone (America/Toronto).
 *
 * This endpoint is called by pg_cron (see supabase/migrations/20261110120000_app_cron_triggers.sql),
 * with .github/workflows/complete-events.yml as a backstop schedule.
 * It requires the CRON_SECRET environment variable for authentication.
 */

const DEFAULT_START_TIME = '08:00' // 8am default if no start time specified

type CronEvent = EventForCronCompletion & { event_type: string | null }

const FLECHE_LIMIT_MIN = 24 * 60

/**
 * Minutes after the start at which an event is over.
 *
 * This is the event's time limit, not `closeHours(distance)`. closeHours is
 * the speed at which intermediate controls close; at the finish it gives
 * 13h20 for a 200 and 26h40 for a 400, where the limits are 13h30 and 27h00,
 * and completing an event creates pending results and emails every rider
 * while some are still on the road.
 */
function completionLimitMinutes(event: CronEvent): number {
  // A flèche is 24 hours whatever distance the team rides.
  if (event.event_type === 'fleche') return FLECHE_LIMIT_MIN
  // Under 200 km there is no ACP limit and the club rule is undecided (#186),
  // so these keep the closing-speed cutoff they have always had.
  if (event.distance_km < 200) return closeHours(event.distance_km) * 60
  return getAcpTimeLimitMinutes(event.distance_km)
}

function calculateClosingTime(event: CronEvent): Date {
  const { event_date, start_time } = event

  // Parse event date and start time
  const [year, month, day] = event_date.split('-').map(Number)
  const [hours, minutes] = (start_time || DEFAULT_START_TIME).split(':').map(Number)

  // Create start datetime in Toronto timezone (handles EST/EDT correctly)
  const startDate = createTorontoDate(year, month - 1, day, hours, minutes)

  const closingMinutes = completionLimitMinutes(event)
  const closingDate = new Date(startDate.getTime() + closingMinutes * 60 * 1000)

  return closingDate
}

export async function GET(request: Request) {
  // Verify cron secret for authentication
  const authError = authorizeCronRequest(request, 'complete-events')
  if (authError) {
    return authError
  }

  try {
    const supabase = getSupabaseAdmin()
    const now = new Date()

    // Fetch all scheduled events (exclude cancelled and already completed/submitted)
    const { data: events, error: fetchError } = await supabase
      .from('events')
      .select('id, name, event_date, start_time, distance_km, event_type, chapters(name, slug)')
      .eq('status', 'scheduled')

    if (fetchError) {
      logError(fetchError, { operation: 'complete-events.fetchEvents' })
      return NextResponse.json({ error: 'Failed to fetch events' }, { status: 500 })
    }

    const scheduledEvents = (events || []) as CronEvent[]
    const completedEvents: {
      id: string
      name: string
      resultsCreated: number
      emailsSent: number
    }[] = []
    const errors: { id: string; name: string; error: string }[] = []

    // Check each event and mark as completed if closing time has passed
    for (const event of scheduledEvents) {
      const closingTime = calculateClosingTime(event)

      if (now > closingTime) {
        // Atomically set status to 'completed' only if still 'scheduled'.
        // This prevents duplicate processing if two cron runs overlap.
        const updateData: EventUpdate = { status: 'completed' }
        const { data: updated, error: updateError } = await supabase
          .from('events')
          .update(updateData)
          .eq('id', event.id)
          .eq('status', 'scheduled')
          .select('id')
          .maybeSingle()

        if (updateError) {
          logError(updateError, {
            operation: 'complete-events.updateEvent',
            context: { eventId: event.id },
          })
          errors.push({ id: event.id, name: event.name, error: updateError.message })
          continue
        }

        if (!updated) {
          // Another run already completed this event — skip it
          continue
        }

        console.log(`Auto-completed event: ${event.name} (${event.id})`)

        // Create pending results and send emails
        const {
          resultsCreated,
          emailsSent,
          errors: resultErrors,
        } = await createPendingResultsAndSendEmails(event)

        completedEvents.push({
          id: event.id,
          name: event.name,
          resultsCreated,
          emailsSent,
        })

        // Add any result creation errors
        for (const err of resultErrors) {
          errors.push({ id: event.id, name: event.name, error: err })
        }
      }
    }

    // A completed event must drop off the public calendars. Those listings
    // are cached under these tags and nothing else here busts them.
    if (completedEvents.length > 0) {
      revalidateTag('events', { expire: 0 })
      revalidateTag('permanents', { expire: 0 })
    }

    return NextResponse.json({
      success: true,
      checked: scheduledEvents.length,
      completed: completedEvents.length,
      completedEvents,
      errors: errors.length > 0 ? errors : undefined,
    })
  } catch (error) {
    logError(error, { operation: 'complete-events' })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { getTestSupabase, checked } from '../helpers/supabase'
import { TORONTO_CHAPTER_ID } from '../registration/helpers'
import { checkInAtControl } from '@/lib/actions/brevet-card'
import { computeEventStart } from '@/lib/brevet-card'
import { resetRateLimitStores } from '@/lib/rate-limit'

/**
 * Issue #161: a rider taps controls with no signal, and the queued taps reach
 * the server only after the check-in acceptance window has closed. Those
 * check-ins must be stored and flagged, not rejected.
 */

const IDS = {
  rider: '00000000-1b0d-4000-a000-000000000001',
  event: '00000000-1b0d-4000-a000-000000000002',
  controlStart: '00000000-1b0d-4000-a000-000000000003',
  controlMid: '00000000-1b0d-4000-a000-000000000004',
  controlFinish: '00000000-1b0d-4000-a000-000000000005',
  registration: '00000000-1b0d-4000-a000-000000000006',
}

const RIDER_EMAIL = 'inttest-late-sync@example.com'

// A 200 that started 30 hours ago: its acceptance window (13h30 + 6h after
// the start) closed more than ten hours ago. Computed from now, never fixed.
const RIDE_STARTED_AGO_MS = 30 * 60 * 60 * 1000

function torontoParts(at: Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Toronto',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value])
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  }
}

async function cleanup(supabase: ReturnType<typeof getTestSupabase>) {
  await supabase.from('control_checkins').delete().eq('registration_id', IDS.registration)
  await supabase.from('event_controls').delete().eq('event_id', IDS.event)
  await supabase.from('results').delete().eq('event_id', IDS.event)
  await supabase.from('registrations').delete().eq('event_id', IDS.event)
  await supabase.from('events').delete().eq('id', IDS.event)
  await supabase.from('riders').delete().eq('id', IDS.rider)
  await supabase.from('riders').delete().ilike('email', RIDER_EMAIL)
}

describe('offline check-ins that sync after the window closed (real DB)', () => {
  const supabase = getTestSupabase()
  let token: string
  let rideStart: Date

  beforeAll(async () => {
    await cleanup(supabase)

    const started = torontoParts(new Date(Date.now() - RIDE_STARTED_AGO_MS))
    rideStart = computeEventStart(started.date, started.time)

    await checked(
      supabase.from('riders').insert({
        id: IDS.rider,
        slug: 'inttest-late-sync-rider',
        first_name: 'Late',
        last_name: 'Syncer',
        email: RIDER_EMAIL,
      }),
      'insert rider'
    )
    await checked(
      supabase.from('events').insert({
        id: IDS.event,
        slug: `inttest-late-sync-${started.date}`,
        chapter_id: TORONTO_CHAPTER_ID,
        name: 'IntTest Late Sync 200',
        event_type: 'brevet',
        distance_km: 200,
        event_date: started.date,
        start_time: started.time,
        status: 'completed',
      }),
      'insert event'
    )
    const control = (id: string, position: number, name: string, distanceKm: number) => ({
      id,
      event_id: IDS.event,
      position,
      name,
      distance_km: distanceKm,
      radius_m: 500,
    })
    await checked(
      supabase
        .from('event_controls')
        .insert([
          control(IDS.controlStart, 1, 'Start', 0),
          control(IDS.controlMid, 2, 'Mid Control', 100),
          control(IDS.controlFinish, 3, 'Finish', 200),
        ]),
      'insert controls'
    )
    await checked(
      supabase.from('registrations').insert({
        id: IDS.registration,
        event_id: IDS.event,
        rider_id: IDS.rider,
        status: 'registered',
      }),
      'insert registration'
    )
    const reg = await checked(
      supabase.from('registrations').select('management_token').eq('id', IDS.registration).single(),
      'read management token'
    )
    token = (reg as { management_token: string }).management_token
  })

  afterEach(async () => {
    resetRateLimitStores()
    await supabase.from('control_checkins').delete().eq('registration_id', IDS.registration)
  })

  afterAll(async () => {
    await cleanup(supabase)
  })

  it('stores a tap from during the ride and flags it as a late sync', async () => {
    // Tapped at the 100 km control six hours in, uploaded the next day.
    const tappedAt = new Date(rideStart.getTime() + 6 * 60 * 60 * 1000)

    const result = await checkInAtControl(token, {
      controlId: IDS.controlMid,
      checkedInAt: tappedAt.toISOString(),
    })

    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.data!.checkin.flags.lateSync).toBe(true)

    const rows = (await checked(
      supabase
        .from('control_checkins')
        .select('control_id, checked_in_at')
        .eq('registration_id', IDS.registration),
      'read stored check-ins'
    )) as { control_id: string; checked_in_at: string }[]
    expect(rows).toHaveLength(1)
    expect(rows[0].control_id).toBe(IDS.controlMid)
    expect(new Date(rows[0].checked_in_at).getTime()).toBe(tappedAt.getTime())
  })

  it('still rejects a tap made now, after check-ins closed', async () => {
    const result = await checkInAtControl(token, {
      controlId: IDS.controlMid,
      checkedInAt: new Date().toISOString(),
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/after check-ins closed/i)

    const rows = (await checked(
      supabase.from('control_checkins').select('id').eq('registration_id', IDS.registration),
      'read stored check-ins'
    )) as { id: string }[]
    expect(rows).toHaveLength(0)
  })
})

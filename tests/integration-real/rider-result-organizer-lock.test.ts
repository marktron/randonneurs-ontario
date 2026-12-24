import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID, daysFromNow } from './registration/helpers'
import { getResultByToken, submitRiderResult } from '@/lib/actions/rider-results'
import { createBulkResults, createResult, updateResult } from '@/lib/actions/results'
import { seasonOfEventDate } from '@/lib/season'

/**
 * A rider's result link must not overwrite a result the organizer has ruled on.
 *
 * `submitRiderResult` is unauthenticated: the token in the rider's email is
 * the only check. Until the event is submitted to ACP it used to accept any
 * status for any row, so a rider marked OTL, DQ or DNF by the organizer could
 * set themselves back to finished and collect the awards that follow.
 *
 * The rider may write a row that is still pending, that the digital card
 * pre-filled, or that they submitted themselves, as long as the organizer has
 * not written to it since. `results.organizer_edited_at` records that.
 */

// Admin actions run with no auth session, and the audit log has a NOT NULL FK
// to admins(id). Mock both so the actions run against the real DB.
vi.mock('@/lib/auth/get-admin', () => ({
  getAdmin: vi.fn(async () => ({ id: '00000000-7e58-4000-a000-0000000000ad' })),
  requireAdmin: vi.fn(async () => ({ id: '00000000-7e58-4000-a000-0000000000ad' })),
}))
vi.mock('@/lib/audit-log', () => ({
  logAuditEvent: vi.fn(async () => {}),
}))

const IDS = {
  route: '7c000000-0000-4000-8000-000000000001',
  event: '7c000000-0000-4000-8000-000000000002',
  rider: '7c000000-0000-4000-8000-000000000003',
  riderTwo: '7c000000-0000-4000-8000-000000000004',
  result: '7c000000-0000-4000-8000-000000000005',
}
const TOKEN = '7c000000-0000-4000-8000-0000000000aa'
const RIDER_IDS = [IDS.rider, IDS.riderTwo]
const ROUTE_SLUG = 'inttest-orglock-route'
const EVENT_SLUG = 'inttest-orglock-event'
const EVENT_NAME = 'IntTest OrgLock Event'
const SLUGS = ['inttest-orglock-rider', 'inttest-orglock-rider-two']
const EMAILS = ['inttest-orglock@example.com', 'inttest-orglock-two@example.com']

const admin = getTestSupabase()
const eventDate = daysFromNow(-3)
const SEASON = seasonOfEventDate(eventDate)

async function cleanup(): Promise<void> {
  await admin.from('rider_awards').delete().in('rider_id', RIDER_IDS)
  await admin.from('results').delete().eq('event_id', IDS.event)
  await admin.from('results').delete().in('rider_id', RIDER_IDS)
  await admin.from('registrations').delete().eq('event_id', IDS.event)
  await admin.from('events').delete().eq('id', IDS.event)
  await admin.from('events').delete().eq('slug', EVENT_SLUG)
  await admin.from('events').delete().eq('name', EVENT_NAME)
  await admin.from('routes').delete().eq('id', IDS.route)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('riders').delete().in('id', RIDER_IDS)
  await admin.from('riders').delete().in('slug', SLUGS)
  await admin.from('riders').delete().in('email', EMAILS)
}

interface Row {
  status: string | null
  finish_time: string | null
  submitted_at: string | null
  prefilled_at: string | null
  organizer_edited_at: string | null
}

async function row(riderId = IDS.rider): Promise<Row> {
  const { data } = await admin
    .from('results')
    .select('status, finish_time, submitted_at, prefilled_at, organizer_edited_at')
    .eq('event_id', IDS.event)
    .eq('rider_id', riderId)
    .single()
  return data as unknown as Row
}

/** Seed the rider's result row in a given state, with the known token. */
async function seedResult(state: {
  status: string
  finish_time?: string | null
  submitted_at?: string | null
  prefilled_at?: string | null
}): Promise<void> {
  await checked(
    admin.from('results').insert({
      id: IDS.result,
      event_id: IDS.event,
      rider_id: IDS.rider,
      status: state.status,
      finish_time: state.finish_time ?? null,
      submitted_at: state.submitted_at ?? null,
      prefilled_at: state.prefilled_at ?? null,
      season: SEASON,
      distance_km: 200,
      submission_token: TOKEN,
    }),
    'seed result'
  )
}

const finish = { token: TOKEN, status: 'finished' as const, finishTime: '11:30' }

beforeAll(async () => {
  await cleanup()
  await checked(
    admin.from('routes').insert({
      id: IDS.route,
      slug: ROUTE_SLUG,
      name: 'IntTest OrgLock Route',
      chapter_id: TORONTO_CHAPTER_ID,
      distance_km: 200,
      is_active: true,
    }),
    'seed route'
  )
  await checked(
    admin.from('events').insert({
      id: IDS.event,
      slug: EVENT_SLUG,
      name: EVENT_NAME,
      chapter_id: TORONTO_CHAPTER_ID,
      route_id: IDS.route,
      event_type: 'brevet',
      distance_km: 200,
      event_date: eventDate,
      start_time: '07:00',
      status: 'completed',
    }),
    'seed event'
  )
  await checked(
    admin.from('riders').insert([
      { id: IDS.rider, slug: SLUGS[0], first_name: 'Orglock', last_name: 'One', email: EMAILS[0] },
      {
        id: IDS.riderTwo,
        slug: SLUGS[1],
        first_name: 'Orglock',
        last_name: 'Two',
        email: EMAILS[1],
      },
    ]),
    'seed riders'
  )
})

beforeEach(async () => {
  await admin.from('rider_awards').delete().in('rider_id', RIDER_IDS)
  await admin.from('results').delete().eq('event_id', IDS.event)
})

afterAll(async () => {
  await cleanup()
})

describe('rider submission is still accepted', () => {
  it('on a pending row', async () => {
    await seedResult({ status: 'pending' })

    expect(await submitRiderResult(finish)).toMatchObject({ success: true })

    const after = await row()
    expect(after.status).toBe('finished')
    expect(after.finish_time).toBe('11:30:00')
    expect(after.submitted_at).not.toBeNull()
    expect(after.organizer_edited_at).toBeNull()
  })

  it('on a row the rider already submitted (they can correct it)', async () => {
    await seedResult({
      status: 'finished',
      finish_time: '12:00',
      submitted_at: new Date().toISOString(),
    })

    expect(await submitRiderResult({ token: TOKEN, status: 'dnf' })).toMatchObject({
      success: true,
    })
    expect((await row()).status).toBe('dnf')
  })

  it('on a finish the digital card pre-filled', async () => {
    await seedResult({
      status: 'finished',
      finish_time: '12:00',
      prefilled_at: new Date().toISOString(),
    })

    expect(await submitRiderResult(finish)).toMatchObject({ success: true })
    expect(await row()).toMatchObject({ finish_time: '11:30:00', prefilled_at: null })
  })
})

describe('rider submission is refused once the organizer has ruled', () => {
  it('an organizer OTL on a rider-submitted finish cannot be turned back into a finish', async () => {
    await seedResult({
      status: 'finished',
      finish_time: '13:20',
      submitted_at: new Date().toISOString(),
    })
    expect(await updateResult(IDS.result, { status: 'otl', finishTime: null })).toMatchObject({
      success: true,
    })
    const ruled = await row()
    expect(ruled.organizer_edited_at).not.toBeNull()

    const result = await submitRiderResult(finish)

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/organizer/i)
    expect(await row()).toEqual(ruled)
  })

  it('tells the result page it cannot be submitted, and why', async () => {
    await seedResult({ status: 'pending' })
    await updateResult(IDS.result, { status: 'dq' })

    const page = await getResultByToken(TOKEN)

    expect(page.success).toBe(true)
    expect(page.data?.canSubmit).toBe(false)
    expect(page.data?.lockedReason).toBe('organizer')
  })

  it('a result the organizer created is not editable by the rider', async () => {
    expect(
      await createResult({
        eventId: IDS.event,
        riderId: IDS.rider,
        status: 'dnf',
        season: SEASON,
        distanceKm: 200,
      })
    ).toMatchObject({ success: true })
    const created = await row()
    expect(created.organizer_edited_at).not.toBeNull()
    const { data: tokenRow } = await admin
      .from('results')
      .select('submission_token')
      .eq('event_id', IDS.event)
      .eq('rider_id', IDS.rider)
      .single()
    const token = (tokenRow as unknown as { submission_token: string }).submission_token

    const result = await submitRiderResult({ ...finish, token })

    expect(result.success).toBe(false)
    expect((await row()).status).toBe('dnf')
  })

  it('bulk-entered results are stamped as organizer rulings', async () => {
    expect(
      await createBulkResults(
        IDS.event,
        [
          { riderId: IDS.rider, status: 'finished', finishTime: '10:00' },
          { riderId: IDS.riderTwo, status: 'dnf' },
        ],
        SEASON,
        200
      )
    ).toMatchObject({ success: true })

    expect((await row(IDS.rider)).organizer_edited_at).not.toBeNull()
    expect((await row(IDS.riderTwo)).organizer_edited_at).not.toBeNull()
  })

  it('an organizer edit that only adds a note still makes the row theirs', async () => {
    await seedResult({
      status: 'finished',
      finish_time: '12:00',
      submitted_at: new Date().toISOString(),
    })
    await updateResult(IDS.result, { note: 'time corrected from card' })

    expect((await submitRiderResult(finish)).success).toBe(false)
    expect((await row()).finish_time).toBe('12:00:00')
  })

  it('an older organizer-entered row with no markers is refused too', async () => {
    // Rows entered before organizer_edited_at existed: not pending, never
    // submitted by the rider, not a card pre-fill.
    await seedResult({ status: 'otl' })

    expect((await submitRiderResult(finish)).success).toBe(false)
    expect((await row()).status).toBe('otl')
  })
})

describe('the organizer can hand a result back to the rider', () => {
  it('setting it to pending reopens rider submission', async () => {
    await seedResult({ status: 'pending' })
    await updateResult(IDS.result, { status: 'dnf' })
    expect((await submitRiderResult(finish)).success).toBe(false)

    await updateResult(IDS.result, { status: 'pending' })
    expect((await row()).organizer_edited_at).toBeNull()

    expect(await submitRiderResult(finish)).toMatchObject({ success: true })
    expect((await row()).status).toBe('finished')
  })
})

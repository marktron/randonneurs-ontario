import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID, daysFromNow } from './registration/helpers'
import { checkResultTrack } from '@/lib/finish-validator/check-result'
import { VALIDATOR_VERSION } from '@/lib/finish-validator/validate'
import { seasonOfEventDate } from '@/lib/season'

/**
 * result_track_checks holds the finish validator's verdict on a result's GPS
 * track (docs/finish-validator.md). One row per result, written only with the
 * service role, readable by admins, invisible to anon: the report carries
 * times and places taken from the rider's recording.
 *
 * The last block runs `checkResultTrack` against the real schema with a link
 * that needs no network (a Strava link is refused before any fetch), to prove
 * that a check is stored and that the result row itself is left alone.
 */

// A stray network call would make this suite depend on the outside world.
const fetchSpy = vi.spyOn(globalThis, 'fetch')

const IDS = {
  route: '7d000000-0000-4000-8000-000000000001',
  event: '7d000000-0000-4000-8000-000000000002',
  rider: '7d000000-0000-4000-8000-000000000003',
  result: '7d000000-0000-4000-8000-000000000004',
}
const TOKEN = '7d000000-0000-4000-8000-0000000000aa'
const ROUTE_SLUG = 'inttest-trackcheck-route'
const EVENT_SLUG = 'inttest-trackcheck-event'
const EVENT_NAME = 'IntTest TrackCheck Event'
const RIDER_SLUG = 'inttest-trackcheck-rider'
const RIDER_EMAIL = 'inttest-trackcheck@example.com'
const STRAVA_LINK = 'https://www.strava.com/activities/1234567890'

const admin = getTestSupabase() // service role: bypasses RLS
const eventDate = daysFromNow(-3)
const SEASON = seasonOfEventDate(eventDate)

function getAnonClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('[integration-real] Missing SUPABASE anon env vars.')
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}
const anon = getAnonClient()

/** Every row gives every column explicitly, so none falls back to NULL by accident. */
function checkRow(overrides: Record<string, unknown> = {}) {
  return {
    result_id: IDS.result,
    verdict: 'validated',
    summary: 'Validated: 204.5 km in 10:26, 5 of 5 controls in their windows',
    elapsed_minutes: 626,
    report: { verdict: 'validated', elapsedMin: 626, passages: [], exceptions: [] },
    source: 'file',
    track_ref: `${IDS.event}/${IDS.rider}/gpx-1.fit`,
    route_source: 'rwgps',
    validator_version: VALIDATOR_VERSION,
    ...overrides,
  }
}

async function cleanup(): Promise<void> {
  const { data: results } = await admin.from('results').select('id').eq('event_id', IDS.event)
  const resultIds = [IDS.result, ...(results ?? []).map((r) => r.id as string)]
  await admin.from('result_track_checks').delete().in('result_id', resultIds)
  await admin.from('rider_awards').delete().eq('rider_id', IDS.rider)
  await admin.from('results').delete().eq('event_id', IDS.event)
  await admin.from('results').delete().eq('rider_id', IDS.rider)
  await admin.from('results').delete().eq('submission_token', TOKEN)
  await admin.from('registrations').delete().eq('event_id', IDS.event)
  await admin.from('events').delete().eq('id', IDS.event)
  await admin.from('events').delete().eq('slug', EVENT_SLUG)
  await admin.from('events').delete().eq('name', EVENT_NAME)
  await admin.from('routes').delete().eq('id', IDS.route)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('riders').delete().eq('id', IDS.rider)
  await admin.from('riders').delete().eq('slug', RIDER_SLUG)
  await admin.from('riders').delete().eq('email', RIDER_EMAIL)
}

async function seedResult(overrides: Record<string, unknown> = {}): Promise<void> {
  await checked(
    admin.from('results').insert({
      id: IDS.result,
      event_id: IDS.event,
      rider_id: IDS.rider,
      status: 'finished',
      finish_time: '10:30',
      submitted_at: new Date().toISOString(),
      season: SEASON,
      distance_km: 200,
      submission_token: TOKEN,
      gpx_url: null,
      gpx_file_path: null,
      ...overrides,
    }),
    'seed result'
  )
}

async function storedCheck() {
  const { data, error } = await admin
    .from('result_track_checks')
    .select('*')
    .eq('result_id', IDS.result)
  expect(error).toBeNull()
  return data ?? []
}

beforeAll(async () => {
  await cleanup()
  await checked(
    admin.from('routes').insert({
      id: IDS.route,
      slug: ROUTE_SLUG,
      name: 'IntTest TrackCheck Route',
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
    admin.from('riders').insert({
      id: IDS.rider,
      slug: RIDER_SLUG,
      first_name: 'Trackcheck',
      last_name: 'Rider',
      email: RIDER_EMAIL,
    }),
    'seed rider'
  )
})

beforeEach(async () => {
  fetchSpy.mockClear()
  await admin.from('result_track_checks').delete().eq('result_id', IDS.result)
  await admin.from('rider_awards').delete().eq('rider_id', IDS.rider)
  await admin.from('results').delete().eq('event_id', IDS.event)
})

afterAll(async () => {
  await cleanup()
})

describe('result_track_checks table', () => {
  beforeEach(async () => {
    await seedResult()
  })

  it('stores a check and stamps checked_at', async () => {
    const { error } = await admin.from('result_track_checks').insert(checkRow())
    expect(error).toBeNull()

    const rows = await storedCheck()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      result_id: IDS.result,
      verdict: 'validated',
      elapsed_minutes: 626,
      source: 'file',
      route_source: 'rwgps',
      validator_version: VALIDATOR_VERSION,
      report: { verdict: 'validated', elapsedMin: 626, passages: [], exceptions: [] },
    })
    expect(rows[0].checked_at).toBeTruthy()
  })

  it.each(['validated', 'review', 'unreadable', 'unavailable'])(
    'accepts the verdict %s',
    async (verdict) => {
      const { error } = await admin.from('result_track_checks').insert(checkRow({ verdict }))
      expect(error).toBeNull()
    }
  )

  it('accepts a check that could not run: no time, no route, only a reason', async () => {
    const { error } = await admin.from('result_track_checks').insert(
      checkRow({
        verdict: 'unavailable',
        summary: 'This event has no start time.',
        elapsed_minutes: null,
        report: { reason: 'This event has no start time.' },
        source: 'link',
        track_ref: STRAVA_LINK,
        route_source: null,
      })
    )
    expect(error).toBeNull()
  })

  it('keeps one check per result: a second insert is refused, an upsert replaces it', async () => {
    await checked(admin.from('result_track_checks').insert(checkRow()), 'first check')

    const { error: duplicate } = await admin.from('result_track_checks').insert(checkRow())
    expect(duplicate?.code).toBe('23505')

    const { error: upsertError } = await admin
      .from('result_track_checks')
      .upsert(checkRow({ verdict: 'review', summary: 'Needs review', elapsed_minutes: null }), {
        onConflict: 'result_id',
      })
    expect(upsertError).toBeNull()

    const rows = await storedCheck()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      verdict: 'review',
      summary: 'Needs review',
      elapsed_minutes: null,
    })
  })

  it.each([
    ['an unknown verdict', { verdict: 'passed' }],
    ['an unknown source', { source: 'email' }],
    ['an unknown route source', { route_source: 'guess' }],
    ['a negative elapsed time', { elapsed_minutes: -5 }],
    ['a report that is not an object', { report: ['not', 'an', 'object'] }],
  ])('rejects %s', async (_name, overrides) => {
    const { error } = await admin.from('result_track_checks').insert(checkRow(overrides))
    expect(error?.code).toBe('23514')
    expect(await storedCheck()).toEqual([])
  })

  it.each(['verdict', 'summary', 'report', 'source', 'validator_version'])(
    'requires %s',
    async (column) => {
      const { error } = await admin.from('result_track_checks').insert(checkRow({ [column]: null }))
      expect(error?.code).toBe('23502')
    }
  )

  it('rejects a check for a result that does not exist', async () => {
    const { error } = await admin
      .from('result_track_checks')
      .insert(checkRow({ result_id: '7d000000-0000-4000-8000-0000000000ff' }))
    expect(error?.code).toBe('23503')
  })

  it('is deleted with its result', async () => {
    await checked(admin.from('result_track_checks').insert(checkRow()), 'seed check')
    await checked(admin.from('results').delete().eq('id', IDS.result), 'delete result')

    expect(await storedCheck()).toEqual([])
  })

  it('anon cannot read a check', async () => {
    await checked(admin.from('result_track_checks').insert(checkRow()), 'seed check')

    const { data, error } = await anon
      .from('result_track_checks')
      .select('result_id, summary, report')
      .eq('result_id', IDS.result)

    // The grant is revoked outright, so this is a refusal, not an empty list.
    expect(error?.code).toBe('42501')
    expect(data ?? []).toEqual([])
  })

  it('anon cannot insert, update or delete a check', async () => {
    const { error: insertError } = await anon.from('result_track_checks').insert(checkRow())
    expect(insertError?.code).toBe('42501')
    expect(await storedCheck()).toEqual([])

    await checked(admin.from('result_track_checks').insert(checkRow()), 'seed check')
    await anon.from('result_track_checks').update({ verdict: 'review' }).eq('result_id', IDS.result)
    await anon.from('result_track_checks').delete().eq('result_id', IDS.result)

    const rows = await storedCheck()
    expect(rows).toHaveLength(1)
    expect(rows[0].verdict).toBe('validated')
  })
})

describe('checkResultTrack against the real schema', () => {
  async function resultRow() {
    const { data } = await admin
      .from('results')
      .select('status, finish_time, gpx_url, gpx_file_path, organizer_edited_at, updated_at')
      .eq('id', IDS.result)
      .single()
    return data
  }

  it('stores why a Strava link cannot be checked, and leaves the result as it was', async () => {
    await seedResult({ gpx_url: STRAVA_LINK })
    const before = await resultRow()

    const outcome = await checkResultTrack(IDS.result)

    expect(outcome.ok).toBe(true)
    const rows = await storedCheck()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      verdict: 'unavailable',
      elapsed_minutes: null,
      source: 'link',
      track_ref: STRAVA_LINK,
      route_source: null,
      validator_version: VALIDATOR_VERSION,
    })
    expect(rows[0].summary).toMatch(/Strava link/)
    expect(rows[0].summary).toMatch(/upload the GPX or FIT file/)
    expect(rows[0].report).toEqual({ reason: rows[0].summary })

    // The check is advice: status, time and timestamps of the result are untouched.
    expect(await resultRow()).toEqual(before)
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('strava'), expect.anything())
  })

  it('replaces the stored check when run again', async () => {
    await seedResult({ gpx_url: STRAVA_LINK })

    await checkResultTrack(IDS.result)
    const first = await storedCheck()
    await checkResultTrack(IDS.result)
    const second = await storedCheck()

    expect(second).toHaveLength(1)
    expect(new Date(second[0].checked_at).getTime()).toBeGreaterThanOrEqual(
      new Date(first[0].checked_at).getTime()
    )
  })

  it('removes the stored check once the result has no track left', async () => {
    await seedResult({ gpx_url: STRAVA_LINK })
    await checkResultTrack(IDS.result)
    expect(await storedCheck()).toHaveLength(1)

    await checked(
      admin.from('results').update({ gpx_url: null }).eq('id', IDS.result),
      'clear link'
    )
    const outcome = await checkResultTrack(IDS.result)

    expect(outcome).toMatchObject({ ok: false, reason: 'no_track' })
    expect(await storedCheck()).toEqual([])
  })

  it('reports a result that does not exist and stores nothing', async () => {
    const outcome = await checkResultTrack('7d000000-0000-4000-8000-0000000000ff')

    expect(outcome).toMatchObject({ ok: false, reason: 'result_not_found' })
  })
})

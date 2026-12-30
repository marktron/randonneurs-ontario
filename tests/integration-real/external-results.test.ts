import { vi } from 'vitest'

const auth = vi.hoisted(() => ({ adminId: '', role: 'admin' }))
vi.mock('@/lib/auth/get-admin', () => ({
  requireAdmin: vi.fn(async () => ({
    id: auth.adminId,
    email: 'inttest-ext-admin@example.com',
    name: 'Inttest Ext',
    role: auth.role,
    chapter_id: null,
    phone: null,
    created_at: null,
    updated_at: null,
  })),
  getAdmin: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/audit-log', () => ({ logAuditEvent: vi.fn(async () => {}) }))

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'
import { getRiderResults } from '@/lib/data/results'
import { loadSeasonReview } from '@/lib/year-in-review/load'
import { loadSeasonRiders } from '@/lib/year-in-review/email'
import { mergeRiders } from '@/lib/actions/riders'
import {
  createExternalResult,
  updateExternalResult,
  deleteExternalResult,
  importExternalResults,
  previewRusaImport,
} from '@/lib/actions/external-results'
import type { ExternalResultInput } from '@/lib/external-results/types'

// Rides with other clubs (external_results) against the real local database:
// what the public can read, that nothing club-side reacts to them, and that
// the rider page, year in review and rider merge carry them. Dates are derived
// from today so the fixtures never expire.

const supabase = getTestSupabase() // service role
const anon: SupabaseClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const YEAR = new Date().getFullYear()
const PRIOR = YEAR - 1
const PREFIX = 'inttest-ext-'
const RUSA_URL = 'https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=1&sortby=date'
const ADMIN_EMAIL = 'inttest-ext-admin@example.com'

const mk = (n: number) => ({
  id: `00000000-4444-4000-a000-0000000e100${n}`,
  slug: `${PREFIX}r${n}`,
  email: `${PREFIX}r${n}@example.test`,
})
const RIDER = mk(1) // visible
const HIDDEN = mk(2) // riders.hidden
const TWIN = mk(3) // merged into RIDER
const ALL = [RIDER, HIDDEN, TWIN]
const IDS = ALL.map((r) => r.id)

let seq = 0
const nextId = () => {
  seq += 1
  return `00000000-4444-4000-a000-0000000e2${String(seq).padStart(3, '0')}`
}

async function authUserIds(email: string): Promise<string[]> {
  const found: string[] = []
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`list auth users: ${error.message}`)
    found.push(...data.users.filter((u) => u.email === email).map((u) => u.id))
    if (data.users.length < 1000) return found
  }
}

async function cleanupAdmin() {
  await supabase.from('admins').delete().eq('email', ADMIN_EMAIL)
  for (const id of await authUserIds(ADMIN_EMAIL)) await supabase.auth.admin.deleteUser(id)
}

async function cleanup() {
  await supabase.from('external_results').delete().in('rider_id', IDS)
  await supabase.from('rider_awards').delete().in('rider_id', IDS)
  await supabase.from('results').delete().in('rider_id', IDS)
  await supabase.from('events').delete().like('slug', `${PREFIX}%`)
  await supabase.from('riders').delete().in('id', IDS)
  await supabase.from('riders').delete().like('slug', `${PREFIX}%`)
  await supabase
    .from('riders')
    .delete()
    .in(
      'email',
      ALL.map((r) => r.email)
    )
}

/** Insert one external ride with every column set, so bulk and single rows match. */
async function seedExternal(
  riderId: string,
  o: {
    date?: string
    name?: string
    km?: number
    type?: string
    organizer?: string
    region?: string | null
    cert?: string | null
    status?: 'pending' | 'approved' | 'rejected'
    time?: string | null
  } = {}
): Promise<string> {
  const id = nextId()
  const status = o.status ?? 'approved'
  await checked(
    supabase.from('external_results').insert({
      id,
      rider_id: riderId,
      ride_date: o.date ?? `${YEAR}-01-01`,
      organizer: o.organizer ?? 'Randonneurs USA',
      region: o.region === undefined ? 'FL: Southern' : o.region,
      event_name: o.name ?? `Away ${seq}`,
      event_type: o.type ?? 'brevet',
      distance_km: o.km ?? 600,
      finish_time: o.time === undefined ? '38:06:00' : o.time,
      homologation_number: o.cert ?? null,
      source_url: 'https://example.test/private-source',
      status,
      reviewed_at: status === 'pending' ? null : new Date().toISOString(),
    }),
    'seed external result'
  )
  return id
}

/** One finished club brevet, which is what puts a rider in `public_riders`. */
async function seedClubRide(riderId: string, km = 200, year = YEAR) {
  const eventId = nextId()
  await checked(
    supabase.from('events').insert({
      id: eventId,
      slug: `${PREFIX}event-${seq}`,
      name: `Club ${km}`,
      chapter_id: TORONTO_CHAPTER_ID,
      event_type: 'brevet',
      distance_km: km,
      event_date: `${year}-01-02`,
      status: 'completed',
    }),
    'seed event'
  )
  await checked(
    supabase.from('results').insert({
      id: nextId(),
      event_id: eventId,
      rider_id: riderId,
      status: 'finished',
      finish_time: '10:30:00',
      season: year,
      distance_km: km,
      team_name: null,
    }),
    'seed result'
  )
}

const input = (over: Partial<ExternalResultInput> = {}): ExternalResultInput => ({
  rideDate: `${YEAR}-01-01`,
  organizer: 'Randonneurs USA',
  region: 'NJ: Princeton',
  eventName: 'Garden State 1000',
  eventType: 'brevet',
  distanceKm: 1000,
  finishTime: '63:39',
  homologationNumber: 'ABC-1',
  ...over,
})

beforeAll(async () => {
  await cleanup()
  await cleanupAdmin()
  const { data, error } = await supabase.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: 'inttest-ext-Pw-4m2x9',
    email_confirm: true,
  })
  if (error || !data.user) throw new Error(`create auth user: ${error?.message}`)
  auth.adminId = data.user.id
  await checked(
    supabase
      .from('admins')
      .insert({ id: auth.adminId, email: ADMIN_EMAIL, name: 'Inttest Ext', role: 'admin' }),
    'seed admin'
  )
})
beforeEach(async () => {
  await cleanup()
  seq = 0
  auth.role = 'admin'
  for (const r of ALL) {
    await checked(
      supabase.from('riders').insert({
        id: r.id,
        slug: r.slug,
        first_name: 'IntTest',
        last_name: r.slug.replace(PREFIX, ''),
        email: r.email,
        hidden: r === HIDDEN,
      }),
      `seed rider ${r.slug}`
    )
  }
})
afterEach(cleanup)
afterAll(cleanupAdmin)

describe('public access', () => {
  it('shows anon only approved rides of riders the public can see', async () => {
    const approved = await seedExternal(RIDER.id, { name: 'Approved' })
    await seedExternal(RIDER.id, { name: 'Pending', status: 'pending' })
    await seedExternal(RIDER.id, { name: 'Rejected', status: 'rejected' })
    await seedExternal(HIDDEN.id, { name: 'Hidden rider' })

    const { data, error } = await anon
      .from('public_external_results')
      .select('id, event_name, organizer, region, distance_km')
      .in('rider_id', IDS)
    expect(error).toBeNull()
    expect(data).toEqual([
      {
        id: approved,
        event_name: 'Approved',
        organizer: 'Randonneurs USA',
        region: 'FL: Southern',
        distance_km: 600,
      },
    ])

    // The base table applies the same rule, so going around the view gains nothing.
    const base = await anon.from('external_results').select('id').in('rider_id', IDS)
    expect(base.error).toBeNull()
    expect(base.data).toEqual([{ id: approved }])
  })

  it('never gives anon the source link, certificate number or review fields', async () => {
    await seedExternal(RIDER.id, { cert: 'SECRET-1' })
    for (const column of ['source_url', 'homologation_number', 'reviewed_by', 'created_by']) {
      const { data, error } = await anon.from('external_results').select(column)
      expect(data, column).toBeNull()
      expect(error?.code, column).toBe('42501')
    }
  })

  it('refuses anon writes', async () => {
    const id = await seedExternal(RIDER.id)
    const insert = await anon.from('external_results').insert({
      rider_id: RIDER.id,
      ride_date: `${YEAR}-01-01`,
      organizer: 'X',
      event_name: 'X',
      event_type: 'brevet',
      distance_km: 200,
      status: 'approved',
      reviewed_at: new Date().toISOString(),
    })
    expect(insert.error).not.toBeNull()
    await anon.from('external_results').delete().eq('id', id)
    await anon.from('external_results').update({ event_name: 'Changed' }).eq('id', id)
    const { data } = await supabase.from('external_results').select('event_name').eq('id', id)
    expect(data).toHaveLength(1)
    expect(data![0].event_name).not.toBe('Changed')
  })
})

describe('schema', () => {
  it('allows one row per certificate per club per rider, ignoring case', async () => {
    await seedExternal(RIDER.id, { cert: 'RUSA-T100' })
    await expect(seedExternal(RIDER.id, { cert: 'rusa-t100' })).rejects.toThrow(/duplicate key/)
    // Another club may reuse the number, and so may another rider.
    await seedExternal(RIDER.id, { cert: 'RUSA-T100', organizer: 'Audax UK' })
    await seedExternal(TWIN.id, { cert: 'RUSA-T100' })
    // Rides with no certificate are never duplicates of each other.
    await seedExternal(RIDER.id)
    await seedExternal(RIDER.id)
  })

  it('grants nothing: no rider number, member_since or award from a full away series', async () => {
    // The exact 200/300/400/600 set would be a Super Randonneur if these were club results.
    for (const km of [200, 300, 400, 600]) await seedExternal(RIDER.id, { km })

    const rider = await checked(
      supabase.from('riders').select('rider_number, member_since').eq('id', RIDER.id).single(),
      'read rider'
    )
    expect(rider).toEqual({ rider_number: null, member_since: null })
    const awards = await checked(
      supabase.from('rider_awards').select('id').eq('rider_id', RIDER.id),
      'read awards'
    )
    expect(awards).toEqual([])
    const results = await checked(
      supabase.from('results').select('id').eq('rider_id', RIDER.id),
      'read results'
    )
    expect(results).toEqual([])
  })
})

describe('admin actions', () => {
  it('creates an approved row stamped with the admin', async () => {
    const res = await createExternalResult(RIDER.id, input())
    expect(res).toEqual({ success: true })

    const rows = await checked(
      supabase.from('external_results').select('*').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(rows).toHaveLength(1)
    expect(rows![0]).toMatchObject({
      ride_date: `${YEAR}-01-01`,
      organizer: 'Randonneurs USA',
      region: 'NJ: Princeton',
      event_name: 'Garden State 1000',
      event_type: 'brevet',
      distance_km: 1000,
      finish_time: '63:39:00',
      homologation_number: 'ABC-1',
      status: 'approved',
      reviewed_by: auth.adminId,
      created_by: auth.adminId,
    })
    expect(rows![0].reviewed_at).not.toBeNull()
  })

  it('explains a duplicate certificate and a bad row instead of saving', async () => {
    await createExternalResult(RIDER.id, input())
    const dup = await createExternalResult(RIDER.id, input({ eventName: 'Again' }))
    expect(dup).toEqual({
      success: false,
      error: 'This rider already has a ride with that certificate number from that club',
    })
    const future = await createExternalResult(
      RIDER.id,
      input({ rideDate: `${YEAR + 1}-12-31`, homologationNumber: null })
    )
    expect(future).toEqual({ success: false, error: 'The ride date is in the future' })

    const rows = await checked(
      supabase.from('external_results').select('id').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(rows).toHaveLength(1)
  })

  it('updates and deletes a row', async () => {
    const id = await seedExternal(RIDER.id, { name: 'Before' })
    expect(await updateExternalResult(id, input({ eventName: 'After', finishTime: '' }))).toEqual({
      success: true,
    })
    const after = await checked(
      supabase.from('external_results').select('event_name, finish_time').eq('id', id).single(),
      'read row'
    )
    expect(after).toEqual({ event_name: 'After', finish_time: null })

    expect(await deleteExternalResult(id)).toEqual({ success: true })
    const gone = await checked(supabase.from('external_results').select('id').eq('id', id), 'read')
    expect(gone).toEqual([])
    expect(await deleteExternalResult(id)).toEqual({ success: false, error: 'Ride not found' })
  })

  it('refuses a chapter admin', async () => {
    auth.role = 'chapter_admin'
    const res = await createExternalResult(RIDER.id, input())
    expect(res.success).toBe(false)
    const rows = await checked(
      supabase.from('external_results').select('id').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(rows).toEqual([])
  })

  it('imports rides, and a second import updates them instead of duplicating', async () => {
    const rides = [
      input({ homologationNumber: 'C-1', eventName: 'One', distanceKm: 200 }),
      input({ homologationNumber: 'C-2', eventName: 'Two', distanceKm: 300 }),
    ]
    expect(await importExternalResults(RIDER.id, RUSA_URL, rides)).toEqual({
      success: true,
      data: { added: 2, updated: 0 },
    })

    const again = [
      input({ homologationNumber: 'c-2', eventName: 'Two renamed', distanceKm: 300 }),
      input({ homologationNumber: 'C-3', eventName: 'Three', distanceKm: 400 }),
    ]
    expect(await importExternalResults(RIDER.id, RUSA_URL, again)).toEqual({
      success: true,
      data: { added: 1, updated: 1 },
    })

    const rows = await checked(
      supabase
        .from('external_results')
        .select('event_name, status, source_url')
        .eq('rider_id', RIDER.id)
        .order('distance_km'),
      'read rows'
    )
    expect(rows).toEqual([
      { event_name: 'One', status: 'approved', source_url: RUSA_URL },
      { event_name: 'Two renamed', status: 'approved', source_url: RUSA_URL },
      { event_name: 'Three', status: 'approved', source_url: RUSA_URL },
    ])
  })

  it('saves nothing when the database refuses a row after a ride with no certificate', async () => {
    // Straight at the function the action calls, with a second row only the
    // database can refuse. Saved one request at a time, the first ride would
    // stay and a retry would add it again: it has no certificate to match on.
    const row = (over: Record<string, unknown>) => ({
      ride_date: `${YEAR}-01-01`,
      organizer: 'Randonneurs USA',
      region: null,
      event_name: 'No cert',
      event_type: 'brevet',
      distance_km: 200,
      finish_time: '10:00:00',
      homologation_number: null,
      ...over,
    })
    const { error } = await supabase.rpc('import_external_results', {
      p_rider_id: RIDER.id,
      p_admin_id: auth.adminId,
      p_source_url: RUSA_URL,
      p_rows: [row({}), row({ event_name: 'Refused', distance_km: 0 })],
    })
    expect(error?.code).toBe('23514')

    const rows = await checked(
      supabase.from('external_results').select('id').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(rows).toEqual([])

    // And the retry of a good batch saves each ride once.
    const good = { success: true, data: { added: 1, updated: 0 } }
    const rides = [input({ homologationNumber: null, eventName: 'No cert' })]
    expect(await importExternalResults(RIDER.id, RUSA_URL, rides)).toEqual(good)
    const after = await checked(
      supabase.from('external_results').select('event_name').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(after).toEqual([{ event_name: 'No cert' }])
  })

  it('refuses anon and signed-out callers of the import and merge functions', async () => {
    const imported = await anon.rpc('import_external_results', {
      p_rider_id: RIDER.id,
      p_admin_id: auth.adminId,
      p_source_url: RUSA_URL,
      p_rows: [],
    })
    expect(imported.error?.code).toBe('42501')
    const merged = await anon.rpc('finish_rider_merge', {
      p_target: RIDER.id,
      p_sources: [TWIN.id],
    })
    expect(merged.error?.code).toBe('42501')
    const twin = await checked(supabase.from('riders').select('id').eq('id', TWIN.id), 'read twin')
    expect(twin).toHaveLength(1)
  })

  it('previews a ride already on file as already imported, whatever the case of the club', async () => {
    // Typed in by hand with a corrected name, the club in lower case.
    await seedExternal(RIDER.id, {
      organizer: 'randonneurs usa',
      cert: 'cert-77',
      name: 'Corrected by hand',
    })
    const page = `<B>DOE, Jane</B> | Club | 1
      <thead><TR><TH>Cert No.</TH><TH>Type</TH><TH>Km</TH><TH>Climbing</TH><TH>Date</TH>
      <TH>Region</TH><TH>Route</TH><TH>Time</TH></TR></thead>
      <TR class='individual-ride-result'><TD>CERT-77</TD><TD>ACPB</TD><TD>600</TD><TD></TD>
      <TD>${YEAR}/01/01</TD><TD>FL: Southern</TD><TD>Okeechobee 600K</TD><TD>38:06</TD></TR>
      <TR class='individual-ride-result'><TD>CERT-78</TD><TD>ACPB</TD><TD>200</TD><TD></TD>
      <TD>${YEAR}/01/01</TD><TD>FL: Southern</TD><TD>New one</TD><TD>09:00</TD></TR>
      <TR class='individual-ride-result'><TD>CERT-79</TD><TD>ACPB</TD><TD>200</TD><TD></TD>
      <TD>${YEAR}/01/02</TD><TD>Paris, France</TD><TD>Also a club ride</TD><TD>10:30</TD></TR>`
    await seedClubRide(RIDER.id, 200) // dated ${YEAR}-01-02
    const realFetch = globalThis.fetch
    const requested: string[] = []
    vi.stubGlobal('fetch', (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).startsWith('https://rusa.org/')) {
        requested.push(String(url))
        return new Response(page, { status: 200 })
      }
      return realFetch(url, init)
    }) as typeof fetch)
    try {
      const res = await previewRusaImport(
        RIDER.id,
        'http://www.rusa.org/cgi-bin/resultsearch_PF.pl?mid=1'
      )
      expect(requested).toEqual([RUSA_URL])
      expect(res.data?.rides.map((r) => [r.homologationNumber, r.alreadyImported])).toEqual([
        ['CERT-77', true],
        ['CERT-78', false],
        ['CERT-79', false],
      ])
      // Only the ride on the date of the rider's club result is flagged.
      expect(res.data?.rides.map((r) => r.inClubResults)).toEqual([false, false, true])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('saves nothing from an import with one bad row, or with a link that is not RUSA', async () => {
    const bad = await importExternalResults(RIDER.id, RUSA_URL, [
      input({ homologationNumber: 'C-1' }),
      input({ homologationNumber: 'C-2', eventName: '' }),
    ])
    expect(bad).toEqual({ success: false, error: `${YEAR}-01-01: Enter the event name` })

    const elsewhere = await importExternalResults(RIDER.id, 'https://example.test/x?mid=1', [
      input(),
    ])
    expect(elsewhere.success).toBe(false)

    const rows = await checked(
      supabase.from('external_results').select('id').eq('rider_id', RIDER.id),
      'read rows'
    )
    expect(rows).toEqual([])
  })
})

describe('rider page (getRiderResults)', () => {
  it('lists approved away rides in the year with the club, and counts them in the totals', async () => {
    await seedClubRide(RIDER.id, 200)
    await seedExternal(RIDER.id, { name: 'Okeechobee 600K', km: 600 })
    await seedExternal(RIDER.id, { name: 'Perm', km: 203, type: 'permanent', region: null })
    await seedExternal(RIDER.id, { name: 'Not yet', status: 'pending' })
    await seedExternal(RIDER.id, { name: 'Old one', km: 300, date: `${PRIOR}-06-15` })

    const years = await getRiderResults(RIDER.slug)
    expect(years.map((y) => y.year)).toEqual([YEAR, PRIOR])

    const [thisYear, lastYear] = years
    expect(thisYear).toMatchObject({ completedCount: 3, totalDistanceKm: 1003 })
    expect(
      thisYear.results.map((r) => [r.eventName, r.club ?? null, r.time, r.chapterSlug])
    ).toEqual([
      ['Okeechobee 600K', 'Randonneurs USA · FL: Southern', '38:06', null],
      ['Perm', 'Randonneurs USA', '38:06', null],
      ['Club 200', null, '10:30', 'toronto'],
    ])
    expect(lastYear).toMatchObject({ completedCount: 1, totalDistanceKm: 300 })
    expect(lastYear.results[0]).toMatchObject({ eventName: 'Old one', awards: [] })
  })

  it('shows nothing for a hidden rider', async () => {
    await seedClubRide(HIDDEN.id, 200)
    await seedExternal(HIDDEN.id)
    expect(await getRiderResults(HIDDEN.slug)).toEqual([])
  })
})

describe('year in review', () => {
  it('adds approved away rides of the year to the rides and so to every total', async () => {
    await seedClubRide(RIDER.id, 200)
    const away = await seedExternal(RIDER.id, { name: 'Garden State 1000', km: 1000 })
    await seedExternal(RIDER.id, { name: 'Not yet', status: 'pending' })
    await seedExternal(RIDER.id, { name: 'Old one', date: `${PRIOR}-06-15` })

    const review = await loadSeasonReview(RIDER.slug, YEAR)
    expect(review!.rides.map((r) => [r.name, r.distanceKm, r.club])).toEqual([
      ['Garden State 1000', 1000, 'Randonneurs USA'],
      ['Club 200', 200, null],
    ])
    expect(review!.rides[0]).toMatchObject({
      resultId: away,
      eventType: 'brevet',
      cls: '1000',
      minutes: 38 * 60 + 6,
      line: null,
      start: null,
      startTown: null,
      routeId: null,
    })
  })

  it('still loads for a hidden rider, who can see their own page', async () => {
    await seedExternal(HIDDEN.id, { name: 'Private', km: 300 })
    const review = await loadSeasonReview(HIDDEN.slug, YEAR)
    expect(review!.rides.map((r) => r.name)).toEqual(['Private'])
  })

  it('counts away rides in the email totals, but only for riders with a club ride', async () => {
    await seedClubRide(RIDER.id, 200)
    await seedExternal(RIDER.id, { km: 1000 })
    await seedExternal(RIDER.id, { km: 600, status: 'pending' })
    await seedExternal(RIDER.id, { km: 300, date: `${PRIOR}-06-15` })
    await seedExternal(TWIN.id, { km: 400 }) // no club ride this season

    const found = (await loadSeasonRiders(supabase, YEAR)).filter((r) => r.slug.startsWith(PREFIX))
    expect(found.map((r) => [r.slug, r.rideCount, r.totalKm])).toEqual([[RIDER.slug, 2, 1200]])
  })
})

describe('mergeRiders', () => {
  it('moves away rides to the kept rider and drops a certificate they already have', async () => {
    await seedExternal(RIDER.id, { name: 'Kept', cert: 'SAME-1' })
    await seedExternal(TWIN.id, { name: 'Duplicate', cert: 'same-1' })
    await seedExternal(TWIN.id, { name: 'Moved with cert', cert: 'OTHER-2' })
    await seedExternal(TWIN.id, { name: 'Moved without cert' })

    const res = await mergeRiders({
      targetRiderId: RIDER.id,
      sourceRiderIds: [RIDER.id, TWIN.id],
      riderData: { firstName: 'IntTest', lastName: 'r1', email: RIDER.email, gender: null },
    })
    expect(res.success).toBe(true)

    const rows = await checked(
      supabase
        .from('external_results')
        .select('event_name, rider_id')
        .in('rider_id', IDS)
        .order('event_name'),
      'read rows'
    )
    expect(rows).toEqual([
      { event_name: 'Kept', rider_id: RIDER.id },
      { event_name: 'Moved with cert', rider_id: RIDER.id },
      { event_name: 'Moved without cert', rider_id: RIDER.id },
    ])
    const twin = await checked(supabase.from('riders').select('id').eq('id', TWIN.id), 'read twin')
    expect(twin).toEqual([])
  })

  it('moves every ride when there are more than one API page of them', async () => {
    // The rider FK cascades: a ride left behind by a 1000 row read would be
    // deleted with its rider.
    const N = 1005
    const now = new Date().toISOString()
    await checked(
      supabase.from('external_results').insert(
        Array.from({ length: N }, (_, i) => ({
          rider_id: TWIN.id,
          ride_date: `${PRIOR}-06-15`,
          organizer: 'Randonneurs USA',
          region: null,
          event_name: `Bulk ${i}`,
          event_type: 'brevet',
          distance_km: 200,
          finish_time: null,
          homologation_number: `BULK-${i}`,
          source_url: null,
          status: 'approved',
          reviewed_at: now,
        }))
      ),
      'seed bulk rides'
    )

    const res = await mergeRiders({
      targetRiderId: RIDER.id,
      sourceRiderIds: [RIDER.id, TWIN.id],
      riderData: { firstName: 'IntTest', lastName: 'r1', email: RIDER.email, gender: null },
    })
    expect(res.success).toBe(true)

    const { count } = await supabase
      .from('external_results')
      .select('id', { count: 'exact', head: true })
      .eq('rider_id', RIDER.id)
    expect(count).toBe(N)
  })
})

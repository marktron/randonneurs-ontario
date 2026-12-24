import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from '../helpers/supabase'
import { TORONTO_CHAPTER_ID, daysFromNow } from './helpers'

/**
 * What the anon role can learn about registrations.
 *
 * The public site reads registrations two ways: the `public_registrations`
 * view (counts and team names) and the `get_registered_riders` RPC (the
 * registered list). Both are reachable by anyone holding the public anon key,
 * so the privacy rules have to hold in the database, not in the app:
 *
 * - a rider's "notes for the organizer" are never public
 * - a rider who did not tick "share my registration" is counted but never
 *   identified: no name, no profile slug, no rider id to join on
 */

function getAnonSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    throw new Error('[integration-real] Missing SUPABASE env vars. Is local Supabase running?')
  }
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

const admin = getTestSupabase()
const anon = getAnonSupabase()

const IDS = {
  route: '7e000000-0000-4000-8000-000000000001',
  event: '7e000000-0000-4000-8000-000000000002',
  sharingRider: '7e000000-0000-4000-8000-000000000003',
  privateRider: '7e000000-0000-4000-8000-000000000004',
  sharingRegistration: '7e000000-0000-4000-8000-000000000005',
  privateRegistration: '7e000000-0000-4000-8000-000000000006',
}

const ROUTE_SLUG = 'inttest-regprivacy-route'
const EVENT_SLUG = 'inttest-regprivacy-event'
const EVENT_NAME = 'IntTest RegPrivacy Event'
const SLUGS = { sharing: 'inttest-regprivacy-sharing', private: 'inttest-regprivacy-private' }
const EMAILS = {
  sharing: 'inttest-regprivacy-sharing@example.com',
  private: 'inttest-regprivacy-private@example.com',
}
const TEAM = 'IntTest RegPrivacy Team'
const PRIVATE_NOTE = 'inttest private note for the organizer'

async function cleanup(): Promise<void> {
  await admin
    .from('registrations')
    .delete()
    .in('id', [IDS.sharingRegistration, IDS.privateRegistration])
  await admin.from('registrations').delete().eq('event_id', IDS.event)
  await admin.from('events').delete().eq('id', IDS.event)
  await admin.from('events').delete().eq('slug', EVENT_SLUG)
  await admin.from('events').delete().eq('name', EVENT_NAME)
  await admin.from('routes').delete().eq('id', IDS.route)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('riders').delete().in('id', [IDS.sharingRider, IDS.privateRider])
  await admin.from('riders').delete().in('slug', [SLUGS.sharing, SLUGS.private])
  await admin.from('riders').delete().in('email', [EMAILS.sharing, EMAILS.private])
}

beforeAll(async () => {
  await cleanup()

  await checked(
    admin.from('routes').insert({
      id: IDS.route,
      slug: ROUTE_SLUG,
      chapter_id: TORONTO_CHAPTER_ID,
      name: 'IntTest RegPrivacy Route',
      distance_km: 200,
      collection: null,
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
      event_date: daysFromNow(30),
      status: 'scheduled',
    }),
    'seed event'
  )

  await checked(
    admin.from('riders').insert([
      {
        id: IDS.sharingRider,
        slug: SLUGS.sharing,
        first_name: 'Sharing',
        last_name: 'Captain',
        email: EMAILS.sharing,
      },
      {
        id: IDS.privateRider,
        slug: SLUGS.private,
        first_name: 'Private',
        last_name: 'Member',
        email: EMAILS.private,
      },
    ]),
    'seed riders'
  )

  // Every row carries the same keys: a mixed-key bulk insert sends the missing
  // ones as NULL and bypasses column defaults.
  await checked(
    admin.from('registrations').insert([
      {
        id: IDS.sharingRegistration,
        event_id: IDS.event,
        rider_id: IDS.sharingRider,
        status: 'registered',
        share_registration: true,
        notes: null,
        team_name: TEAM,
        is_team_captain: true,
        registered_at: new Date(Date.now() - 60_000).toISOString(),
      },
      {
        id: IDS.privateRegistration,
        event_id: IDS.event,
        rider_id: IDS.privateRider,
        status: 'registered',
        share_registration: false,
        notes: PRIVATE_NOTE,
        team_name: TEAM,
        is_team_captain: false,
        registered_at: new Date().toISOString(),
      },
    ]),
    'seed registrations'
  )
})

afterAll(async () => {
  await cleanup()
})

describe('public_registrations view (anon)', () => {
  it('still serves the rows, for counts and team names', async () => {
    const { data, error } = await anon
      .from('public_registrations')
      .select('*')
      .eq('event_id', IDS.event)

    expect(error).toBeNull()
    expect(data).toHaveLength(2)
    expect((data ?? []).map((r: { team_name: string | null }) => r.team_name)).toEqual([TEAM, TEAM])
  })

  it('does not expose notes', async () => {
    const { data } = await anon.from('public_registrations').select('*').eq('event_id', IDS.event)
    for (const row of data ?? []) {
      expect(row).not.toHaveProperty('notes')
    }

    const direct = await anon.from('public_registrations').select('notes').eq('event_id', IDS.event)
    expect(direct.error).not.toBeNull()
    expect(JSON.stringify(direct.data ?? [])).not.toContain(PRIVATE_NOTE)
  })

  it('does not expose rider_id, so a registration cannot be joined to a rider', async () => {
    const { data } = await anon.from('public_registrations').select('*').eq('event_id', IDS.event)
    for (const row of data ?? []) {
      expect(row).not.toHaveProperty('rider_id')
    }

    const embedded = await anon
      .from('public_registrations')
      .select('share_registration, riders(first_name, last_name)')
      .eq('event_id', IDS.event)
    expect(embedded.error).not.toBeNull()
    expect(JSON.stringify(embedded.data ?? [])).not.toContain('Private')
  })

  it('still lets events embed a registration count through the view', async () => {
    const { data, error } = await anon
      .from('events')
      .select('id, public_registrations(count)')
      .eq('id', IDS.event)
      .eq('public_registrations.status', 'registered')
      .single()

    expect(error).toBeNull()
    const counted = data as unknown as { public_registrations: Array<{ count: number }> }
    expect(counted.public_registrations[0].count).toBe(2)
  })
})

describe('get_registered_riders (anon)', () => {
  type Row = {
    first_name: string | null
    last_name: string | null
    share_registration: boolean
    slug: string | null
    team_name: string | null
    is_team_captain: boolean | null
  }

  async function load(): Promise<Row[]> {
    const { data, error } = await anon.rpc('get_registered_riders', { p_event_id: IDS.event })
    expect(error).toBeNull()
    return (data ?? []) as Row[]
  }

  it('names a rider who shares their registration', async () => {
    const rows = await load()
    expect(rows).toHaveLength(2)

    const sharing = rows.filter((r) => r.share_registration)
    expect(sharing).toHaveLength(1)
    expect(sharing[0].first_name).toBe('Sharing')
    expect(sharing[0].last_name).toBe('Captain')
    expect(sharing[0].slug).toBe(SLUGS.sharing)
  })

  it('counts but never identifies a rider who did not share', async () => {
    const rows = await load()

    const withheld = rows.filter((r) => !r.share_registration)
    expect(withheld).toHaveLength(1)
    expect(withheld[0].first_name).toBeNull()
    expect(withheld[0].last_name).toBeNull()
    expect(withheld[0].slug).toBeNull()
    expect(JSON.stringify(rows)).not.toContain('Private')
    expect(JSON.stringify(rows)).not.toContain(SLUGS.private)
  })

  it('returns team name and captain flag for every row, shared or not', async () => {
    const rows = await load()

    expect(rows.map((r) => r.team_name)).toEqual([TEAM, TEAM])
    expect(rows.filter((r) => r.is_team_captain)).toHaveLength(1)
    expect(rows.find((r) => r.is_team_captain)?.first_name).toBe('Sharing')
  })
})

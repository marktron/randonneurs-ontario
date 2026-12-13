import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'
import { getAvailableYears, getAllChaptersWithYears } from '@/lib/data/results'

// The results year navigation reads one view (results_chapter_seasons) and
// buckets its rows into results chapters. These tests run the real view through
// the anon role, so they cover the SQL grouping, RLS on drafts, and the
// TypeScript pseudo-chapter rules together.

const admin = getTestSupabase() // service role — bypasses RLS

function getAnonClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('[integration-real] Missing SUPABASE anon env vars.')
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
const anon = getAnonClient()

// Far-future seasons, one per case, used by no other suite.
const SCHEDULED_SEASON = 2081
const DRAFT_SEASON = 2082
const PERMANENT_SEASON = 2083
const FLECHE_SEASON = 2084
const COLLECTION_SEASON = 2085
const PBP_SEASON = 2086

const OTHER_CHAPTER_ID = '3c699966-2752-4f29-8f1d-4d668373bcc6'

function fixture(
  n: number,
  season: number,
  overrides: {
    name?: string
    chapter_id?: string
    event_type?: string
    status?: string
    collection?: string | null
  } = {}
) {
  return {
    id: `00000000-2222-4000-a000-0000000c5e0${n}`,
    slug: `inttest-chapter-seasons-${n}-${season}-06-01`,
    name: 'Inttest Chapter Seasons',
    chapter_id: TORONTO_CHAPTER_ID,
    event_type: 'brevet',
    distance_km: 200,
    event_date: `${season}-06-01`,
    status: 'scheduled',
    collection: null,
    ...overrides,
  }
}

const FIXTURES = [
  fixture(1, SCHEDULED_SEASON),
  fixture(2, DRAFT_SEASON, { status: 'draft' }),
  fixture(3, PERMANENT_SEASON, { event_type: 'permanent' }),
  fixture(4, FLECHE_SEASON, { event_type: 'fleche' }),
  fixture(5, COLLECTION_SEASON, { collection: 'granite-anvil' }),
  fixture(6, PBP_SEASON, { name: 'Paris-Brest-Paris', chapter_id: OTHER_CHAPTER_ID }),
]

async function cleanup(): Promise<void> {
  await admin
    .from('events')
    .delete()
    .in(
      'id',
      FIXTURES.map((f) => f.id)
    )
  await admin
    .from('events')
    .delete()
    .in(
      'slug',
      FIXTURES.map((f) => f.slug)
    )
}

beforeAll(async () => {
  await cleanup()
  await checked(admin.from('events').insert(FIXTURES), 'insert chapter-season fixtures')
})

afterAll(cleanup)

describe('results_chapter_seasons view', () => {
  it('is readable by the anon role and returns seasons newest first', async () => {
    const rows = await checked(
      anon.from('results_chapter_seasons').select('chapter_slug, event_type, seasons'),
      'select results_chapter_seasons'
    )

    const torontoBrevets = rows!.find(
      (r) =>
        r.chapter_slug === 'toronto' &&
        r.event_type === 'brevet' &&
        r.seasons.includes(SCHEDULED_SEASON)
    )
    expect(torontoBrevets).toBeDefined()
    expect(torontoBrevets!.seasons).toEqual([...torontoBrevets!.seasons].sort((a, b) => b - a))
  })

  it('hides draft-only seasons from anon but not from the service role', async () => {
    const anonRows = await checked(
      anon.from('results_chapter_seasons').select('seasons'),
      'anon select'
    )
    const adminRows = await checked(
      admin.from('results_chapter_seasons').select('seasons'),
      'admin select'
    )

    expect(anonRows!.flatMap((r) => r.seasons)).not.toContain(DRAFT_SEASON)
    expect(adminRows!.flatMap((r) => r.seasons)).toContain(DRAFT_SEASON)
  })
})

describe('getAvailableYears (real DB)', () => {
  it('includes a season that only has a scheduled event', async () => {
    expect(await getAvailableYears('toronto')).toContain(SCHEDULED_SEASON)
  })

  it('omits a season that only has a draft event', async () => {
    expect(await getAvailableYears('toronto')).not.toContain(DRAFT_SEASON)
  })

  it('puts permanent and fleche seasons on their own pages, not the chapter', async () => {
    const toronto = await getAvailableYears('toronto')
    expect(toronto).not.toContain(PERMANENT_SEASON)
    expect(toronto).not.toContain(FLECHE_SEASON)

    expect(await getAvailableYears('permanent')).toContain(PERMANENT_SEASON)
    expect(await getAvailableYears('fleche')).toContain(FLECHE_SEASON)
    expect(await getAvailableYears('permanent')).not.toContain(FLECHE_SEASON)
  })

  it('lists collection seasons under the collection and under the owning chapter', async () => {
    expect(await getAvailableYears('granite-anvil')).toContain(COLLECTION_SEASON)
    expect(await getAvailableYears('toronto')).toContain(COLLECTION_SEASON)
  })

  it('limits pbp to Paris-Brest-Paris events in the other chapter', async () => {
    const pbp = await getAvailableYears('pbp')
    expect(pbp).toContain(PBP_SEASON)
    expect(pbp).not.toContain(SCHEDULED_SEASON)
    expect(await getAvailableYears('other')).toContain(PBP_SEASON)
  })

  it('returns years newest first', async () => {
    const years = await getAvailableYears('toronto')
    expect(years).toEqual([...years].sort((a, b) => b - a))
  })
})

describe('getAllChaptersWithYears (real DB)', () => {
  it('returns each chapter with the same years getAvailableYears reports', async () => {
    const chapters = await getAllChaptersWithYears()
    const toronto = chapters.find((c) => c.slug === 'toronto')

    expect(toronto?.name).toBe('Toronto')
    expect(toronto?.years).toEqual(await getAvailableYears('toronto'))
    expect(chapters.find((c) => c.slug === 'permanent')?.years).toContain(PERMANENT_SEASON)
  })
})

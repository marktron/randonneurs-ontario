import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'

// get_season_club_totals feeds the club panel above a rider's year in review
// page. One row per season:
//   - distance and rides come from finished results only, of that season only
//   - riders are distinct
//   - events leave out permanents and the "other" chapter, and count an event
//     once however many riders finished it
//   - Super Randonneurs counts people, so once for a rider who earned two

const SEASON = 2097 // far-future seasons keep fixtures isolated from real data
const PRIOR_SEASON = 2096

const P = '00000000-5c70-4000-a000-'
const RIDERS = { a: `${P}0000000000a1`, b: `${P}0000000000a2`, c: `${P}0000000000a3` }
const ROUTE = `${P}000000000001`

type EventType = 'brevet' | 'permanent'
const EVENTS: { id: string; season: number; km: number; type: EventType; other?: true }[] = [
  { id: `${P}0000eeee0001`, season: SEASON, km: 200, type: 'brevet' },
  { id: `${P}0000eeee0002`, season: SEASON, km: 300, type: 'brevet' },
  { id: `${P}0000eeee0003`, season: SEASON, km: 200, type: 'permanent' },
  { id: `${P}0000eeee0004`, season: SEASON, km: 1200, type: 'brevet', other: true },
  { id: `${P}0000eeee0005`, season: PRIOR_SEASON, km: 600, type: 'brevet' },
  // Nobody finished this one, so it is not an event the club "ran".
  { id: `${P}0000eeee0006`, season: SEASON, km: 400, type: 'brevet' },
]

const RESULTS = [
  { id: `${P}0000bbbb0001`, rider: RIDERS.a, event: 0, status: 'finished' },
  { id: `${P}0000bbbb0002`, rider: RIDERS.b, event: 0, status: 'finished' },
  { id: `${P}0000bbbb0003`, rider: RIDERS.a, event: 1, status: 'finished' },
  { id: `${P}0000bbbb0004`, rider: RIDERS.a, event: 2, status: 'finished' },
  { id: `${P}0000bbbb0005`, rider: RIDERS.b, event: 3, status: 'finished' },
  { id: `${P}0000bbbb0006`, rider: RIDERS.a, event: 4, status: 'finished' },
  { id: `${P}0000bbbb0007`, rider: RIDERS.c, event: 5, status: 'dnf' },
  { id: `${P}0000bbbb0008`, rider: RIDERS.c, event: 1, status: 'dns' },
] as const

const RIDER_IDS = Object.values(RIDERS)

async function cleanup(supabase: ReturnType<typeof getTestSupabase>) {
  await supabase.from('rider_awards').delete().in('rider_id', RIDER_IDS)
  await supabase
    .from('results')
    .delete()
    .in(
      'id',
      RESULTS.map((r) => r.id)
    )
  await supabase
    .from('events')
    .delete()
    .in(
      'id',
      EVENTS.map((e) => e.id)
    )
  await supabase.from('routes').delete().eq('id', ROUTE)
  await supabase.from('riders').delete().in('id', RIDER_IDS)
  await supabase.from('riders').delete().like('slug', 'inttest-club-totals-%')
}

describe('get_season_club_totals: club figures for one season (real DB)', () => {
  const supabase = getTestSupabase()

  beforeAll(async () => {
    await cleanup(supabase)

    const other = await supabase.from('chapters').select('id').eq('slug', 'other').single()
    if (other.error) throw other.error
    const award = await supabase.from('awards').select('id').eq('slug', 'super-randonneur').single()
    if (award.error) throw award.error

    await checked(
      supabase.from('riders').insert(
        Object.entries(RIDERS).map(([key, id]) => ({
          id,
          slug: `inttest-club-totals-${key}`,
          first_name: 'InttestClubTotals',
          last_name: key.toUpperCase(),
        }))
      ),
      'seed club-totals riders'
    )
    await checked(
      supabase.from('routes').insert({
        id: ROUTE,
        slug: 'inttest-club-totals-route',
        name: 'IntTest Club Totals Route',
        chapter_id: TORONTO_CHAPTER_ID,
        distance_km: 200,
        is_active: true,
      }),
      'seed club-totals route'
    )
    await checked(
      supabase.from('events').insert(
        EVENTS.map((e) => ({
          id: e.id,
          slug: `inttest-club-totals-${e.id.slice(-4)}`,
          name: `IntTest Club Totals ${e.id.slice(-4)}`,
          chapter_id: e.other ? other.data.id : TORONTO_CHAPTER_ID,
          route_id: ROUTE,
          event_type: e.type,
          distance_km: e.km,
          event_date: `${e.season}-06-15`,
          status: 'completed',
        }))
      ),
      'seed club-totals events'
    )
    await checked(
      supabase.from('results').insert(
        RESULTS.map((r) => ({
          id: r.id,
          event_id: EVENTS[r.event].id,
          rider_id: r.rider,
          status: r.status,
          season: EVENTS[r.event].season,
          distance_km: EVENTS[r.event].km,
        }))
      ),
      'seed club-totals results'
    )
    await checked(
      supabase.from('rider_awards').insert([
        { rider_id: RIDERS.a, award_id: award.data.id, season: SEASON, auto_assigned: false },
        { rider_id: RIDERS.a, award_id: award.data.id, season: SEASON, auto_assigned: false },
        { rider_id: RIDERS.b, award_id: award.data.id, season: SEASON, auto_assigned: false },
        { rider_id: RIDERS.a, award_id: award.data.id, season: PRIOR_SEASON, auto_assigned: false },
      ]),
      'seed club-totals awards'
    )
  })

  afterAll(async () => {
    await cleanup(supabase)
  })

  async function totals(season: number) {
    const { data, error } = await supabase.rpc('get_season_club_totals', { p_season: season })
    if (error) throw error
    expect(data).toHaveLength(1)
    return data![0]
  }

  // The records page's "Most Events Organized" must agree with the panel.
  it('gives the records page the same event count as the panel', async () => {
    const { data, error } = await supabase.rpc('get_season_event_counts', { limit_count: 1000 })
    if (error) throw error
    const bySeason = new Map(
      (data as { season: number; value: number }[]).map((r) => [r.season, Number(r.value)])
    )
    // Two brevets with a finisher; not the permanent, the "other" chapter's
    // event or the one nobody finished. The events are not marked submitted.
    expect(bySeason.get(SEASON)).toBe(2)
    expect(bySeason.get(SEASON)).toBe(Number((await totals(SEASON)).events))
    expect(bySeason.get(PRIOR_SEASON)).toBe(1)
  })

  it('sums the distance of finished results in the season only', async () => {
    // 200 + 200 + 300 + 200 (permanent) + 1200 (other chapter); not the prior season's 600
    expect((await totals(SEASON)).distance_km).toBe(2100)
  })

  it('counts finished results as rides and each rider once', async () => {
    const row = await totals(SEASON)
    expect(row.rides).toBe(5)
    expect(row.riders).toBe(2) // rider c only has a dnf and a dns
  })

  it('counts an event once, and not permanents, other-chapter events or unfinished ones', async () => {
    expect((await totals(SEASON)).events).toBe(2)
  })

  it('counts Super Randonneur recipients, once for a rider who earned two', async () => {
    // Rider a has two rows for the season and rider b one: two people.
    expect((await totals(SEASON)).super_randonneurs).toBe(2)
    expect((await totals(PRIOR_SEASON)).super_randonneurs).toBe(1)
  })

  it('returns a row of zeros for a season with nothing in it', async () => {
    expect(await totals(2095)).toEqual({
      distance_km: 0,
      riders: 0,
      rides: 0,
      events: 0,
      super_randonneurs: 0,
    })
  })
})

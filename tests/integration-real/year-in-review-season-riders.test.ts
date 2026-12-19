import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'
import { loadSeasonRiders } from '@/lib/year-in-review/email'

// loadSeasonRiders against the real local database. The season is derived from
// today so the fixtures never expire.

const supabase = getTestSupabase()

const YEAR = new Date().getFullYear()
const PRIOR = YEAR - 1
const PREFIX = 'inttest-yirs-'

const mk = (n: number) => ({
  id: `00000000-0000-4000-a000-0000000b100${n}`,
  slug: `${PREFIX}r${n}`,
  email: `${PREFIX}r${n}@example.test`,
})
const BIG = mk(1) // two rides: brevet 200 + fleche (result distance), hidden, no membership
const NOEMAIL = mk(2) // one ride, null email
const DNF = mk(3) // only a dnf in YEAR, finished in PRIOR
const NONE = mk(4) // no results
const ALL = [BIG, NOEMAIL, DNF, NONE]

let seq = 0
const nextId = () => {
  seq += 1
  return `00000000-0000-4000-a000-0000000b2${String(seq).padStart(3, '0')}`
}

async function cleanup() {
  const ids = ALL.map((r) => r.id)
  await supabase.from('results').delete().in('rider_id', ids)
  await supabase.from('events').delete().like('slug', `${PREFIX}%`)
  await supabase.from('riders').delete().in('id', ids)
  await supabase
    .from('riders')
    .delete()
    .in(
      'slug',
      ALL.map((r) => r.slug)
    )
  await supabase
    .from('riders')
    .delete()
    .in(
      'email',
      ALL.map((r) => r.email)
    )
}

async function seedEvent(type: 'brevet' | 'fleche', km: number, year: number) {
  const id = nextId()
  await checked(
    supabase.from('events').insert({
      id,
      slug: `${PREFIX}event-${seq}`,
      name: `Event ${seq}`,
      chapter_id: TORONTO_CHAPTER_ID,
      event_type: type,
      distance_km: km,
      event_date: `${year}-06-15`,
      status: 'completed',
    }),
    'seed event'
  )
  return id
}

async function seedResult(
  riderId: string,
  eventId: string,
  km: number,
  year: number,
  status = 'finished'
) {
  await checked(
    supabase.from('results').insert({
      id: nextId(),
      event_id: eventId,
      rider_id: riderId,
      status,
      finish_time: '10:30:00',
      season: year,
      distance_km: km,
      team_name: null,
    }),
    'seed result'
  )
}

beforeAll(cleanup)
beforeEach(async () => {
  await cleanup()
  seq = 0
  for (const [i, r] of ALL.entries()) {
    await checked(
      supabase.from('riders').insert({
        id: r.id,
        slug: r.slug,
        first_name: 'IntTest',
        last_name: `R${i + 1}`,
        email: r === NOEMAIL ? null : r.email,
        hidden: r === BIG,
      }),
      `seed rider ${r.slug}`
    )
  }
})
afterEach(cleanup)

describe('loadSeasonRiders', () => {
  it('counts finished rides of the season per rider, hidden and unmembered included', async () => {
    const brevet = await seedEvent('brevet', 200, YEAR)
    const fleche = await seedEvent('fleche', 360, YEAR)
    await seedResult(BIG.id, brevet, 200, YEAR)
    await seedResult(BIG.id, fleche, 412, YEAR) // the result's own distance wins for a fleche
    await seedResult(NOEMAIL.id, brevet, 200, YEAR)
    const dnfEvent = await seedEvent('brevet', 300, YEAR)
    await seedResult(DNF.id, dnfEvent, 300, YEAR, 'dnf')
    const priorEvent = await seedEvent('brevet', 300, PRIOR)
    await seedResult(DNF.id, priorEvent, 300, PRIOR)

    const found = (await loadSeasonRiders(supabase, YEAR)).filter((r) => r.slug.startsWith(PREFIX))
    expect(found.map((r) => r.slug)).toEqual([BIG.slug, NOEMAIL.slug])
    expect(found[0]).toMatchObject({ rideCount: 2, totalKm: 612, email: BIG.email })
    expect(found[1]).toMatchObject({ rideCount: 1, totalKm: 200, email: null })
  })

  it('pages past the 1000 row default limit without losing rows', async () => {
    // One rider, 1005 events: a result is unique per (event, rider).
    const N = 1005
    const eventRows = Array.from({ length: N }, (_, i) => ({
      id: `00000000-0000-4000-a000-0000000c${String(i).padStart(4, '0')}`,
      slug: `${PREFIX}bulk-${i}`,
      name: `Bulk ${i}`,
      chapter_id: TORONTO_CHAPTER_ID,
      event_type: 'brevet',
      distance_km: 200,
      event_date: `${YEAR}-06-15`,
      status: 'completed',
    }))
    const rows = eventRows.map((e, i) => ({
      id: `00000000-0000-4000-a000-0000000d${String(i).padStart(4, '0')}`,
      event_id: e.id,
      rider_id: BIG.id,
      status: 'finished',
      finish_time: '10:30:00',
      season: YEAR,
      distance_km: 200,
      team_name: null,
    }))
    for (let i = 0; i < N; i += 500) {
      await checked(supabase.from('events').insert(eventRows.slice(i, i + 500)), 'bulk events')
    }
    // Same keys on every row, so nothing falls back to NULL instead of a default.
    for (let i = 0; i < rows.length; i += 500) {
      await checked(supabase.from('results').insert(rows.slice(i, i + 500)), 'bulk results')
    }
    const found = (await loadSeasonRiders(supabase, YEAR)).find((r) => r.slug === BIG.slug)
    expect(found?.rideCount).toBe(N)
  })
})

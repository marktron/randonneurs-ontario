import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase-server', () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }))
vi.mock('@/lib/errors', () => ({ logError: vi.fn() }))

import { loadSeasonReview } from '@/lib/year-in-review/load'

/** A chainable query that resolves to `result` at the end of any chain. */
function query(result: { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'neq', 'in', 'gte', 'lte']) q[m] = () => q
  q.maybeSingle = () => Promise.resolve(result)
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return q
}

const rider = { id: 'r1', slug: 's', first_name: 'A', last_name: 'B', rider_number: 1 }

beforeEach(() => mocks.from.mockReset())

describe('loadSeasonReview errors', () => {
  it('throws when the rider query fails', async () => {
    mocks.from.mockReturnValue(query({ data: null, error: { message: 'boom' } }))
    await expect(loadSeasonReview('s', 2026)).rejects.toThrow(/rider failed: boom/)
  })

  it('throws when the results query fails rather than returning a partial page', async () => {
    mocks.from.mockImplementation((table: string) =>
      table === 'riders'
        ? query({ data: rider, error: null })
        : query({ data: null, error: { message: 'results down' } })
    )
    await expect(loadSeasonReview('s', 2026)).rejects.toThrow(/results failed: results down/)
  })

  it('throws when the award query fails', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'riders') return query({ data: rider, error: null })
      if (table === 'rider_awards') return query({ data: null, error: { message: 'awards down' } })
      return query({ data: [], error: null })
    })
    await expect(loadSeasonReview('s', 2026)).rejects.toThrow(/seasonAwards failed: awards down/)
  })

  it('throws when the rides with other clubs fail to load', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'riders') return query({ data: rider, error: null })
      if (table === 'external_results') return query({ data: null, error: { message: 'ext down' } })
      return query({ data: [], error: null })
    })
    await expect(loadSeasonReview('s', 2026)).rejects.toThrow(/external failed: ext down/)
  })

  it('returns null for an unknown slug', async () => {
    mocks.from.mockReturnValue(query({ data: null, error: null }))
    expect(await loadSeasonReview('nobody', 2026)).toBeNull()
  })
})

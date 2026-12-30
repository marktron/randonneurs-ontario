/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { RiderEventResult, RiderYearResults } from '@/lib/data/results'

const mockGetRiderResults = vi.fn()

vi.mock('@/lib/data/results', () => ({
  getRiderBySlug: vi
    .fn()
    .mockResolvedValue({ slug: 'jane-doe', firstName: 'Jane', lastName: 'Doe' }),
  getRiderResults: (...args: unknown[]) => mockGetRiderResults(...args),
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound')
  },
}))

vi.mock('@/components/page-shell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import RiderPage from '@/app/riders/[slug]/page'

function result(overrides: Partial<RiderEventResult>): RiderEventResult {
  return {
    id: 'r-1',
    date: '2025-06-07',
    eventName: 'Test Brevet',
    distanceKm: 200,
    time: '10:00',
    status: 'finished',
    note: null,
    chapterSlug: 'toronto',
    eventType: 'brevet',
    teamName: null,
    awards: [],
    ...overrides,
  }
}

async function hrefsFor(
  results: RiderEventResult[],
  year = 2025
): Promise<Record<string, string[]>> {
  const years: RiderYearResults[] = [
    { year, completedCount: results.length, totalDistanceKm: 0, results, seasonAwards: [] },
  ]
  mockGetRiderResults.mockResolvedValueOnce(years)
  const Page = await RiderPage({ params: Promise.resolve({ slug: 'jane-doe' }) })
  const { container } = render(Page)

  // The page renders each result twice (mobile card and desktop table row).
  const byName: Record<string, string[]> = {}
  for (const a of Array.from(container.querySelectorAll('a[href^="/results/"]'))) {
    const name = a.textContent ?? ''
    ;(byName[name] ??= []).push(a.getAttribute('href') ?? '')
  }
  return byName
}

describe('RiderPage result links', () => {
  it('links a brevet to its chapter results page', async () => {
    const hrefs = await hrefsFor([result({ eventName: 'Spring 200' })])
    expect(hrefs['Spring 200']).toEqual([
      '/results/2025/toronto#event-2025-06-07',
      '/results/2025/toronto#event-2025-06-07',
    ])
  })

  // Chapter results pages exclude flèches and permanents; those live on
  // their own pages regardless of which chapter owns the event.
  it('links a flèche to the flèche results page, not the chapter page', async () => {
    const hrefs = await hrefsFor([
      result({ eventName: 'Fleche Ontario', eventType: 'fleche', date: '2025-05-17' }),
    ])
    expect(hrefs['Fleche Ontario']).toEqual([
      '/results/2025/fleche#event-2025-05-17',
      '/results/2025/fleche#event-2025-05-17',
    ])
  })

  it('links a permanent to the permanent results page, with or without a chapter', async () => {
    const hrefs = await hrefsFor([
      result({ id: 'p-1', eventName: 'Perm A', eventType: 'permanent', date: '2025-08-02' }),
      result({
        id: 'p-2',
        eventName: 'Perm B',
        eventType: 'permanent',
        date: '2025-08-09',
        chapterSlug: null,
      }),
    ])
    expect(hrefs['Perm A']).toEqual([
      '/results/2025/permanent#event-2025-08-02',
      '/results/2025/permanent#event-2025-08-02',
    ])
    expect(hrefs['Perm B']).toEqual([
      '/results/2025/permanent#event-2025-08-09',
      '/results/2025/permanent#event-2025-08-09',
    ])
  })

  it('uses the event date for the year, since results pages are filtered by date', async () => {
    // A result whose stored season differs from its event date.
    const hrefs = await hrefsFor([result({ eventName: 'Late 200', date: '2011-04-30' })], 2010)
    expect(hrefs['Late 200']).toEqual([
      '/results/2011/toronto#event-2011-04-30',
      '/results/2011/toronto#event-2011-04-30',
    ])
  })

  it('renders no link for a brevet with no chapter', async () => {
    const hrefs = await hrefsFor([result({ eventName: 'Orphan 200', chapterSlug: null })])
    expect(hrefs['Orphan 200']).toBeUndefined()
  })

  // A permanent or flèche with another club must not link to the club's own
  // permanent/flèche results page, which does not list it.
  it('renders no link for a ride with another club, and names the club in the notes', async () => {
    const club = 'Randonneurs USA · FL: Southern'
    const years: RiderYearResults[] = [
      {
        year: 2025,
        completedCount: 3,
        totalDistanceKm: 1179,
        results: [
          result({ id: 'x-1', eventName: 'Away 600', chapterSlug: null, club }),
          result({
            id: 'x-2',
            eventName: 'Away Perm',
            eventType: 'permanent',
            chapterSlug: null,
            club: 'Randonneurs USA',
          }),
          result({
            id: 'x-3',
            eventName: 'Away Fleche',
            eventType: 'fleche',
            chapterSlug: null,
            club,
          }),
        ],
        seasonAwards: [],
      },
    ]
    mockGetRiderResults.mockResolvedValueOnce(years)
    const Page = await RiderPage({ params: Promise.resolve({ slug: 'jane-doe' }) })
    const { container } = render(Page)

    expect(container.querySelectorAll('a[href^="/results/"]')).toHaveLength(0)
    const rows = Array.from(container.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent)
    )
    expect(rows.map((cells) => [cells[1], cells[4]])).toEqual([
      ['Away 600', club],
      ['Away Perm', 'Randonneurs USA · Permanent'],
      ['Away Fleche', club],
    ])
  })
})

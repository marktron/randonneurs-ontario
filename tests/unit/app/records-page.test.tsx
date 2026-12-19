/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { RiderRecord } from '@/types/records'

// The season tables on /records: last season's final standings always show,
// and the current season's pair only appears once it has finishers. Without
// this, rolling NEXT_PUBLIC_CURRENT_SEASON forward leaves two empty tables
// until the first result of the new season lands.

const mockGetRecentSeasonLeaders = vi.fn()

vi.mock('@/lib/season', () => ({
  getCurrentSeason: () => 2027,
}))

vi.mock('@/lib/data/records', () => ({
  getLifetimeRecords: async () => ({
    mostBrevets: [],
    highestDistance: [],
    mostActiveSeasons: [],
    mostPermanents: [],
    mostDevilWeeks: [],
    mostSuperRandonneurs: [],
    longestStreaks: [],
    srStreaks: [],
  }),
  getSeasonRecords: async () => ({ mostBrevetsInSeason: [], highestDistanceInSeason: [] }),
  getRecentSeasonLeaders: () => mockGetRecentSeasonLeaders(),
  getClubAchievements: async () => ({
    mostUniqueRiders: [],
    mostBrevetsOrganized: [],
    highestCumulativeDistance: [],
  }),
  getRouteRecords: async () => ({ byFrequency: [], byParticipants: [] }),
  getPbpRecords: async () => ({ mostCompletions: [], fastestTimes: [] }),
  getGraniteAnvilRecords: async () => ({ mostCompletions: [], fastestTimes: [] }),
}))

vi.mock('@/components/page-shell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string
    children: React.ReactNode
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

import RecordsPage from '@/app/records/page'

const leader = (name: string, value: number): RiderRecord => ({
  rank: 1,
  riderSlug: name.toLowerCase().replace(/\s+/g, '-'),
  riderName: name,
  value,
})

const heading = (name: string) => screen.queryByRole('heading', { name })

describe('RecordsPage season leader tables', () => {
  beforeEach(() => {
    mockGetRecentSeasonLeaders.mockReset()
  })

  it('shows only last season while the current season has no finishers', async () => {
    mockGetRecentSeasonLeaders.mockResolvedValue({
      current: { season: 2027, events: [], distance: [] },
      previous: {
        season: 2026,
        events: [leader('Last Season Rider', 21)],
        distance: [leader('Last Season Rider', 6400)],
      },
    })

    render(await RecordsPage())

    expect(heading('Most Events in 2026')).toBeInTheDocument()
    expect(heading('Highest Distance in 2026')).toBeInTheDocument()
    expect(heading('Most Events in 2027')).not.toBeInTheDocument()
    expect(heading('Highest Distance in 2027')).not.toBeInTheDocument()
    expect(screen.getAllByText('Last Season Rider').length).toBeGreaterThan(0)
  })

  it('shows the current season above last season once it has finishers', async () => {
    mockGetRecentSeasonLeaders.mockResolvedValue({
      current: {
        season: 2027,
        events: [leader('New Year Rider', 1)],
        distance: [leader('New Year Rider', 25)],
      },
      previous: {
        season: 2026,
        events: [leader('Last Season Rider', 21)],
        distance: [leader('Last Season Rider', 6400)],
      },
    })

    render(await RecordsPage())

    const current = heading('Most Events in 2027')
    const previous = heading('Most Events in 2026')
    expect(current).toBeInTheDocument()
    expect(heading('Highest Distance in 2027')).toBeInTheDocument()
    expect(previous).toBeInTheDocument()
    expect(heading('Highest Distance in 2026')).toBeInTheDocument()
    // Current season sits before last season in document order.
    expect(
      current!.compareDocumentPosition(previous!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(screen.getAllByText('New Year Rider').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Last Season Rider').length).toBeGreaterThan(0)
  })
})

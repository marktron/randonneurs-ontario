/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { RideRecord, rideSubtitle } from '@/components/year-in-review/ride-record'
import { ReviewHeader } from '@/components/year-in-review/review-header'
import { SeasonOverview } from '@/components/year-in-review/season-overview'
import { YearInReviewSheet } from '@/components/year-in-review/year-in-review-sheet'
import { awardLines, longestRide, seasonTotals } from '@/lib/year-in-review/summary'
import type { ReviewRide, SeasonReview } from '@/lib/year-in-review/types'
import { fixtureSeasonReview, type FixtureRiderSlug } from '@/tests/fixtures/year-in-review'

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}))

/** The fixture as the loader returns it: award titles already counted. */
function review(slug: FixtureRiderSlug): SeasonReview {
  const r = fixtureSeasonReview(slug)
  return { ...r, awards: awardLines(r.awards) }
}

describe('ReviewHeader', () => {
  it('shows the logo, the eyebrow with season and rider number, and the name', () => {
    render(<ReviewHeader name="Fred Chagnon" year={2026} riderNumber={833} awards={[]} />)
    expect(screen.getByRole('img', { name: 'Randonneurs Ontario' })).toHaveAttribute(
      'src',
      '/logo.svg'
    )
    expect(screen.getByText('2026 Season in review • Rider No 833')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Fred Chagnon' })).toBeInTheDocument()
  })

  it('leaves out the rider number when there is none', () => {
    render(<ReviewHeader name="New Rider" year={2026} riderNumber={null} awards={[]} />)
    expect(screen.getByText('2026 Season in review')).toBeInTheDocument()
  })

  it('lists the awards in one line separated by hidden middle dots', () => {
    render(
      <ReviewHeader
        name="Fred Chagnon"
        year={2026}
        riderNumber={833}
        awards={['Super Randonneur × 2', 'O-5000', 'Ontario Rover']}
      />
    )
    const list = screen.getByRole('list', { name: 'Awards' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      'Super Randonneur × 2',
      '·O-5000',
      '·Ontario Rover',
    ])
    expect(list.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2)
  })

  it('has no awards line when the rider has no awards', () => {
    render(<ReviewHeader name="Tiago" year={2026} riderNumber={1} awards={[]} />)
    expect(screen.queryByRole('list', { name: 'Awards' })).not.toBeInTheDocument()
  })
})

describe('SeasonOverview', () => {
  const fred = review('fred-chagnon')
  const longest = longestRide(fred.rides)!

  it('shows total distance, rides, elapsed time and the longest ride', () => {
    render(<SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} height={288} />)
    const value = (term: string) =>
      screen.getByText(term, { selector: 'dt' }).parentElement!.querySelector('dd')!.textContent
    expect(value('Total distance')).toBe('6,006km')
    expect(value('Completed rides')).toBe('18')
    expect(value('Elapsed time')).toBe('341h 42m')
    expect(value('Longest brevet')).toBe('1,000 km')
    expect(screen.getByText('Griddlecake 1000')).toBeInTheDocument()
    expect(screen.getByText('Sep 5 · 65:25')).toBeInTheDocument()
  })

  it('keeps every term and value in a group that is a direct child of the list', () => {
    const { container } = render(
      <SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} height={288} />
    )
    const dl = container.querySelector('dl')!
    const items = [...container.querySelectorAll('dt, dd')]
    expect(items).toHaveLength(9)
    for (const item of items) expect(item.parentElement!.parentElement).toBe(dl)
    for (const group of dl.children) expect(group.tagName).toBe('DIV')
  })

  it('steps the total down one size at 10,000 km', () => {
    const { container, rerender } = render(
      <SeasonOverview
        totals={{ totalKm: 9999, rideCount: 30, totalMinutes: 0 }}
        longest={longest}
        height={288}
      />
    )
    expect(container.querySelector('[data-size]')).toHaveAttribute('data-size', 'total')
    rerender(
      <SeasonOverview
        totals={{ totalKm: 10000, rideCount: 30, totalMinutes: 0 }}
        longest={longest}
        height={288}
      />
    )
    expect(container.querySelector('[data-size]')).toHaveAttribute('data-size', 'large-total')
  })

  it('says "Longest ride" when the longest ride is not a brevet', () => {
    const populaire: ReviewRide = { ...longest, eventType: 'populaire', distanceKm: 120 }
    render(<SeasonOverview totals={seasonTotals([populaire])} longest={populaire} height={288} />)
    expect(screen.getByText('Longest ride', { selector: 'dt' })).toBeInTheDocument()
  })
})

describe('RideRecord', () => {
  const fred = review('fred-chagnon')

  it('lists every ride in date order across two columns, the first filled first', () => {
    render(<RideRecord rides={fred.rides} columns={2} />)
    const lists = screen.getAllByRole('list')
    expect(lists).toHaveLength(2)
    const rows = lists.flatMap((l) => within(l).getAllByRole('listitem'))
    expect(rows).toHaveLength(18)
    expect(within(lists[0]).getAllByRole('listitem')).toHaveLength(9)
    expect(rows.map((r) => r.querySelector('time')!.getAttribute('datetime'))).toEqual(
      fred.rides.map((r) => r.date)
    )
    expect(lists[1]).toHaveAttribute('start', '10')
  })

  it('shows date, name, type and town, distance and time on each row', () => {
    render(<RideRecord rides={fred.rides} columns={2} />)
    const row = screen.getByText('Much Ado About Nothing').closest('li')!
    expect(within(row).getByText('Jul 11')).toBeInTheDocument()
    expect(within(row).getByText('Brevet · London')).toBeInTheDocument()
    expect(within(row).getByText('200 km')).toBeInTheDocument()
    expect(within(row).getByText('12:20')).toBeInTheDocument()
    expect(row.querySelector('svg')).toHaveAttribute('data-glyph', 'route')
  })

  it('shows the flèche with its dashed arrow and team name', () => {
    render(<RideRecord rides={fred.rides} columns={2} />)
    const row = screen.getByText('Flèche/Trace').closest('li')!
    expect(within(row).getByText('Chamois & Shenanigans')).toBeInTheDocument()
    expect(row.querySelector('svg')).toHaveAttribute('data-glyph', 'fleche')
  })

  it('draws the placeholder for a ride whose route line is missing', () => {
    const rides = [{ ...fred.rides[0], line: null, start: null }]
    const { container } = render(<RideRecord rides={rides} columns={1} />)
    expect(container.querySelector('svg')).toHaveAttribute('data-glyph', 'placeholder')
  })

  it('uses one list for a one-column season', () => {
    render(<RideRecord rides={fred.rides.slice(0, 5)} columns={1} />)
    expect(screen.getAllByRole('list')).toHaveLength(1)
  })
})

describe('rideSubtitle', () => {
  it('gives the type alone when the start town is unknown', () => {
    expect(rideSubtitle({ eventType: 'permanent', startTown: null, teamName: null })).toBe(
      'Permanent'
    )
  })

  it('falls back to "Flèche" for a flèche with no team name', () => {
    expect(rideSubtitle({ eventType: 'fleche', startTown: null, teamName: null })).toBe('Flèche')
  })
})

describe('YearInReviewSheet', () => {
  it('assembles header, map, overview, timeline and ride record for a full season', () => {
    render(<YearInReviewSheet review={review('fred-chagnon')} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Fred Chagnon' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /^Map with every route/ })).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: /Devil Week and the longest ride are labelled/ })
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Ride record' })).toBeInTheDocument()
    expect(screen.getAllByRole('list', { name: '' })).toHaveLength(2)
  })

  it('gives a short season one list column and a taller map', () => {
    render(<YearInReviewSheet review={review('tiago-varella-cid')} />)
    const map = screen.getByRole('img', { name: /^Map with every route/ })
    const [, , , mapHeight] = map.getAttribute('viewBox')!.split(' ').map(Number)
    expect(mapHeight).toBeGreaterThan(288)
    expect(mapHeight).toBeLessThanOrEqual(400)
    expect(screen.getAllByRole('list')).toHaveLength(1)
  })

  it('shows a short message instead of an empty layout when there are no completed rides', () => {
    const empty: SeasonReview = { ...review('tiago-varella-cid'), rides: [] }
    render(<YearInReviewSheet review={empty} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Tiago Varella-Cid' })).toBeInTheDocument()
    expect(screen.getByText(/No completed rides in 2026/)).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Map/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Ride record')).not.toBeInTheDocument()
  })
})

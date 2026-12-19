/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { RideRecord } from '@/components/year-in-review/ride-record'
import { ReviewHeader } from '@/components/year-in-review/review-header'
import { SeasonOverview } from '@/components/year-in-review/season-overview'
import { YearInReviewSheet } from '@/components/year-in-review/year-in-review-sheet'
import { META_SIZE_PT, PART_BREAK, SPACE_PT, TYPE } from '@/components/year-in-review/typography'
import { MAP_MAX_HEIGHT, MAP_MIN_HEIGHT } from '@/lib/year-in-review/layout'
import { awardLines, longestRide, seasonTotals } from '@/lib/year-in-review/summary'
import type { ReviewRide, SeasonReview } from '@/lib/year-in-review/types'
import { fixtureSeasonReview, type FixtureRiderSlug } from '@/tests/fixtures/year-in-review'

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}))

/** True when the element carries every class of `classes` (a type style, say). */
function hasClasses(el: Element, classes: string): boolean {
  return classes
    .split(/\s+/)
    .filter(Boolean)
    .every((c) => el.classList.contains(c))
}

describe('type and spacing', () => {
  const points = (classes: string) =>
    [...classes.matchAll(/text-\[([\d.]+)pt\]/g)].map((m) => Number(m[1]))

  it('has six type styles and none prints under 8 pt', () => {
    expect(Object.keys(TYPE)).toHaveLength(6)
    for (const style of Object.values(TYPE)) {
      for (const size of points(style)) expect(size).toBeGreaterThanOrEqual(8)
    }
  })

  it('sets the timeline text at the meta size', () => {
    expect(points(TYPE.meta)).toEqual([META_SIZE_PT])
  })

  it('sets secondary text in the muted grey and primary text in ink', () => {
    expect(TYPE.meta).toMatch(/\btext-muted-foreground\b/)
    for (const style of [TYPE.display, TYPE.hero, TYPE.stat, TYPE.heading, TYPE.body]) {
      expect(style).not.toMatch(/text-muted-foreground/)
      expect(style).toMatch(/\btext-neutral-800\b/)
    }
  })

  it('spaces the parts further apart than anything inside a part', () => {
    const steps = Object.values(SPACE_PT)
    expect(steps).toEqual([...steps].sort((a, b) => a - b))
    expect(Math.max(...steps)).toBe(SPACE_PT.part)
    expect(SPACE_PT.part).toBeGreaterThan(SPACE_PT.section)
  })
})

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

  it('reads eyebrow, name, awards in that order, with the logo after them in the top-right corner', () => {
    const { container } = render(
      <ReviewHeader name="Fred Chagnon" year={2026} riderNumber={833} awards={['O-5000']} />
    )
    const header = container.querySelector('header')!
    const [text, logo] = [...header.children]
    expect(logo.tagName).toBe('IMG')
    expect([...text.children].map((el) => el.tagName)).toEqual(['P', 'H1', 'UL'])
    expect(text.children[0]).toHaveTextContent('2026 Season in review')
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

  it('sets the name in the display style', () => {
    render(<ReviewHeader name="Fred Chagnon" year={2026} riderNumber={833} awards={[]} />)
    expect(hasClasses(screen.getByRole('heading', { level: 1 }), TYPE.display)).toBe(true)
  })

  it('sets the awards line in the body style, each award in its badge colour', () => {
    render(
      <ReviewHeader
        name="Fred Chagnon"
        year={2026}
        riderNumber={833}
        awards={['Super Randonneur × 2', 'O-5000']}
      />
    )
    const list = screen.getByRole('list', { name: 'Awards' })
    expect(hasClasses(list, TYPE.body)).toBe(true)
    // Each award takes its badge's text colour, count included.
    expect(within(list).getByText('Super Randonneur × 2')).toHaveClass('text-amber-800')
    expect(within(list).getByText('O-5000')).toHaveClass('text-cyan-800')
  })

  it('sets an award with no badge colour of its own in the default badge colour', () => {
    render(<ReviewHeader name="Fred" year={2026} riderNumber={1} awards={['Some New Award']} />)
    expect(screen.getByText('Some New Award')).toHaveClass('text-zinc-800')
  })

  it('keeps each award on one line and lets the line break after a dot', () => {
    render(
      <ReviewHeader
        name="Fred Chagnon"
        year={2026}
        riderNumber={833}
        awards={['Super Randonneur × 2', 'O-5000']}
      />
    )
    const list = screen.getByRole('list', { name: 'Awards' })
    const dot = list.querySelector('[aria-hidden="true"]')!
    expect(dot).toHaveClass('text-muted-foreground')
    // An award never breaks across lines; the line may break after a dot.
    expect(within(list).getByText('O-5000')).toHaveClass('whitespace-nowrap')
    expect(list.querySelector('wbr')).not.toBeNull()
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
    render(<SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} />)
    const value = (term: string) =>
      screen.getByText(term, { selector: 'dt' }).parentElement!.querySelector('dd')!.textContent
    expect(value('Total distance')).toBe('6,006km')
    expect(value('Completed rides')).toBe('18')
    expect(value('Elapsed time')).toBe('341h 42m')
    expect(value('Longest brevet')).toBe('1,000 km')
    expect(screen.getByText('Griddlecake')).toBeInTheDocument()
    expect(screen.getByText('Sep 5 · 65:25')).toBeInTheDocument()
  })

  it('sets the panel in order: total distance, the two figures, then the longest ride', () => {
    const { container } = render(
      <SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} />
    )
    expect([...container.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
      'Total distance',
      'Completed rides',
      'Elapsed time',
      'Longest brevet',
    ])
    // The total's label sits above its figure: no reversed group around it.
    const total = screen.getByText('Total distance', { selector: 'dt' }).parentElement!
    expect(total.className).not.toMatch(/reverse/)
    expect(total.firstElementChild!.tagName).toBe('DT')
  })

  it('draws no route outline in the panel', () => {
    const { container } = render(
      <SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} />
    )
    expect(container.querySelector('svg')).toBeNull()
  })

  it('has one rule, above the longest ride', () => {
    const { container } = render(
      <SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} />
    )
    const ruled = [...container.querySelectorAll('dl > div')].filter((g) =>
      /\bborder-t\b|\bborder-y\b/.test(g.className)
    )
    expect(ruled).toHaveLength(1)
    expect(ruled[0].querySelector('dt')).toHaveTextContent('Longest brevet')
  })

  it('drops the "DW: " from a Devil Week longest ride', () => {
    const dw: ReviewRide = { ...longest, name: 'DW: Great Grimsby Gambit', devilWeek: true }
    render(<SeasonOverview totals={seasonTotals([dw])} longest={dw} />)
    expect(screen.getByText('Great Grimsby Gambit')).toBeInTheDocument()
  })

  it('keeps every term and value in a group that is a direct child of the list', () => {
    const { container } = render(
      <SeasonOverview totals={seasonTotals(fred.rides)} longest={longest} />
    )
    const dl = container.querySelector('dl')!
    const items = [...container.querySelectorAll('dt, dd')]
    expect(items).toHaveLength(9)
    for (const item of items) expect(item.parentElement!.parentElement).toBe(dl)
    for (const group of dl.children) expect(group.tagName).toBe('DIV')
  })

  it('sets the total distance at the same size as the name on the sheet', () => {
    const size = (style: string) => style.match(/sheet:text-\[([\d.]+)pt\]/)?.[1]
    expect(TYPE.hero).toMatch(/(^|\s)text-\[40pt\]/)
    expect(size(TYPE.display)).toBe('40')
  })

  it('says "Longest brevet" even when the longest ride is not a brevet', () => {
    const populaire: ReviewRide = { ...longest, eventType: 'populaire', distanceKm: 120 }
    render(<SeasonOverview totals={seasonTotals([populaire])} longest={populaire} />)
    expect(screen.getByText('Longest brevet', { selector: 'dt' })).toBeInTheDocument()
  })
})

describe('RideRecord', () => {
  const fred = review('fred-chagnon')

  it('lists every ride in date order across two columns, the first filled first', () => {
    render(<RideRecord rides={fred.rides} />)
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

  it('shows one line a ride in the compact form: date, name, distance and time, no outline or type', () => {
    const { container } = render(<RideRecord rides={fred.rides} compact />)
    expect(container.querySelector('[data-rows]')).toHaveAttribute('data-rows', 'compact')
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(18)
    const row = screen.getByText('Much Ado About Nothing').closest('li')!
    expect(within(row).getByText('Jul 11')).toBeInTheDocument()
    expect(within(row).getByText('200 km')).toBeInTheDocument()
    expect(within(row).getByText('12:20')).toBeInTheDocument()
    expect(row.querySelector('svg')).toBeNull()
    expect(within(row).queryByText(/Brevet/)).not.toBeInTheDocument()
    expect(hasClasses(screen.getByText('Much Ado About Nothing'), TYPE.body)).toBe(true)
  })

  it('uses the full row unless told to be compact', () => {
    const { container } = render(<RideRecord rides={fred.rides} />)
    expect(container.querySelector('[data-rows]')).toHaveAttribute('data-rows', 'full')
  })

  it('shows date, name, type and town, distance and time on each row', () => {
    render(<RideRecord rides={fred.rides} />)
    const row = screen.getByText('Much Ado About Nothing').closest('li')!
    expect(within(row).getByText('Jul 11')).toBeInTheDocument()
    expect(within(row).getByText('Brevet · London')).toBeInTheDocument()
    expect(within(row).getByText('200 km')).toBeInTheDocument()
    expect(within(row).getByText('12:20')).toBeInTheDocument()
    expect(row.querySelector('svg')).toHaveAttribute('data-glyph', 'route')
  })

  it('sets name and distance as primary text, date, type and town and time as secondary', () => {
    render(<RideRecord rides={fred.rides} />)
    const row = screen.getByText('Much Ado About Nothing').closest('li')!
    const primary = ['Much Ado About Nothing', '200 km']
    const secondary = ['Jul 11', 'Brevet · London', '12:20']
    for (const text of primary) {
      expect(hasClasses(within(row).getByText(text), TYPE.body)).toBe(true)
    }
    for (const text of secondary) {
      expect(hasClasses(within(row).getByText(text), TYPE.meta)).toBe(true)
    }
  })

  it('sets the rows the row gap apart', () => {
    render(<RideRecord rides={fred.rides} />)
    for (const list of screen.getAllByRole('list')) expect(list).toHaveClass('gap-(--yir-row)')
  })

  it('shows the flèche with its dashed arrow and team name', () => {
    render(<RideRecord rides={fred.rides} />)
    const row = screen.getByText('Flèche/Trace').closest('li')!
    expect(within(row).getByText('Chamois & Shenanigans')).toBeInTheDocument()
    expect(row.querySelector('svg')).toHaveAttribute('data-glyph', 'fleche')
  })

  it('draws the placeholder for a ride whose route line is missing', () => {
    const rides = [{ ...fred.rides[0], line: null, start: null }]
    const { container } = render(<RideRecord rides={rides} />)
    expect(container.querySelector('svg')).toHaveAttribute('data-glyph', 'placeholder')
  })

  it('keeps a short season on the same two columns, the first filled first', () => {
    render(<RideRecord rides={fred.rides.slice(0, 5)} />)
    const lists = screen.getAllByRole('list')
    expect(lists.map((l) => within(l).getAllByRole('listitem').length)).toEqual([3, 2])
  })

  it('uses one list for a one-ride season', () => {
    render(<RideRecord rides={fred.rides.slice(0, 1)} />)
    expect(screen.getAllByRole('list')).toHaveLength(1)
  })

  it('shows a Devil Week ride without its "DW: " and with Devil Week as its type', () => {
    render(<RideRecord rides={fred.rides} />)
    expect(screen.queryByText(/^DW:/)).not.toBeInTheDocument()
    const row = screen.getByText('Great Grimsby Gambit').closest('li')!
    expect(within(row).getByText('Devil Week · Grimsby')).toBeInTheDocument()
  })

  it('never cuts a name short: no truncation and no title tooltip', () => {
    const long = { ...fred.rides[0], name: 'A Very Long Ride Name That Will Need Two Lines' }
    const { container } = render(<RideRecord rides={[long]} />)
    const name = screen.getByText(long.name)
    expect(name.className).not.toMatch(/truncate|ellipsis|line-clamp|nowrap/)
    expect(container.querySelector('[title]')).toBeNull()
  })

  it('has no rule between rows', () => {
    const { container } = render(<RideRecord rides={fred.rides} />)
    for (const el of container.querySelectorAll('ol, li')) {
      expect(el.className).not.toMatch(/\bborder/)
    }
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

  it('heads the timeline "The season", in the same style as "Ride record"', () => {
    render(<YearInReviewSheet review={review('fred-chagnon')} />)
    const season = screen.getByRole('heading', { level: 2, name: 'The season' })
    const record = screen.getByRole('heading', { level: 2, name: 'Ride record' })
    expect(season.className).toBe(record.className)
    const section = season.closest('section')!
    expect(within(section).getByRole('region', { name: 'Season timeline' })).toBeInTheDocument()
  })

  it('marks a season that fits one page, and not a longer one, for the print stylesheet', () => {
    const fred = review('fred-chagnon')
    const { container, rerender } = render(<YearInReviewSheet review={fred} />)
    expect(container.querySelector('article')).toHaveAttribute('data-one-page')
    const long = {
      ...fred,
      rides: [...fred.rides, ...fred.rides, ...fred.rides].map((r, i) => ({
        ...r,
        resultId: `r${i}`,
      })),
    }
    rerender(<YearInReviewSheet review={long} />)
    expect(container.querySelector('article')).not.toHaveAttribute('data-one-page')
    // Too long for the full row, so the ride record is compact.
    expect(container.querySelector('[data-rows]')).toHaveAttribute('data-rows', 'compact')
  })

  it('reads as three parts: the summary, then the season and the ride record, each opened by a gap and no rule', () => {
    const { container } = render(<YearInReviewSheet review={review('fred-chagnon')} />)
    const sections = [...container.querySelectorAll('article > section')]
    expect(
      sections.map((s) => s.getAttribute('aria-label') ?? s.getAttribute('aria-labelledby'))
    ).toEqual(['Season overview', 'season-timeline-heading', 'ride-record-heading'])
    const [summary, season, record] = sections
    expect(summary.className).not.toMatch(/\bborder/)
    expect(summary).not.toHaveClass('mt-(--yir-part)')
    for (const part of [season, record]) {
      expect(hasClasses(part, PART_BREAK)).toBe(true)
      expect(part.className).not.toMatch(/\bborder/)
      expect(part.firstElementChild!.tagName).toBe('H2')
      expect(hasClasses(part.firstElementChild!, TYPE.heading)).toBe(true)
    }
  })

  it('gives a short season a taller map and keeps its ride record in two columns', () => {
    render(<YearInReviewSheet review={review('tiago-varella-cid')} />)
    const map = screen.getByRole('img', { name: /^Map with every route/ })
    const [, , , mapHeight] = map.getAttribute('viewBox')!.split(' ').map(Number)
    expect(mapHeight).toBeGreaterThan(MAP_MIN_HEIGHT)
    expect(mapHeight).toBeLessThanOrEqual(MAP_MAX_HEIGHT)
    expect(screen.getAllByRole('list')).toHaveLength(2)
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

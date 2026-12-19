/**
 * @vitest-environment happy-dom
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { signYearInReview } from '@/lib/year-in-review/link'
import { awardLines } from '@/lib/year-in-review/summary'
import { fixtureSeasonReview } from '@/tests/fixtures/year-in-review'

const mockLoad = vi.fn()
const mockClub = vi.fn()
const mockNote = vi.fn()

vi.mock('@/lib/year-in-review/load', () => ({
  loadSeasonReview: (slug: string, year: number) => mockLoad(slug, year),
}))
vi.mock('@/lib/year-in-review/club-totals', () => ({
  getClubSeasonTotals: (year: number) => mockClub(year),
}))
vi.mock('@/lib/year-in-review/club-note', () => ({
  getClubNote: (year: number) => mockNote(year),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const SECRET = 'test-secret-for-year-in-review-pages-0123456789'
const previous = process.env.YEAR_IN_REVIEW_SECRET
process.env.YEAR_IN_REVIEW_SECRET = SECRET

afterAll(() => {
  if (previous === undefined) delete process.env.YEAR_IN_REVIEW_SECRET
  else process.env.YEAR_IN_REVIEW_SECRET = previous
})

const fred = fixtureSeasonReview('fred-chagnon')
const fredReview = { ...fred, awards: awardLines(fred.awards) }

async function load() {
  return import('@/app/year-in-review/[year]/[slug]/page')
}

function props(year: string, slug: string, k?: string | string[]) {
  return {
    params: Promise.resolve({ year, slug }),
    searchParams: Promise.resolve(k === undefined ? {} : { k }),
  }
}

async function renderPage(year: string, slug: string, k?: string | string[]) {
  const { default: Page } = await load()
  return render(await Page(props(year, slug, k)))
}

describe('/year-in-review/[year]/[slug] access', () => {
  beforeEach(() => {
    mockLoad.mockReset()
    mockLoad.mockResolvedValue(fredReview)
    mockClub.mockReset()
    mockClub.mockResolvedValue(null)
    mockNote.mockReset()
    mockNote.mockReturnValue(null)
  })

  const goodKey = () => signYearInReview('fred-chagnon', 2026)

  it.each([
    ['no key', '2026', 'fred-chagnon', undefined],
    ['an empty key', '2026', 'fred-chagnon', ''],
    ['a wrong key', '2026', 'fred-chagnon', 'AAAAAAAAAAAAAAAAAAAAAA'],
    ['two keys', '2026', 'fred-chagnon', ['a', 'b']],
  ])('is not found with %s, and never loads the season', async (_case, year, slug, k) => {
    await expect(renderPage(year, slug, k)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("is not found with another rider's key, and never loads the season", async () => {
    const k = signYearInReview('tiago-varella-cid', 2026)
    await expect(renderPage('2026', 'fred-chagnon', k)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("is not found with another season's key, and never loads the season", async () => {
    const k = signYearInReview('fred-chagnon', 2025)
    await expect(renderPage('2026', 'fred-chagnon', k)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it.each(['26', '02026', '2026x', '1899', '3000'])(
    'is not found for the year "%s", and never loads the season',
    async (year) => {
      await expect(renderPage(year, 'fred-chagnon', goodKey())).rejects.toThrow('NEXT_NOT_FOUND')
      expect(mockLoad).not.toHaveBeenCalled()
    }
  )

  it('is not found for an unknown rider with a valid key for that slug', async () => {
    mockLoad.mockResolvedValue(null)
    const k = signYearInReview('nobody-here', 2026)
    await expect(renderPage('2026', 'nobody-here', k)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockLoad).toHaveBeenCalledWith('nobody-here', 2026)
  })

  it('is not found for every request when the server has no secret', async () => {
    const k = goodKey()
    delete process.env.YEAR_IN_REVIEW_SECRET
    try {
      await expect(renderPage('2026', 'fred-chagnon', k)).rejects.toThrow('NEXT_NOT_FOUND')
      expect(mockLoad).not.toHaveBeenCalled()
    } finally {
      process.env.YEAR_IN_REVIEW_SECRET = SECRET
    }
  })

  it("renders the rider's name and totals with the right key", async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    expect(mockLoad).toHaveBeenCalledWith('fred-chagnon', 2026)
    expect(screen.getByRole('heading', { level: 1, name: 'Fred Chagnon' })).toBeInTheDocument()
    expect(screen.getByText('341h 42m')).toBeInTheDocument()
    expect(screen.getByText('6,006')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument()
  })

  it('shows the club panel above the sheet when the season has club totals', async () => {
    mockClub.mockResolvedValue({
      distanceKm: 188732,
      riders: 173,
      rides: 589,
      events: 63,
      superRandonneurs: 32,
    })
    await renderPage('2026', 'fred-chagnon', goodKey())
    expect(mockClub).toHaveBeenCalledWith(2026)
    const strip = screen.getByRole('region', { name: 'The club' })
    const sheet = screen.getByRole('article')
    expect(strip.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("shows the season's note when there are no totals", async () => {
    mockNote.mockReturnValue('A wet spring and a long autumn.')
    await renderPage('2026', 'fred-chagnon', goodKey())
    expect(mockNote).toHaveBeenCalledWith(2026)
    const panel = screen.getByRole('region', { name: 'The club' })
    expect(panel).toHaveTextContent('A wet spring and a long autumn.')
  })

  it('shows no club panel with neither totals nor a note', async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    expect(screen.queryByRole('region', { name: 'The club' })).not.toBeInTheDocument()
  })

  it('never loads club totals or the note without a valid key', async () => {
    await expect(renderPage('2026', 'fred-chagnon', 'nope')).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockClub).not.toHaveBeenCalled()
    expect(mockNote).not.toHaveBeenCalled()
  })

  it('credits the map data under the sheet, on screen only', async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    const credit = screen.getByText(/Open Government Licence – Canada/)
    expect(credit).toHaveTextContent('Natural Earth')
    expect(credit).toHaveTextContent('U.S. Geological Survey')
    expect(credit.closest('.print\\:hidden')).not.toBeNull()
  })

  it('links home from the top of the page, on screen only', async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    const home = screen.getByRole('link', { name: 'Randonneurs Ontario home' })
    expect(home).toHaveAttribute('href', '/')
    expect(home.closest('header')).toHaveClass('print:hidden')
    const title = screen.getByRole('heading', { level: 1, name: '2026 Season in Review' })
    expect(home.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('titles the page, then heads the rider part with the buttons beside it', async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    const title = screen.getByRole('heading', { level: 1, name: '2026 Season in Review' })
    expect(title.closest('header')).toHaveClass('print:hidden')
    const part = screen.getByRole('region', { name: 'Your season' })
    const heading = screen.getByRole('heading', { level: 2, name: 'Your season' })
    const print = screen.getByRole('button', { name: 'Print' })
    // Heading and buttons share one screen-only row, above the sheet.
    expect(heading.parentElement).toContainElement(print)
    expect(heading.parentElement).toHaveClass('print:hidden')
    const sheet = screen.getByRole('article')
    expect(part).toContainElement(sheet)
    expect(print.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('puts the buttons below the club panel', async () => {
    mockNote.mockReturnValue('A note.')
    await renderPage('2026', 'fred-chagnon', goodKey())
    const club = screen.getByRole('region', { name: 'The club' })
    const print = screen.getByRole('button', { name: 'Print' })
    expect(club.compareDocumentPosition(print) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('links to the share image with the same key, as a download', async () => {
    const k = goodKey()
    await renderPage('2026', 'fred-chagnon', k)
    const link = screen.getByRole('link', { name: 'Download shareable image' })
    expect(link).toHaveAttribute('href', `/year-in-review/2026/fred-chagnon/postcard?k=${k}`)
    expect(link).toHaveAttribute('download', 'fred-chagnon-2026-season.png')
  })

  it('says on keyboard focus that the share image is sized for social media', async () => {
    await renderPage('2026', 'fred-chagnon', goodKey())
    const link = screen.getByRole('link', { name: 'Download shareable image' })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.focus(link)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/sized for social media/)
  })

  it('offers no postcard for a season with no finished ride', async () => {
    mockLoad.mockResolvedValue({ ...fredReview, rides: [] })
    await renderPage('2026', 'fred-chagnon', goodKey())
    expect(screen.queryByRole('link', { name: 'Download shareable image' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument()
  })
})

describe('/year-in-review/[year]/[slug] metadata', () => {
  beforeEach(() => {
    mockLoad.mockReset()
    mockLoad.mockResolvedValue(fredReview)
    mockClub.mockReset()
    mockClub.mockResolvedValue(null)
    mockNote.mockReset()
    mockNote.mockReturnValue(null)
  })

  it('titles the page with the rider and season, keeps it out of search and drops the referrer', async () => {
    const { generateMetadata } = await load()
    const k = signYearInReview('fred-chagnon', 2026)
    const metadata = await generateMetadata(props('2026', 'fred-chagnon', k))
    expect(metadata.title).toBe('Fred Chagnon: 2026 season in review')
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.referrer).toBe('no-referrer')
  })

  it('names no rider and loads nothing without a valid key', async () => {
    const { generateMetadata } = await load()
    const metadata = await generateMetadata(props('2026', 'fred-chagnon', 'wrong'))
    expect(metadata.title).toBe('Page not found')
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it('renders per request', async () => {
    const { dynamic } = await load()
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('parseSeason', () => {
  it('accepts four-digit years from 1980 to the current year', async () => {
    const { parseSeason } = await import('@/lib/year-in-review/access')
    const now = new Date('2026-12-06T12:00:00Z')
    expect(parseSeason('1980', now)).toBe(1980)
    expect(parseSeason('2026', now)).toBe(2026)
    expect(parseSeason('2027', now)).toBeNull()
    expect(parseSeason('1979', now)).toBeNull()
  })
})

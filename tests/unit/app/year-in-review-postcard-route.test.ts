import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { signYearInReview } from '@/lib/year-in-review/link'
import { awardLines } from '@/lib/year-in-review/summary'
import { fixtureSeasonReview } from '@/tests/fixtures/year-in-review'

const mockLoad = vi.fn()
vi.mock('@/lib/year-in-review/load', () => ({
  loadSeasonReview: (slug: string, year: number) => mockLoad(slug, year),
}))

const mockFonts = vi.fn()
vi.mock('@/lib/og/fonts', () => ({
  loadPostcardFonts: () => mockFonts(),
}))

const mockLogError = vi.fn()
vi.mock('@/lib/errors', () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}))

// The real ImageResponse needs the fonts from the network; the card's layout
// has its own tests. This stands in with a fixed body and records its input.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const imageCalls: Array<{ options: { width: number; height: number; fonts: unknown[] } }> = []
vi.mock('next/og', () => ({
  ImageResponse: class extends Response {
    constructor(_element: unknown, options: { width: number; height: number; fonts: unknown[] }) {
      super(PNG_BYTES, { headers: { 'Content-Type': 'image/png' } })
      imageCalls.push({ options })
    }
  },
}))

import { GET } from '@/app/year-in-review/[year]/[slug]/postcard/route'

const SECRET = 'test-secret-for-year-in-review-pages-0123456789'
const previous = process.env.YEAR_IN_REVIEW_SECRET
process.env.YEAR_IN_REVIEW_SECRET = SECRET

afterAll(() => {
  if (previous === undefined) delete process.env.YEAR_IN_REVIEW_SECRET
  else process.env.YEAR_IN_REVIEW_SECRET = previous
})

const fred = fixtureSeasonReview('fred-chagnon')
const fredReview = { ...fred, awards: awardLines(fred.awards) }
const font = new ArrayBuffer(8)

function get(year: string, slug: string, k?: string | string[]) {
  const url = new URL(`http://localhost/year-in-review/${year}/${slug}/postcard`)
  for (const key of k === undefined ? [] : Array.isArray(k) ? k : [k]) {
    url.searchParams.append('k', key)
  }
  return GET(new NextRequest(url), { params: Promise.resolve({ year, slug }) })
}

const goodKey = () => signYearInReview('fred-chagnon', 2026)

describe('/year-in-review/[year]/[slug]/postcard access', () => {
  beforeEach(() => {
    mockLoad.mockReset()
    mockLoad.mockResolvedValue(fredReview)
    mockFonts.mockReset()
    mockFonts.mockResolvedValue({ serif: font, serifItalic: font, sansMedium: font })
    mockLogError.mockReset()
    imageCalls.length = 0
  })

  async function expectNotFound(response: Response) {
    expect(response.status).toBe(404)
    expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(imageCalls).toHaveLength(0)
  }

  it.each([
    ['no key', undefined],
    ['an empty key', ''],
    ['a wrong key', 'AAAAAAAAAAAAAAAAAAAAAA'],
    ['two keys, the first one right', [signYearInReview('fred-chagnon', 2026), 'b']],
  ])('is not found with %s, and never loads the season', async (_case, k) => {
    await expectNotFound(await get('2026', 'fred-chagnon', k))
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("is not found with another rider's key, and never loads the season", async () => {
    const k = signYearInReview('tiago-varella-cid', 2026)
    await expectNotFound(await get('2026', 'fred-chagnon', k))
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("is not found with another season's key, and never loads the season", async () => {
    const k = signYearInReview('fred-chagnon', 2025)
    await expectNotFound(await get('2026', 'fred-chagnon', k))
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it.each(['26', '02026', '2026x', '1899', '3000'])(
    'is not found for the year "%s", and never loads the season',
    async (year) => {
      await expectNotFound(await get(year, 'fred-chagnon', goodKey()))
      expect(mockLoad).not.toHaveBeenCalled()
    }
  )

  it('is not found for an unknown rider with a valid key for that slug', async () => {
    mockLoad.mockResolvedValue(null)
    await expectNotFound(await get('2026', 'nobody-here', signYearInReview('nobody-here', 2026)))
    expect(mockLoad).toHaveBeenCalledWith('nobody-here', 2026)
  })

  it('is not found for every request when the server has no secret', async () => {
    const k = goodKey()
    delete process.env.YEAR_IN_REVIEW_SECRET
    try {
      await expectNotFound(await get('2026', 'fred-chagnon', k))
      expect(mockLoad).not.toHaveBeenCalled()
    } finally {
      process.env.YEAR_IN_REVIEW_SECRET = SECRET
    }
  })

  it('is not found for a season with no finished ride', async () => {
    mockLoad.mockResolvedValue({ ...fredReview, rides: [] })
    await expectNotFound(await get('2026', 'fred-chagnon', goodKey()))
  })

  it('draws a private 1080 x 1350 PNG with the right key', async () => {
    const response = await get('2026', 'fred-chagnon', goodKey())
    expect(mockLoad).toHaveBeenCalledWith('fred-chagnon', 2026)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(response.headers.get('Content-Disposition')).toBe(
      'inline; filename="fred-chagnon-2026-season.png"'
    )
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_BYTES)
    expect(imageCalls).toHaveLength(1)
    expect(imageCalls[0].options).toMatchObject({ width: 1080, height: 1350 })
    expect(imageCalls[0].options.fonts).toEqual([
      { name: 'Noto Serif', data: font, weight: 400, style: 'normal' },
      { name: 'Noto Serif', data: font, weight: 400, style: 'italic' },
      { name: 'Noto Sans', data: font, weight: 500, style: 'normal' },
    ])
  })

  it('answers 500 and logs when the fonts cannot be loaded', async () => {
    mockFonts.mockRejectedValue(new Error('offline'))
    const response = await get('2026', 'fred-chagnon', goodKey())
    expect(response.status).toBe(500)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ operation: 'yearInReviewPostcard' })
    )
  })
})

/**
 * The rider's season postcard: a 1080 x 1350 PNG for social media. See
 * docs/year-in-review.md ("Postcard").
 *
 * Gated by the same signed `k` as the page, checked before the database is
 * touched. A bad year or key, an unknown rider and a season with no finished
 * ride all get the same plain 404. The image is private: never stored by a
 * shared cache, and kept out of search.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import type { NextRequest } from 'next/server'
import {
  postcardCard,
  postcardReliefFiles,
  POSTCARD_SANS,
  POSTCARD_SERIF,
} from '@/components/year-in-review/postcard-card'
import { logError } from '@/lib/errors'
import { loadPostcardFonts } from '@/lib/og/fonts'
import { reviewForKey } from '@/lib/year-in-review/access'
import { CARD_HEIGHT, CARD_WIDTH, postcardFileName } from '@/lib/year-in-review/postcard'
import { RELIEF_PATH } from '@/lib/year-in-review/relief'

export const dynamic = 'force-dynamic'

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

let logoDataUri: Promise<string> | null = null

function getLogo(): Promise<string> {
  logoDataUri ??= readFile(join(process.cwd(), 'public', 'logo.svg')).then(
    (svg) => `data:image/svg+xml;base64,${svg.toString('base64')}`
  )
  return logoDataUri
}

const reliefDataUris = new Map<string, Promise<string | null>>()

/**
 * A relief image as a data URI, read once per server instance. Null when the
 * file cannot be read: the card is then drawn with plain land there.
 */
function getRelief(file: string): Promise<string | null> {
  let cached = reliefDataUris.get(file)
  if (!cached) {
    cached = readFile(join(process.cwd(), 'public', RELIEF_PATH, file)).then(
      (jpeg) => `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      (error) => {
        logError(error, { operation: 'yearInReviewPostcard.relief', context: { file } })
        return null
      }
    )
    reliefDataUris.set(file, cached)
  }
  return cached
}

function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...PRIVATE_HEADERS },
  })
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ year: string; slug: string }> }
): Promise<Response> {
  const { year, slug } = await params
  // Two `k` values are refused, as on the page (where they arrive as an array).
  const keys = request.nextUrl.searchParams.getAll('k')
  const review = await reviewForKey(year, slug, keys.length === 1 ? keys[0] : undefined)
  if (!review) return notFound()

  try {
    const files = postcardReliefFiles(review)
    const [fonts, logoSrc, ...images] = await Promise.all([
      loadPostcardFonts(),
      getLogo(),
      ...files.map(getRelief),
    ])
    const relief: Record<string, string> = {}
    files.forEach((file, i) => {
      const src = images[i]
      if (src) relief[file] = src
    })
    const card = postcardCard({ review, logoSrc, relief })
    if (!card) return notFound()

    const image = new ImageResponse(card, {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      fonts: [
        { name: POSTCARD_SERIF, data: fonts.serif, weight: 400, style: 'normal' },
        { name: POSTCARD_SERIF, data: fonts.serifItalic, weight: 400, style: 'italic' },
        { name: POSTCARD_SANS, data: fonts.sansMedium, weight: 500, style: 'normal' },
      ],
    })
    // Render before answering, so a failure is a 500 rather than a cut-off image.
    const png = await image.arrayBuffer()
    return new Response(png, {
      headers: {
        'Content-Type': 'image/png',
        'Content-Disposition': `inline; filename="${postcardFileName(review.rider.slug, review.year)}"`,
        ...PRIVATE_HEADERS,
      },
    })
  } catch (error) {
    logError(error, { operation: 'yearInReviewPostcard', context: { slug, year } })
    return new Response('Could not draw the postcard', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ...PRIVATE_HEADERS },
    })
  }
}

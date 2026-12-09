/**
 * A rider's year in review: one Letter page with their season's map,
 * figures, timeline and ride record. See docs/year-in-review.md.
 *
 * Private to whoever holds the signed link (`?k=`). The key is checked before
 * the database is touched, and every failure (bad year, missing or wrong key,
 * unknown rider) is the same 404 so the response says nothing about which.
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { PrintButton } from '@/components/year-in-review/print-button'
import { YearInReviewSheet } from '@/components/year-in-review/year-in-review-sheet'
import { verifyYearInReview } from '@/lib/year-in-review/link'
import { loadSeasonReview } from '@/lib/year-in-review/load'

// Per request: the page is gated by its link key and must never be cached.
export const dynamic = 'force-dynamic'

/** Earliest season a page can be asked for; the club's results start after this. */
export const FIRST_SEASON = 1980

interface PageProps {
  params: Promise<{ year: string; slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

const PRIVATE = { index: false, follow: false } as const

/** The season as a number when it is four digits in range, else null. */
export function parseSeason(value: string, now: Date = new Date()): number | null {
  if (!/^\d{4}$/.test(value)) return null
  const year = Number(value)
  return year >= FIRST_SEASON && year <= now.getUTCFullYear() ? year : null
}

/**
 * The review if the request is allowed to see it, else null. Verifies the key
 * before loading anything. Cached per request so metadata and page share one load.
 */
const getReview = cache(async (yearParam: string, slug: string, key: unknown) => {
  const year = parseSeason(yearParam)
  if (year === null) return null
  if (typeof key !== 'string' || !verifyYearInReview(slug, year, key)) return null
  return loadSeasonReview(slug, year)
})

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { year, slug } = await params
  const { k } = await searchParams
  const review = await getReview(year, slug, k)
  return {
    title: review ? `${review.rider.name}: ${review.year} season in review` : 'Page not found',
    robots: PRIVATE,
    // The URL carries the key; keep it out of Referer headers.
    referrer: 'no-referrer',
  }
}

export default async function YearInReviewPage({ params, searchParams }: PageProps) {
  const { year, slug } = await params
  const { k } = await searchParams
  const review = await getReview(year, slug, k)
  if (!review) notFound()

  return (
    <main className="min-h-screen bg-neutral-100 px-0 pb-10 sheet:px-6 print:min-h-0 print:bg-white print:p-0!">
      <div className="mx-auto flex w-full items-center justify-end px-5 py-4 sheet:w-[816px] sheet:px-0 print:hidden">
        <PrintButton />
      </div>
      <YearInReviewSheet review={review} />
    </main>
  )
}

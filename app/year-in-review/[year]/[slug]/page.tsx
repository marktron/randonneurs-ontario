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
import { ClubSeasonPanel } from '@/components/year-in-review/club-season-panel'
import { PostcardButton } from '@/components/year-in-review/postcard-button'
import { PrintButton } from '@/components/year-in-review/print-button'
import { YearInReviewSheet } from '@/components/year-in-review/year-in-review-sheet'
import { reviewForKey } from '@/lib/year-in-review/access'
import { getClubNote } from '@/lib/year-in-review/club-note'
import { getClubSeasonTotals } from '@/lib/year-in-review/club-totals'
import { postcardFileName } from '@/lib/year-in-review/postcard'

// Per request: the page is gated by its link key and must never be cached.
export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ year: string; slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

const PRIVATE = { index: false, follow: false } as const

/**
 * The review if the request is allowed to see it, else null (see
 * lib/year-in-review/access.ts, which the postcard shares). Cached per request
 * so metadata and page share one load.
 */
const getReview = cache(reviewForKey)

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
  const club = await getClubSeasonTotals(review.year)
  // A season with no finished ride has no postcard.
  const postcard =
    review.rides.length > 0 && typeof k === 'string'
      ? {
          href: `/year-in-review/${review.year}/${review.rider.slug}/postcard?k=${encodeURIComponent(k)}`,
          fileName: postcardFileName(review.rider.slug, review.year),
        }
      : null

  return (
    <main className="min-h-screen bg-neutral-100 px-0 pb-10 sheet:px-6 print:min-h-0 print:bg-white print:p-0!">
      <div className="mx-auto flex w-full items-center justify-end gap-3 px-5 py-4 sheet:w-[816px] sheet:px-0 print:hidden">
        {postcard && <PostcardButton {...postcard} />}
        <PrintButton />
      </div>
      <ClubSeasonPanel year={review.year} note={getClubNote(review.year)} totals={club} />
      <YearInReviewSheet review={review} />
    </main>
  )
}

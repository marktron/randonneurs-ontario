/**
 * A rider's year in review: one Letter page with their season's map,
 * figures, timeline and ride record. See docs/year-in-review.md.
 *
 * Private to whoever holds the signed link (`?k=`). The key is checked before
 * the database is touched, and every failure (bad year, missing or wrong key,
 * unknown rider) is the same 404 so the response says nothing about which.
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { cache } from 'react'
import { ClubSeasonPanel } from '@/components/year-in-review/club-season-panel'
import { PostcardButton } from '@/components/year-in-review/postcard-button'
import { PrintButton } from '@/components/year-in-review/print-button'
import {
  SCREEN_SECTION_HEADING,
  SCREEN_TITLE,
  SCREEN_WIDTH,
  TYPE,
} from '@/components/year-in-review/typography'
import { YearInReviewSheet } from '@/components/year-in-review/year-in-review-sheet'
import { RELIEF_CREDIT } from '@/lib/year-in-review/relief'
import { reviewForKey } from '@/lib/year-in-review/access'
import { getClubNote } from '@/lib/year-in-review/club-note'
import { getClubSeasonTotals } from '@/lib/year-in-review/club-totals'
import { cn } from '@/lib/utils'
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
      <header className={cn(SCREEN_WIDTH, 'pt-8 pb-8 sheet:pt-12 sheet:pb-10 print:hidden')}>
        {/* The page has no site navigation, so the club name is the way home. */}
        <p className={TYPE.heading}>
          <Link
            href="/"
            aria-label="Randonneurs Ontario home"
            className="-my-3 inline-flex items-center gap-[4pt] py-3 underline decoration-neutral-400 underline-offset-4 hover:decoration-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:outline-solid"
          >
            <ArrowLeft aria-hidden="true" className="size-[10pt]" />
            Randonneurs Ontario
          </Link>
        </p>
        <h1 className={cn(SCREEN_TITLE, 'mt-[4pt]')}>{review.year} Season in Review</h1>
      </header>
      <ClubSeasonPanel note={getClubNote(review.year)} totals={club} />
      <section aria-labelledby="rider-season-heading" className="mt-10 sheet:mt-12 print:mt-0!">
        <div
          className={cn(
            SCREEN_WIDTH,
            'flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-3 print:hidden'
          )}
        >
          <h2 id="rider-season-heading" className={SCREEN_SECTION_HEADING}>
            Your season
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {postcard && <PostcardButton {...postcard} />}
            <PrintButton />
          </div>
        </div>
        <YearInReviewSheet review={review} />
        {/* The terrain data's sources ask for a credit where the map is shown. */}
        <div className={cn(SCREEN_WIDTH, 'mt-4 print:hidden')}>
          <p className={TYPE.meta}>Lakes and rivers: Natural Earth. {RELIEF_CREDIT}</p>
        </div>
      </section>
    </main>
  )
}

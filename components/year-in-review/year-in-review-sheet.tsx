/**
 * The year in review sheet: header, map and overview, timeline and ride
 * record for one rider and season, laid out as one Letter portrait page.
 * Markup, sizes and colours follow
 * docs/plans/year-in-review-reference/boards/page-fred-chagnon.html.
 *
 * Two layouts, switched by the `sheet:` variant (app/globals.css), which
 * applies at 880px and wider and always in print:
 * - Sheet: 816 x 1056 with 48px padding. The three gaps between sections grow
 *   with spare room up to their caps, as on the boards.
 * - Narrow screens: the same parts reflowed in one column (map above the
 *   overview, one list column) with fixed gaps, and the map and timeline
 *   scaled to the width.
 *
 * The sheet has a minimum height, not a fixed one, so a season too long for
 * one page grows instead of losing rows.
 */
import { buildSeasonMap, PAGE_MAP_OPTIONS } from '@/lib/year-in-review/map'
import { MAP_WIDTH, sheetLayout } from '@/lib/year-in-review/layout'
import { longestRide, seasonTotals } from '@/lib/year-in-review/summary'
import { buildTimeline } from '@/lib/year-in-review/timeline'
import type { ReviewRide, SeasonReview } from '@/lib/year-in-review/types'
import { RideRecord } from './ride-record'
import { ReviewHeader } from './review-header'
import { SeasonMapLegend, SeasonMapSvg } from './season-map'
import { SeasonOverview } from './season-overview'
import { SeasonTimelineSvg } from './season-timeline'

const DEVIL_WEEK_AWARD = 'Completed Devil Week'

/** A flexible gap: grows with spare room on the sheet up to `max` px; fixed on narrow screens. */
function Gap({ max }: { max: 20 | 28 }) {
  return (
    <div
      aria-hidden="true"
      className={
        max === 28
          ? 'h-4 sheet:h-auto sheet:max-h-7 sheet:flex-1'
          : 'h-2 sheet:h-auto sheet:max-h-5 sheet:flex-1'
      }
    />
  )
}

export function YearInReviewSheet({ review }: { review: SeasonReview }) {
  const { rider, year, awards, rides } = review
  const longest = longestRide(rides)

  return (
    <article
      aria-label={`${rider.name}: ${year} season in review`}
      className="year-in-review-sheet mx-auto flex w-full flex-col bg-white px-5 py-8 font-sans text-sm leading-5 text-foreground [-webkit-print-color-adjust:exact] [print-color-adjust:exact] sheet:min-h-[1056px] sheet:w-[816px] sheet:p-12 sheet:shadow-[0_1px_3px_rgb(0_0_0/0.12),0_8px_24px_rgb(0_0_0/0.06)] print:min-h-[1048px]! print:shadow-none!"
    >
      <ReviewHeader name={rider.name} year={year} riderNumber={rider.riderNumber} awards={awards} />
      {longest ? (
        <SeasonBody review={review} longest={longest} />
      ) : (
        <p className="mt-10 max-w-prose text-base leading-7">
          No completed rides in {year}. This page fills in once a {year} ride has a finished result.
        </p>
      )}
    </article>
  )
}

function SeasonBody({ review, longest }: { review: SeasonReview; longest: ReviewRide }) {
  const { year, awards, rides } = review
  const map = buildSeasonMap(rides, PAGE_MAP_OPTIONS)
  const layout = sheetLayout({
    rideCount: rides.length,
    hasAwards: awards.length > 0,
    hasLegend: map.legend.length > 0,
  })
  const model =
    layout.mapHeight === PAGE_MAP_OPTIONS.height
      ? map
      : buildSeasonMap(rides, { ...PAGE_MAP_OPTIONS, height: layout.mapHeight })
  const timeline = buildTimeline({
    rides,
    year,
    longest,
    devilWeekCompleted: awards.includes(DEVIL_WEEK_AWARD),
  })

  return (
    <>
      <Gap max={28} />
      <section
        aria-label="Season overview"
        className="mt-4 flex flex-col gap-6 sheet:flex-row sheet:gap-5"
      >
        <div className="w-full shrink-0 sheet:w-[476px]" style={{ maxWidth: MAP_WIDTH }}>
          <figure className="m-0 overflow-hidden rounded-[2px] [&>svg]:h-auto [&>svg]:w-full">
            <SeasonMapSvg model={model} />
          </figure>
          <SeasonMapLegend classes={model.legend} className="flex-wrap sheet:flex-nowrap" />
        </div>
        <SeasonOverview totals={seasonTotals(rides)} longest={longest} height={model.height} />
      </section>
      <Gap max={28} />
      {/* On narrow screens the timeline keeps a readable size and scrolls sideways. */}
      <figure className="m-0 mt-2.5">
        <div
          role="region"
          aria-label="Season timeline"
          // A scrollable region must take focus so the keyboard can scroll it.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sheet:overflow-visible"
        >
          <div className="min-w-[600px] sheet:min-w-0">
            <SeasonTimelineSvg model={timeline} />
          </div>
        </div>
      </figure>
      <Gap max={20} />
      <RideRecord rides={rides} columns={layout.listColumns} />
    </>
  )
}

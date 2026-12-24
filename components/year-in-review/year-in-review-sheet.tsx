/**
 * The year in review sheet: header, map and statistics, timeline and ride
 * record for one rider and season, laid out as one Letter portrait page.
 * The screen sheet at desktop width and the printed page are the same layout.
 *
 * Two layouts, switched by the `sheet:` variant (app/globals.css), which
 * applies at 880px and wider and always in print:
 * - Sheet: 816 x 1056 with 0.55 in margins and a six-column grid with 18 pt
 *   gutters (lib/year-in-review/layout.ts). The map spans four columns, the
 *   statistics panel two, each ride record column three. Every block starts
 *   on the same left edge.
 * - Narrow screens: the same parts in one column (map above the statistics,
 *   one list), the map scaled to the width and the timeline scrolling sideways.
 *
 * The sheet reads as three parts: the summary (header, map, statistics), the
 * season's timeline, and the ride record. The last two open with `PART_BREAK`
 * (a larger gap above the heading, no rule).
 *
 * Type styles and the spacing scale are in ./typography.ts. The sheet has a
 * minimum height, not a fixed one, so a season too long for one page grows
 * instead of losing rows. In print it is zoomed to the page the browser lays
 * out (app/year-in-review/year-in-review-print.css).
 */
import { cn } from '@/lib/utils'
import { buildSeasonMap, PAGE_MAP_OPTIONS } from '@/lib/year-in-review/map'
import {
  CONTENT_WIDTH,
  fitsOnePage,
  MAP_WIDTH,
  sheetLayout,
  type SheetLayoutInput,
  TIMELINE_PLOT,
} from '@/lib/year-in-review/layout'
import { longestRide, rideDisplayName, seasonTotals } from '@/lib/year-in-review/summary'
import {
  buildTimeline,
  TIMELINE_PLOT_HEIGHT,
  TIMELINE_PLOT_WIDTH,
} from '@/lib/year-in-review/timeline'
import type { ReviewRide, SeasonReview } from '@/lib/year-in-review/types'
import { RideRecord } from './ride-record'
import { ReviewHeader } from './review-header'
import { SeasonMapLegend, SeasonMapSvg } from './season-map'
import { SeasonOverview } from './season-overview'
import { SeasonTimelineSvg } from './season-timeline'
import { PART_BREAK, SHEET_GRID, SPACE_VARS, TYPE } from './typography'

const DEVIL_WEEK_AWARD = 'Completed Devil Week'

export function YearInReviewSheet({ review }: { review: SeasonReview }) {
  const { rider, year, awards, rides } = review
  const longest = longestRide(rides)
  const onePage = fitsOnePage(layoutInput(review))

  return (
    <article
      data-one-page={onePage ? '' : undefined}
      aria-label={`${rider.name}: ${year} season in review`}
      style={SPACE_VARS}
      className="year-in-review-sheet mx-auto flex w-full flex-col bg-white px-5 py-8 font-sans text-foreground [-webkit-print-color-adjust:exact] [print-color-adjust:exact] sheet:min-h-[1056px] sheet:w-[816px] sheet:p-[0.55in] sheet:shadow-[0_1px_3px_rgb(0_0_0/0.12),0_8px_24px_rgb(0_0_0/0.06)] print:min-h-[1048px]! print:shadow-none!"
    >
      <ReviewHeader name={rider.name} year={year} riderNumber={rider.riderNumber} awards={awards} />
      {longest ? (
        <SeasonBody review={review} longest={longest} />
      ) : (
        <p className={cn(TYPE.body, 'mt-(--yir-section) max-w-prose')}>
          No completed rides in {year}. This page fills in once a {year} ride has a finished result.
        </p>
      )}
    </article>
  )
}

function layoutInput({ rider, awards, rides }: SeasonReview): SheetLayoutInput {
  return {
    riderName: rider.name,
    names: rides.map(rideDisplayName),
    hasAwards: awards.length > 0,
    // The legend lists every class but the flèche (see `buildSeasonMap`).
    hasLegend: rides.some((r) => r.cls !== 'fleche'),
  }
}

function SeasonBody({ review, longest }: { review: SeasonReview; longest: ReviewRide }) {
  const { year, awards, rides } = review
  const layout = sheetLayout(layoutInput(review))
  const model = buildSeasonMap(rides, {
    ...PAGE_MAP_OPTIONS,
    width: MAP_WIDTH,
    height: layout.mapHeight,
  })
  // The timeline is drawn `timeline.plot` wide and shown CONTENT_WIDTH wide.
  const timelineUnit = TIMELINE_PLOT_WIDTH / CONTENT_WIDTH
  const timeline = buildTimeline({
    rides,
    year,
    longest,
    devilWeekCompleted: awards.includes(DEVIL_WEEK_AWARD),
    // The model's plot is TIMELINE_PLOT_HEIGHT units tall; draw it TIMELINE_PLOT
    // px tall on the sheet, plus whatever a short season leaves spare.
    extraHeight: (TIMELINE_PLOT + layout.timelineExtra) * timelineUnit - TIMELINE_PLOT_HEIGHT,
  })

  return (
    <>
      <section
        aria-label="Season overview"
        className={cn('mt-(--yir-section) flex flex-col gap-(--yir-section)', SHEET_GRID)}
      >
        <div className="min-w-0 sheet:col-span-4" style={{ maxWidth: MAP_WIDTH }}>
          <figure className="m-0 overflow-hidden rounded-[6px] [&>svg]:h-auto [&>svg]:w-full">
            <SeasonMapSvg model={model} />
          </figure>
          <SeasonMapLegend
            classes={model.legend}
            className={cn(TYPE.meta, 'mt-(--yir-related) flex-wrap sheet:flex-nowrap')}
          />
        </div>
        <div className="min-w-0 sheet:col-span-2">
          <SeasonOverview totals={seasonTotals(rides)} longest={longest} />
        </div>
      </section>
      <section aria-labelledby="season-timeline-heading" className={PART_BREAK}>
        <h2 id="season-timeline-heading" className={TYPE.heading}>
          The season
        </h2>
        {/* On narrow screens the timeline keeps a readable size and scrolls sideways. */}
        <figure className="m-0 mt-(--yir-related)">
          <div
            role="region"
            aria-label="Season timeline"
            // A scrollable region must take focus so the keyboard can scroll it.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sheet:overflow-visible"
          >
            <div className="min-w-[656px] sheet:min-w-0">
              <SeasonTimelineSvg model={timeline} />
            </div>
          </div>
        </figure>
      </section>
      <RideRecord rides={rides} compact={layout.compact} />
    </>
  )
}

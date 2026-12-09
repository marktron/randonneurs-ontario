/**
 * The statistics panel beside the map, top-aligned with it, in three levels:
 * the total distance under its label; the ride count and elapsed time side by
 * side, each figure over its label; then, under the panel's one rule, the
 * longest ride's distance, name, date and time. On the sheet the panel is as
 * tall as the map and that last group sits at its foot, level with the map's
 * bottom edge.
 *
 * The list is a grid so every group is a direct child of the `dl`, the only
 * place a `div` may wrap `dt` and `dd`. Each group puts the term (`dt`) first
 * in the markup, as a description list requires; the two side-by-side figures
 * show their value above the term with `flex-col-reverse`.
 */
import { cn } from '@/lib/utils'
import {
  formatKm,
  formatListTime,
  formatOverviewTime,
  formatRideDate,
  rideDisplayName,
  type SeasonTotals,
} from '@/lib/year-in-review/summary'
import type { ReviewRide } from '@/lib/year-in-review/types'
import { HERO_LARGE, TYPE } from './typography'

/** Total distance steps down one size at this many km. */
export const LARGE_TOTAL_KM = 10_000

/** A figure over its label. */
const FIGURE = 'flex flex-col-reverse'
const FIGURE_LABEL = cn(TYPE.meta, 'mt-(--yir-tight)')

interface SeasonOverviewProps {
  totals: SeasonTotals
  longest: ReviewRide
}

export function SeasonOverview({ totals, longest }: SeasonOverviewProps) {
  const big = totals.totalKm >= LARGE_TOTAL_KM
  const longestLabel = longest.eventType === 'brevet' ? 'Longest brevet' : 'Longest ride'
  const when = [formatRideDate(longest.date), formatListTime(longest.minutes)]
    .filter(Boolean)
    .join(' · ')
  return (
    <dl className="m-0 grid min-w-0 grid-cols-[auto_1fr] content-start gap-x-(--yir-inside) sheet:flex-1 sheet:grid-rows-[auto_auto_1fr]">
      <div className="col-span-2">
        <dt className={TYPE.heading}>Total distance</dt>
        <dd
          data-size={big ? 'large-total' : 'total'}
          className={cn(TYPE.hero, big && HERO_LARGE, 'mt-(--yir-tight)')}
        >
          {formatKm(totals.totalKm)}
          <span className={cn(TYPE.stat, 'ml-(--yir-tight)')}>km</span>
        </dd>
      </div>
      <div className={cn(FIGURE, 'mt-(--yir-inside)')}>
        <dt className={FIGURE_LABEL}>Completed rides</dt>
        <dd className={TYPE.stat}>{totals.rideCount}</dd>
      </div>
      <div className={cn(FIGURE, 'mt-(--yir-inside)')}>
        <dt className={FIGURE_LABEL}>Elapsed time</dt>
        <dd className={TYPE.stat}>{formatOverviewTime(totals.totalMinutes)}</dd>
      </div>
      <div className="col-span-2 mt-(--yir-inside) border-t border-border pt-(--yir-inside) sheet:self-end">
        <dt className={TYPE.heading}>{longestLabel}</dt>
        <dd className={cn(TYPE.stat, 'mt-(--yir-tight)')}>{formatKm(longest.distanceKm)} km</dd>
        <dd className="m-0 mt-(--yir-tight)">
          <span className={cn(TYPE.body, 'block')}>{rideDisplayName(longest)}</span>
          <span className={cn(TYPE.meta, 'block')}>{when}</span>
        </dd>
      </div>
    </dl>
  )
}

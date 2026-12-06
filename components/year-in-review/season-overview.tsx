/**
 * The overview column beside the map: total distance large in the serif,
 * completed rides and elapsed time, then the longest ride with its outline.
 * On the sheet it is exactly as tall as the map and spreads its three groups
 * over that height.
 *
 * Each group puts the term (`dt`) first in the markup, as a description list
 * requires, and shows the value above it with `flex-col-reverse`.
 *
 * The list is a grid so every group is a direct child of the `dl`, the only
 * place a `div` may wrap `dt` and `dd`. The two figures in the ruled row are
 * two grid cells, not a nested wrapper.
 */
import { cn } from '@/lib/utils'
import {
  formatKm,
  formatListTime,
  formatOverviewTime,
  formatRideDate,
  type SeasonTotals,
} from '@/lib/year-in-review/summary'
import type { ReviewRide } from '@/lib/year-in-review/types'
import { EYEBROW } from './review-header'
import { RouteGlyph } from './route-glyph'

/** Total distance steps down one size at this many km. */
export const LARGE_TOTAL_KM = 10_000

const VALUE =
  'm-0 font-serif text-2xl leading-[26px] font-normal tracking-[-0.02em] tabular-nums whitespace-nowrap'
const LABEL = 'mt-0.5 text-xs leading-4 text-muted-foreground whitespace-nowrap'
/** One of the two figures in the ruled row. */
const RULED = 'flex flex-col-reverse border-y border-border py-[13px]'

interface SeasonOverviewProps {
  totals: SeasonTotals
  longest: ReviewRide
  /** Height on the sheet, matching the map. */
  height: number
}

export function SeasonOverview({ totals, longest, height }: SeasonOverviewProps) {
  const big = totals.totalKm >= LARGE_TOTAL_KM
  const longestLabel = longest.eventType === 'brevet' ? 'Longest brevet' : 'Longest ride'
  const when = [formatRideDate(longest.date), formatListTime(longest.minutes)]
    .filter(Boolean)
    .join(' · ')
  return (
    <dl
      className="m-0 grid min-w-0 grow grid-cols-[1fr_auto] gap-y-6 sheet:h-(--overview-height) sheet:content-between sheet:gap-y-0 sheet:self-start"
      style={{ '--overview-height': `${height}px` } as React.CSSProperties}
    >
      <div className="col-span-2 flex flex-col-reverse">
        <dt className={cn(EYEBROW, 'mt-2')}>Total distance</dt>
        <dd
          data-size={big ? 'large-total' : 'total'}
          className={cn(
            '-mt-1.5 ml-0 font-serif leading-none tracking-[-0.03em] tabular-nums whitespace-nowrap',
            big ? 'text-[58px]' : 'text-[70px]'
          )}
        >
          {formatKm(totals.totalKm)}
          <span className="ml-[5px] text-[26px] tracking-normal">km</span>
        </dd>
      </div>
      <div className={cn(RULED, 'pr-4')}>
        <dt className={LABEL}>Completed rides</dt>
        <dd className={VALUE}>{totals.rideCount}</dd>
      </div>
      <div className={RULED}>
        <dt className={LABEL}>Elapsed time</dt>
        <dd className={VALUE}>{formatOverviewTime(totals.totalMinutes)}</dd>
      </div>
      <div className="col-span-2">
        <dt className={EYEBROW}>{longestLabel}</dt>
        <dd className={cn(VALUE, 'mt-1')}>{formatKm(longest.distanceKm)} km</dd>
        <dd className="m-0 mt-2 flex items-center gap-2.5">
          <span className="shrink-0">
            <RouteGlyph ride={longest} width={44} height={36} />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] leading-[18px] font-medium">{longest.name}</span>
            <span className="block text-xs leading-4 text-muted-foreground tabular-nums">
              {when}
            </span>
          </span>
        </dd>
      </div>
    </dl>
  )
}

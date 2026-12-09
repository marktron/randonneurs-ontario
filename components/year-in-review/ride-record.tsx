/**
 * The ride record: every completed ride in date order, in two columns on the
 * sheet (half the width each, with a 30 pt gutter) and one stacked list on narrow screens.
 * Each row has four alignment points, the same in both columns: date, route
 * outline (or the flèche arrow, or a dashed placeholder when the route line is
 * missing), name over ride type and start town (a flèche shows its team), and
 * distance over time, right-aligned. Name and distance are primary (`body`);
 * date, type and town, and time are secondary (`meta`). No rules between
 * rows: alignment and the 6 pt `row` gap set them apart (8 pt does not leave
 * room for an 18 ride season on one page). Names wrap to a second line rather
 * than being cut.
 */
import { cn } from '@/lib/utils'
import { listColumns } from '@/lib/year-in-review/layout'
import {
  formatKm,
  formatListTime,
  formatRideDate,
  rideDisplayName,
  rideSubtitle,
} from '@/lib/year-in-review/summary'
import type { ReviewRide } from '@/lib/year-in-review/types'
import { RouteGlyph } from './route-glyph'
import { PART_BREAK, TYPE } from './typography'

/** The outline's box in a row. Every outline is centred in a box this size. */
export const ROW_GLYPH = { width: 40, height: 28 } as const

/**
 * Row columns: date, outline, name and type (takes the rest), distance and
 * time. Date, name and distance share a first baseline; the outline is
 * centred on the row.
 */
const ROW =
  'grid grid-cols-[28pt_40px_minmax(0,1fr)_auto] items-baseline gap-x-(--yir-related) break-inside-avoid'

function RideRow({ ride }: { ride: ReviewRide }) {
  return (
    <li className={ROW}>
      <time dateTime={ride.date} className={cn(TYPE.meta, 'whitespace-nowrap')}>
        {formatRideDate(ride.date)}
      </time>
      <span className="flex justify-center self-center">
        <RouteGlyph ride={ride} width={ROW_GLYPH.width} height={ROW_GLYPH.height} />
      </span>
      <span className="min-w-0">
        <span className={cn(TYPE.body, 'block')}>{rideDisplayName(ride)}</span>
        <span className={cn(TYPE.meta, 'block')}>{rideSubtitle(ride)}</span>
      </span>
      <span className="text-right whitespace-nowrap">
        <span className={cn(TYPE.body, 'block')}>{formatKm(ride.distanceKm)} km</span>
        <span className={cn(TYPE.meta, 'block')}>{formatListTime(ride.minutes)}</span>
      </span>
    </li>
  )
}

export function RideRecord({ rides }: { rides: readonly ReviewRide[] }) {
  const cols = listColumns(rides)
  return (
    <section aria-labelledby="ride-record-heading" className={PART_BREAK}>
      <h2 id="ride-record-heading" className={TYPE.heading}>
        Ride record
      </h2>
      <div className="mt-(--yir-related) flex flex-col gap-(--yir-row) sheet:grid sheet:grid-cols-2 sheet:gap-x-[30pt]">
        {cols.map((col, i) => (
          // The columns continue one list in date order; the second carries on the numbering.
          <ol
            key={i}
            start={i === 0 ? undefined : cols[0].length + 1}
            className="m-0 flex min-w-0 list-none flex-col gap-(--yir-row) p-0"
          >
            {col.map((ride) => (
              <RideRow key={ride.resultId} ride={ride} />
            ))}
          </ol>
        ))}
      </div>
    </section>
  )
}

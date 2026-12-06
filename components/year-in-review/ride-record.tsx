/**
 * The ride record: every completed ride in date order, in one or two
 * columns. Each row: date, route outline (or the flèche arrow, or a dashed
 * placeholder when the route line is missing), name, ride type and start town
 * (a flèche shows its team), distance and time. On narrow screens it is always
 * one column. On the sheet, long names are cut short with an ellipsis so a
 * row never wraps and the page stays one sheet.
 */
import { cn } from '@/lib/utils'
import { listColumns } from '@/lib/year-in-review/layout'
import { formatKm, formatListTime, formatRideDate } from '@/lib/year-in-review/summary'
import type { ReviewEventType, ReviewRide } from '@/lib/year-in-review/types'
import { EYEBROW } from './review-header'
import { RouteGlyph } from './route-glyph'

const RULE = 'border-[#eceef1]'

const TYPE_LABEL: Record<ReviewEventType, string> = {
  brevet: 'Brevet',
  populaire: 'Populaire',
  permanent: 'Permanent',
  fleche: 'Flèche',
}

/** Second line under the ride name: "Brevet · London", or the flèche team. */
export function rideSubtitle(ride: Pick<ReviewRide, 'eventType' | 'startTown' | 'teamName'>) {
  if (ride.eventType === 'fleche') return ride.teamName ?? TYPE_LABEL.fleche
  return ride.startTown
    ? `${TYPE_LABEL[ride.eventType]} · ${ride.startTown}`
    : TYPE_LABEL[ride.eventType]
}

function RideRow({ ride }: { ride: ReviewRide }) {
  return (
    <li className={cn('flex min-w-0 items-center gap-2.5 border-b py-[3px]', RULE)}>
      <time
        dateTime={ride.date}
        className="w-[46px] shrink-0 text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground tabular-nums"
      >
        {formatRideDate(ride.date)}
      </time>
      <span className="shrink-0">
        <RouteGlyph ride={ride} width={44} height={34} />
      </span>
      <span className="min-w-0 grow">
        <span
          className="block text-[13px] leading-[18px] font-medium sheet:truncate"
          title={ride.name}
        >
          {ride.name}
        </span>
        <span className="block text-xs leading-4 text-muted-foreground sheet:truncate">
          {rideSubtitle(ride)}
        </span>
      </span>
      <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
        <span className="block text-[13px] leading-[18px] font-medium">
          {formatKm(ride.distanceKm)} km
        </span>
        <span className="block text-xs leading-4 text-muted-foreground">
          {formatListTime(ride.minutes)}
        </span>
      </span>
    </li>
  )
}

interface RideRecordProps {
  rides: readonly ReviewRide[]
  columns: 1 | 2
}

export function RideRecord({ rides, columns }: RideRecordProps) {
  const cols = listColumns(rides, columns)
  return (
    <section aria-labelledby="ride-record-heading">
      <h2 id="ride-record-heading" className={cn(EYEBROW, 'mt-3')}>
        Ride record
      </h2>
      <div className="mt-1.5 flex flex-col sheet:flex-row sheet:gap-10">
        {cols.map((col, i) => (
          // The columns continue one list in date order; the second carries on the numbering.
          <ol
            key={i}
            start={i === 0 ? undefined : cols[0].length + 1}
            className={cn(
              'm-0 min-w-0 flex-1 list-none p-0',
              // Stacked on narrow screens, the second column joins the first without a second top rule.
              i === 0 ? cn('border-t', RULE) : cn('sheet:border-t', RULE)
            )}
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

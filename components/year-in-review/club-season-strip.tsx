/**
 * The club's season in five figures, above the rider's sheet. On screen only:
 * it is not part of the printed page or the postcard.
 */
import { cn } from '@/lib/utils'
import type { ClubSeasonTotals } from '@/lib/year-in-review/club-totals'
import { TYPE } from './typography'

const count = (n: number) => n.toLocaleString('en-CA')

export function ClubSeasonStrip({ year, totals }: { year: number; totals: ClubSeasonTotals }) {
  const figures = [
    { label: 'Distance', value: count(totals.distanceKm), unit: 'km' },
    { label: 'Riders', value: count(totals.riders) },
    { label: 'Rides', value: count(totals.rides) },
    { label: 'Events', value: count(totals.events) },
    { label: 'Super Randonneurs', value: count(totals.superRandonneurs) },
  ]

  return (
    <section
      aria-labelledby="club-season-heading"
      className="mx-auto w-full px-5 pb-5 sheet:w-[816px] sheet:px-0 print:hidden"
    >
      <h2 id="club-season-heading" className={TYPE.heading}>
        The club in {year}
      </h2>
      <dl className="m-0 mt-[8pt] grid grid-cols-2 gap-x-[18pt] gap-y-[12pt] sm:grid-cols-3 sheet:grid-cols-[auto_auto_auto_auto_auto] sheet:justify-between">
        {figures.map((f) => (
          <div key={f.label} className="flex flex-col-reverse">
            <dt className={cn(TYPE.meta, 'mt-[4pt]')}>{f.label}</dt>
            <dd className={TYPE.stat}>
              {f.value}
              {f.unit ? ` ${f.unit}` : ''}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

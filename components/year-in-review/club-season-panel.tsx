/**
 * The club's season above the rider's sheet: a short written note and five
 * figures, in a panel the sheet's width. On screen only: it is not part of
 * the printed page or the postcard. Either half can be missing.
 */
import ReactMarkdown from 'react-markdown'
import { cn } from '@/lib/utils'
import type { ClubSeasonTotals } from '@/lib/year-in-review/club-totals'
import { TYPE } from './typography'

const count = (n: number) => n.toLocaleString('en-CA')

/** The note is running text only: no headings, lists, images or tables. */
const NOTE_ELEMENTS = ['p', 'strong', 'em', 'a']

interface ClubSeasonPanelProps {
  year: number
  /** Markdown from `content/year-in-review/<year>.md`, or null. */
  note: string | null
  totals: ClubSeasonTotals | null
}

export function ClubSeasonPanel({ year, note, totals }: ClubSeasonPanelProps) {
  if (!note && !totals) return null
  const figures = totals
    ? [
        { label: 'Riders', value: count(totals.riders) },
        { label: 'Rides', value: count(totals.rides) },
        { label: 'Events', value: count(totals.events) },
        { label: 'Super Randonneurs', value: count(totals.superRandonneurs) },
      ]
    : []

  return (
    <section
      aria-labelledby="club-season-heading"
      className="mx-auto mb-4 w-full bg-white px-5 py-6 font-sans sheet:mb-6 sheet:w-[816px] sheet:px-[0.55in] sheet:py-[0.4in] sheet:shadow-[0_1px_3px_rgb(0_0_0/0.12),0_8px_24px_rgb(0_0_0/0.06)] print:hidden"
    >
      <h2 id="club-season-heading" className={TYPE.heading}>
        The club in {year}
      </h2>
      <div
        className={cn(
          'mt-[12pt] flex flex-col gap-[16pt]',
          note && totals && 'sheet:grid sheet:grid-cols-2 sheet:gap-x-[36pt]'
        )}
      >
        {note && (
          <div className="max-w-prose font-sans text-[11pt] leading-[17pt] text-neutral-800 [&_a]:underline [&_a]:underline-offset-4 [&_p]:m-0 [&_p+p]:mt-[8pt]">
            <ReactMarkdown allowedElements={NOTE_ELEMENTS} unwrapDisallowed>
              {note}
            </ReactMarkdown>
          </div>
        )}
        {totals && (
          <dl className="m-0">
            <div className="flex flex-col-reverse">
              <dt className={cn(TYPE.meta, 'mt-[4pt]')}>Ridden by the club</dt>
              <dd className={TYPE.hero}>
                {count(totals.distanceKm)}
                <span className={cn(TYPE.stat, 'ml-[4pt]')}>km</span>
              </dd>
            </div>
            <div className="mt-[14pt] grid grid-cols-2 gap-x-[18pt] gap-y-[12pt] border-t border-neutral-200 pt-[12pt] sm:grid-cols-4 sheet:grid-cols-[auto_auto_auto_auto] sheet:justify-between">
              {figures.map((f) => (
                <div key={f.label} className="flex flex-col-reverse">
                  <dt className={cn(TYPE.meta, 'mt-[4pt]')}>{f.label}</dt>
                  <dd className={TYPE.stat}>{f.value}</dd>
                </div>
              ))}
            </div>
          </dl>
        )}
      </div>
    </section>
  )
}

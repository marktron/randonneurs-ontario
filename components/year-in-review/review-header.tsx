/**
 * Year in review header. On the left edge: the eyebrow with season and rider
 * number, the rider's name, and the season's awards as one line of plain text
 * separated by middle dots (no awards line when the rider has none). The club
 * logo sits in the top-right corner. The awards line is the body style, each
 * award in its badge's text colour (components/award-badge.tsx), with muted
 * separators.
 */
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { awardTextClass } from '@/components/award-badge'
import { TYPE } from './typography'

interface ReviewHeaderProps {
  name: string
  year: number
  riderNumber: number | null
  /** Award lines as `awardLines` gives them, e.g. "Super Randonneur × 2". */
  awards: string[]
}

/** The ` × N` that `awardLines` adds to an award earned more than once. */
const COUNT_SUFFIX = / × \d+$/

export function ReviewHeader({ name, year, riderNumber, awards }: ReviewHeaderProps) {
  return (
    <header className="flex items-start justify-between gap-(--yir-inside)">
      <div className="min-w-0">
        <p className={TYPE.heading}>
          {year} Season in review
          {riderNumber !== null && <> • Rider No {riderNumber}</>}
        </p>
        <h1 className={cn(TYPE.display, 'mt-(--yir-tight)')}>{name}</h1>
        {awards.length > 0 && (
          <ul aria-label="Awards" className={cn(TYPE.body, 'mt-(--yir-related) list-none p-0')}>
            {awards.map((award, i) => (
              <li key={award} className="inline">
                {i > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="mx-(--yir-tight) font-normal text-muted-foreground"
                    >
                      ·
                    </span>
                    {/* A narrow line breaks after a dot, never inside an award. */}
                    <wbr />
                  </>
                )}
                <span
                  className={cn(
                    'whitespace-nowrap',
                    awardTextClass(award.replace(COUNT_SUFFIX, ''))
                  )}
                >
                  {award}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* Listed after the name so the page reads name first; drawn in the top-right corner. */}
      <Image
        src="/logo.svg"
        alt="Randonneurs Ontario"
        width={97}
        height={66}
        className="h-10 w-auto shrink-0 sheet:h-[40pt]"
        priority
      />
    </header>
  )
}

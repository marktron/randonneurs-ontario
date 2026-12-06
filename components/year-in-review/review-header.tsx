/**
 * Year in review header: club logo, eyebrow with season and rider number, the
 * rider's name, and the season's awards as one line of plain text separated by
 * middle dots. No awards line when the rider has none.
 */
import Image from 'next/image'

interface ReviewHeaderProps {
  name: string
  year: number
  riderNumber: number | null
  /** Award lines as `awardLines` gives them, e.g. "Super Randonneur × 2". */
  awards: string[]
}

/** The site's `.eyebrow` (app/globals.css) at the boards' 16px line height. */
export const EYEBROW = 'eyebrow m-0 font-sans leading-4'

export function ReviewHeader({ name, year, riderNumber, awards }: ReviewHeaderProps) {
  return (
    <header className="flex items-start gap-4 sheet:gap-5">
      <Image
        src="/logo.svg"
        alt="Randonneurs Ontario"
        width={97}
        height={66}
        className="h-12 w-auto shrink-0 sheet:h-[66px]"
        priority
      />
      <div className="min-w-0 grow">
        <p className={EYEBROW}>
          {year} Season in review
          {riderNumber !== null && <> • Rider No {riderNumber}</>}
        </p>
        <h1 className="mt-1.5 font-serif text-[34px] leading-none font-normal tracking-[-0.025em] sheet:text-[44px]">
          {name}
        </h1>
        {awards.length > 0 && (
          <ul aria-label="Awards" className="mt-3 text-[13px] leading-[18px] font-medium">
            {awards.map((award, i) => (
              <li key={award} className="inline">
                {i > 0 && (
                  <span aria-hidden="true" className="mx-2 text-muted-foreground">
                    ·
                  </span>
                )}
                {award}
              </li>
            ))}
          </ul>
        )}
      </div>
    </header>
  )
}

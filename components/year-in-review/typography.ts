/**
 * The year in review sheet's type styles and spacing scale. Every piece of
 * text on the sheet uses one of the six styles in `TYPE`, and every gap uses
 * one of the five tokens in `SPACE_PT`. Sizes are in points so the printed
 * page reads true (1pt = 4/3 CSS px). See docs/year-in-review.md ("Page
 * typography and grid").
 *
 * Lake names inside the map are map lettering, set in the map's own code, and
 * are not part of this system.
 */
import type { CSSProperties } from 'react'

/** CSS px per typographic point, at 96 px per inch. */
export const PX_PER_PT = 96 / 72

/**
 * The sheet's six-column grid with 18 pt gutters (see lib/year-in-review/layout.ts
 * for the widths). Narrow screens stack instead.
 */
export const SHEET_GRID = 'sheet:grid sheet:grid-cols-6 sheet:gap-x-[18pt]'

/** The six type styles. Each is a complete set of classes: use it alone. */
export const TYPE = {
  /** The rider's name. */
  display:
    'm-0 font-serif text-[26pt] leading-[1.05] font-normal tracking-[-0.025em] sheet:text-[32pt]',
  /** The season's total distance. */
  hero: 'm-0 font-serif text-[52pt] leading-none font-normal tracking-[-0.03em] tabular-nums whitespace-nowrap',
  /** Ride count, elapsed time, the longest ride's distance, and the unit after the hero figure. */
  stat: 'm-0 font-serif text-[18pt] leading-[22pt] font-normal tracking-[-0.01em] tabular-nums whitespace-nowrap',
  /** Section headings, the eyebrow and the two panel labels. */
  heading:
    'm-0 font-sans text-[8pt] leading-[10pt] font-semibold tracking-[0.1em] uppercase text-foreground',
  /** Ride names, the awards line, the longest ride's name. */
  body: 'm-0 font-sans text-[9.5pt] leading-[11.5pt] font-medium text-foreground',
  /** Metadata, dates, distances and times, chart labels, the legend. */
  meta: 'm-0 font-sans text-[8.5pt] leading-[10.5pt] font-normal text-muted-foreground tabular-nums',
} as const

/** The hero size for totals of 10,000 km and up, so the figure stays inside its two columns. */
export const HERO_LARGE = 'text-[44pt]'

/** Secondary body size, for text drawn inside SVG (the timeline). */
export const META_SIZE_PT = 8.5

/**
 * The spacing scale, in points:
 * - tight: closely related text (a figure and its label)
 * - related: related parts (the map and its legend, a heading and its content)
 * - inside: between groups inside one part (the statistics panel)
 * - section: between major sections
 * - header: from the header to the main content
 */
export const SPACE_PT = { tight: 4, related: 8, inside: 12, section: 20, header: 24 } as const

/**
 * The scale as CSS custom properties, set once on the sheet. Components use
 * them through Tailwind, e.g. `mt-(--yir-section)`.
 */
export const SPACE_VARS = Object.fromEntries(
  Object.entries(SPACE_PT).map(([name, pt]) => [`--yir-${name}`, `${pt}pt`])
) as CSSProperties

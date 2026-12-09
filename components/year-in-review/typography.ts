/**
 * The year in review sheet's type styles and spacing scale. Every piece of
 * text on the sheet uses one of the six styles in `TYPE`, and every gap uses
 * one of the six tokens in `SPACE_PT`. Sizes are in points so the printed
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

/**
 * Primary ink, for everything a reader looks for first: the name, the
 * figures, headings, ride names and distances. Darker than the page's
 * `text-foreground` so secondary text (`meta`) stands clearly behind it.
 */
const INK = 'text-neutral-800'

/** The six type styles. Each is a complete set of classes: use it alone. */
export const TYPE = {
  /** The rider's name. */
  display: `m-0 font-serif text-[26pt] leading-[1.05] font-normal tracking-[-0.025em] ${INK} sheet:text-[40pt] sheet:leading-none`,
  /** The season's total distance. */
  hero: `m-0 font-serif text-[52pt] leading-none font-normal tracking-[-0.03em] tabular-nums whitespace-nowrap ${INK}`,
  /** Ride count, elapsed time, the longest ride's distance, and the unit after the hero figure. */
  stat: `m-0 font-serif text-[18pt] leading-[22pt] font-normal tracking-[-0.01em] tabular-nums whitespace-nowrap ${INK}`,
  /** Section headings, the eyebrow and the two panel labels. */
  heading: `m-0 font-sans text-[9pt] leading-[11pt] font-semibold tracking-[0.08em] uppercase ${INK}`,
  /** Ride names and distances, the awards line, the longest ride's name. */
  body: `m-0 font-sans text-[10pt] leading-[11.5pt] font-semibold tabular-nums ${INK}`,
  /** Secondary text: dates, ride type and town, times, figure labels, chart labels, the legend. */
  meta: 'm-0 font-sans text-[9pt] leading-[10.5pt] font-normal text-muted-foreground tabular-nums',
} as const

/**
 * The awards line's colour: the deep blue of the club logo (#105e9e), 6.7:1
 * on white. It colours `body`; it is not a seventh style.
 */
export const AWARDS_INK = 'text-[#105e9e]'

/** The hero size for totals of 10,000 km and up, so the figure stays inside its two columns. */
export const HERO_LARGE = 'text-[44pt]'

/** Secondary body size, for text drawn inside SVG (the timeline). */
export const META_SIZE_PT = 9

/**
 * The spacing scale, in points:
 * - tight: closely related text (a figure and its label, a rule and the heading under it)
 * - row: between ride record rows
 * - related: related parts (the map and its legend, a heading and its content)
 * - inside: between groups inside one part (the statistics panel)
 * - section: from the header to the map and statistics
 * - part: between the sheet's three parts (summary, "The season", "Ride record"),
 *   above the rule that opens each of the last two
 */
export const SPACE_PT = {
  tight: 4,
  row: 6,
  related: 8,
  inside: 12,
  section: 16,
  part: 24,
} as const

/**
 * The scale as CSS custom properties, set once on the sheet. Components use
 * them through Tailwind, e.g. `mt-(--yir-section)`.
 */
export const SPACE_VARS = Object.fromEntries(
  Object.entries(SPACE_PT).map(([name, pt]) => [`--yir-${name}`, `${pt}pt`])
) as CSSProperties

/**
 * The break that opens "The season" and "Ride record": the `part` gap, a
 * full-width hairline, then the heading close under it (`tight`), so the
 * heading reads as the start of what follows the rule. Between parts only; nothing inside a
 * part uses it.
 */
export const PART_BREAK = 'mt-(--yir-part) border-t border-border pt-(--yir-tight)'

/**
 * Layout for the year in review postcard, a 1080 x 1350 PNG drawn by
 * components/year-in-review/postcard-card.tsx. Pure: no React, no I/O.
 *
 * Sizes follow docs/plans/year-in-review-reference/boards/postcard-*.html.
 * The header, headline distance and map sit at the same place on every card
 * and only the bottom adapts. The one exception is a name too long for one
 * line, which wraps and moves everything under it down a little (decision 8
 * in docs/plans/2026-12-05-year-in-review-design.md).
 */
import { awardTextClass } from '@/components/award-badge'
import {
  FIRST_CODE_POINT,
  NOTO_SANS_500_ADVANCES,
  NOTO_SERIF_400_ADVANCES,
} from './postcard-metrics'
import { LONGEST_LABEL, formatKm, formatPostcardHours, longestRide, seasonTotals } from './summary'
import type { SeasonReview } from './types'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1350
export const CARD_PADDING = 72
export const CONTENT_WIDTH = CARD_WIDTH - 2 * CARD_PADDING

/** public/logo.svg is 157 x 107; drawn 112 px tall in the top-right corner. */
export const LOGO_HEIGHT = 112
export const LOGO_WIDTH = Math.round((LOGO_HEIGHT * 157) / 107)
/** Space kept between the end of the name's first line and the logo. */
const LOGO_GAP = 24
/** The name's first line runs beside the logo, so it is narrower than the card. */
export const NAME_FIRST_LINE_WIDTH = CONTENT_WIDTH - LOGO_WIDTH - LOGO_GAP

export const NAME_SIZE = 88
/** Smallest size the name shrinks to before it wraps. */
export const NAME_MIN_SIZE = 76
const NAME_STEP = 4
export const NAME_TRACKING_EM = -0.025
export const NAME_LINE_HEIGHT = 1.05

export const AWARD_SIZE = 24
/** Space either side of the middle dot between awards. */
export const AWARD_SEPARATOR_GAP = 14
export const AWARD_SEPARATOR = '·'

/** Card colours, from the boards. */
export const CARD_COLOURS = {
  background: '#ffffff',
  ink: '#404040',
  muted: '#6a7282',
} as const

type Face = 'serif' | 'sans-medium'

const ADVANCES: Record<Face, readonly number[]> = {
  serif: NOTO_SERIF_400_ADVANCES,
  'sans-medium': NOTO_SANS_500_ADVANCES,
}

/** Width of a character we have no table entry for: about an average lowercase letter. */
const FALLBACK_ADVANCE = 560

function advance(char: string, table: readonly number[]): number {
  const own = table[char.codePointAt(0)! - FIRST_CODE_POINT]
  if (own !== undefined && own >= 0) return own
  // An accented letter outside the table measures as its base letter.
  const base = char.normalize('NFD')[0]
  const fromBase =
    base && base !== char ? table[base.codePointAt(0)! - FIRST_CODE_POINT] : undefined
  return fromBase !== undefined && fromBase >= 0 ? fromBase : FALLBACK_ADVANCE
}

/**
 * Width in px of `text` set in `face` at `size` px with `trackingEm` letter
 * spacing after every character. Kerning is ignored, so this errs a little wide.
 */
export function measureText(text: string, face: Face, size: number, trackingEm = 0): number {
  const table = ADVANCES[face]
  let units = 0
  let count = 0
  for (const char of text) {
    units += advance(char, table)
    count++
  }
  return (units / 1000) * size + count * trackingEm * size
}

function nameWidth(text: string, size: number): number {
  return measureText(text, 'serif', size, NAME_TRACKING_EM)
}

export interface NameLayout {
  size: number
  /** One line, or two when the name does not fit on one at the smallest size. */
  lines: string[]
}

/**
 * The rider's name: one line at 88 px if it fits beside the logo, else the
 * largest size down to 76 px that fits, else two lines at 76 px broken at the
 * space or hyphen that gives the most even lines (the first beside the logo,
 * the second under it at the full width). A name with no usable break shrinks
 * until it fits on one line.
 */
export function fitPostcardName(name: string): NameLayout {
  const text = name.trim().replace(/\s+/g, ' ')
  for (let size = NAME_SIZE; size >= NAME_MIN_SIZE; size -= NAME_STEP) {
    if (nameWidth(text, size) <= NAME_FIRST_LINE_WIDTH) return { size, lines: [text] }
  }

  const size = NAME_MIN_SIZE
  let best: { lines: string[]; longest: number } | null = null
  for (let i = 1; i < text.length; i++) {
    let first: string
    let second: string
    if (text[i] === ' ') {
      first = text.slice(0, i)
      second = text.slice(i + 1)
    } else if (text[i - 1] === '-') {
      first = text.slice(0, i)
      second = text.slice(i)
    } else {
      continue
    }
    const w1 = nameWidth(first, size)
    const w2 = nameWidth(second, size)
    if (!first || !second || w1 > NAME_FIRST_LINE_WIDTH || w2 > CONTENT_WIDTH) continue
    const longest = Math.max(w1, w2)
    if (!best || longest < best.longest) best = { lines: [first, second], longest }
  }
  if (best) return { size, lines: best.lines }

  const shrunk = Math.floor((size * NAME_FIRST_LINE_WIDTH) / nameWidth(text, size))
  return { size: shrunk, lines: [text] }
}

export interface PostcardFigure {
  value: string
  /** Set smaller after the value; null for a bare count. */
  unit: string | null
  label: string
}

/**
 * The headline distance and the three figures under the map. Null when the
 * season has no finished ride: there is no postcard for an empty season.
 */
export function postcardFigures(
  review: Pick<SeasonReview, 'rides'>
): { totalKm: string; figures: PostcardFigure[] } | null {
  const longest = longestRide(review.rides)
  if (!longest) return null
  const totals = seasonTotals(review.rides)
  return {
    totalKm: formatKm(totals.totalKm),
    figures: [
      { value: String(totals.rideCount), unit: null, label: 'Rides' },
      {
        value: formatPostcardHours(totals.totalMinutes).replace(/h$/, ''),
        unit: 'h',
        label: 'Elapsed time',
      },
      { value: formatKm(longest.distanceKm), unit: 'km', label: LONGEST_LABEL },
    ],
  }
}

/**
 * Hex values of the Tailwind v4 text classes the award badges use
 * (components/award-badge.tsx). The image renderer takes plain colours, not
 * classes or oklch. Converted from node_modules/tailwindcss/theme.css; every
 * hue's 800 shade is listed so a new badge colour still finds its ink.
 */
const TEXT_CLASS_HEX: Record<string, string> = {
  'text-red-800': '#9f0712',
  'text-orange-800': '#9f2d00',
  'text-amber-800': '#973c00',
  'text-amber-950': '#461901',
  'text-yellow-800': '#894b00',
  'text-lime-800': '#3c6300',
  'text-green-800': '#016630',
  'text-emerald-800': '#006045',
  'text-teal-800': '#005f5a',
  'text-cyan-800': '#005f78',
  'text-sky-800': '#00598a',
  'text-blue-800': '#193cb8',
  'text-indigo-800': '#372aac',
  'text-violet-800': '#5d0ec0',
  'text-purple-800': '#6e11b0',
  'text-fuchsia-800': '#8a0194',
  'text-pink-800': '#a3004c',
  'text-rose-800': '#a50036',
  'text-slate-800': '#1d293d',
  'text-gray-800': '#1e2939',
  'text-zinc-800': '#27272a',
  'text-neutral-800': '#262626',
  'text-stone-800': '#292524',
}

/** The ` × N` that `awardLines` adds to an award earned more than once. */
const COUNT_SUFFIX = / × \d+$/

/** An award line's colour: its badge's text colour, as on the page. */
export function awardColour(line: string): string {
  return (
    TEXT_CLASS_HEX[awardTextClass(line.replace(COUNT_SUFFIX, ''))] ??
    TEXT_CLASS_HEX['text-zinc-800']
  )
}

const SEPARATOR_WIDTH =
  measureText(AWARD_SEPARATOR, 'sans-medium', AWARD_SIZE) + 2 * AWARD_SEPARATOR_GAP

/**
 * The awards as rows of whole awards, filled greedily to the card width. One
 * row when they fit, which is the usual case. A row never starts or ends with
 * a separator; the card draws one between the awards of a row.
 */
export function awardRows(awards: string[], width: number = CONTENT_WIDTH): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let used = 0
  for (const award of awards) {
    const w = measureText(award, 'sans-medium', AWARD_SIZE)
    if (row.length > 0 && used + SEPARATOR_WIDTH + w > width) {
      rows.push(row)
      row = []
      used = 0
    }
    used += (row.length > 0 ? SEPARATOR_WIDTH : 0) + w
    row.push(award)
  }
  if (row.length > 0) rows.push(row)
  return rows
}

export interface PostcardSpacing {
  /** Above the headline distance, the map and the figures. */
  headline: number
  map: number
  footer: number
  /** Above the awards. */
  awards: number
}

/**
 * Vertical gaps. The board's gaps for a one-line name. The awards take a
 * label and one or two rows at the foot of the card, and a wrapped name takes
 * a second line at the top; the card's height is fixed, so each takes its
 * height back from the gaps above the headline, map, figures and awards. The
 * values keep the last awards row at least 16 px above the club's address.
 * Without them the renderer squeezes the gap above the headline by itself.
 */
export function postcardSpacing(nameLines: number, awardRowCount: number): PostcardSpacing {
  const twoLineName = nameLines > 1
  if (awardRowCount <= 1) {
    return twoLineName && awardRowCount === 1
      ? { headline: 20, map: 20, footer: 32, awards: 28 }
      : {
          headline: twoLineName ? 24 : 36,
          map: twoLineName ? 24 : 36,
          footer: twoLineName ? 40 : 56,
          awards: 40,
        }
  }
  return twoLineName
    ? { headline: 8, map: 16, footer: 28, awards: 20 }
    : { headline: 32, map: 32, footer: 48, awards: 24 }
}

/** Scales every number in an SVG path made of absolute commands (M, L, Z), such as the map's water. */
export function scalePath(d: string, k: number): string {
  return d.replace(/-?\d+(?:\.\d+)?/g, (n) => String(Math.round(Number(n) * k * 10) / 10))
}

/** File name the postcard downloads as, e.g. `fred-chagnon-2026-season.png`. */
export function postcardFileName(slug: string, year: number): string {
  return `${slug}-${year}-season.png`
}

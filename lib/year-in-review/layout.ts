/**
 * The year in review sheet's grid, and the one layout rule that depends on
 * the rider's season. Pure.
 *
 * The sheet is US Letter portrait at 96 px per inch (816 x 1056) with 0.55 in
 * margins on every side, so the content is 710.4 x 950.4 px. It is a
 * six-column grid with 18 pt (24 px) gutters: the map spans four columns, the
 * statistics panel two, each ride record column three, and the header and
 * timeline all six. The heights below are the rendered heights of each part
 * as built in components/year-in-review/, measured in Chromium.
 *
 * The timeline's plot is a compact `TIMELINE_PLOT` px. The map grows from
 * `MAP_MIN_HEIGHT` towards `MAP_MAX_HEIGHT` with whatever height the ride
 * record leaves free. Height still free after that goes to the timeline's
 * plot, up to `TIMELINE_MAX_EXTRA`, so a short season gets a larger map and
 * a little more chart rather than an empty foot of the page. The statistics
 * panel keeps its natural height, top-aligned with the map. The ride record
 * always uses two columns, filled first column first, with a 30 pt gutter
 * between them (wider than the grid's, to part one column's times from the
 * next column's dates).
 */

import { measureText, NAME_TRACKING_EM } from './postcard'

export const SHEET_WIDTH = 816
export const SHEET_HEIGHT = 1056
/** 0.55 in on every side. */
export const SHEET_MARGIN = 0.55 * 96
export const CONTENT_WIDTH = SHEET_WIDTH - 2 * SHEET_MARGIN
export const CONTENT_HEIGHT = SHEET_HEIGHT - 2 * SHEET_MARGIN
export const GRID_COLUMNS = 6
/** 18 pt. */
export const GRID_GUTTER = 24
export const GRID_COLUMN = (CONTENT_WIDTH - (GRID_COLUMNS - 1) * GRID_GUTTER) / GRID_COLUMNS

/** Width of `columns` grid columns and the gutters between them. */
export function gridSpan(columns: number): number {
  return columns * GRID_COLUMN + (columns - 1) * GRID_GUTTER
}

/** The map spans four of the six columns. Built at whole pixels; the SVG scales the last fraction. */
export const MAP_WIDTH = Math.round(gridSpan(4))
/**
 * The smallest the map gets. Low enough that a 20 ride season with an awards
 * line keeps the full ride record row (one more row a column than a 264 px
 * map allowed) before the page falls back to the compact row.
 */
export const MAP_MIN_HEIGHT = 226
/**
 * About a quarter taller than the statistics panel beside it. Past this the
 * panel looks stranded next to the map.
 */
export const MAP_MAX_HEIGHT = 340
/**
 * The timeline's plot (top gridline to baseline) on the sheet, in px. Compact
 * on purpose: the chart is a summary of the season's rhythm, and the height
 * goes to the map and the ride record instead.
 */
export const TIMELINE_PLOT = 40
/** How much taller the timeline's plot can get on a short season, in px on the sheet. */
export const TIMELINE_MAX_EXTRA = 40

/**
 * Rendered heights in px, measured on the sheet in Chromium on 2026-12-09.
 * Header without the awards line, and the awards line with the 8 pt above
 * it; the 16 pt gap under the header; the legend with the 8 pt above it; the
 * timeline part without its plot (24 pt gap, heading, 8 pt, the
 * labels above the plot and the month row below it); the ride record's
 * opening (24 pt gap, heading, 8 pt).
 */
const HEADER = 73.33
const AWARDS_LINE = 26
/**
 * The rider's name in the header: 40 pt serif, one line tall for each line it
 * takes, in the width left beside the logo. Measured in WebKit print on
 * 2026-12-24. `HEADER` includes the first line.
 */
const NAME_SIZE = 160 / 3
const NAME_LINE_HEIGHT = 160 / 3
const NAME_WIDTH = 616
/** Kept off the width so a name measured a hair narrow still counts as wrapping. */
const NAME_WIDTH_MARGIN = 1
const HEADER_GAP = 21.33
const LEGEND = 24.66
const TIMELINE_SECTION = 97.47
const LIST_HEADING = 57.32
/** One ride record row (name line and type line), a second name line when the name wraps, and the 6 pt gap between rows. */
export const LIST_ROW_HEIGHT = 29.33
const NAME_LINE = 15.33
const ROW_GAP = 8
/**
 * A name longer than this many characters is taken to wrap to a second line
 * in a ride record column (about 170 px of 10 pt semibold sans, at up to
 * 7.5 px a character).
 */
export const LONG_NAME_CHARS = 24
/**
 * The compact ride record row, used when the season does not fit one page
 * with the full row: one line (date, name, distance, time) with the 4 pt
 * `tight` gap between rows. The outline, ride type and start town are left
 * out. Thirty rides, the club record for a season, fit one page this way.
 */
export const COMPACT_ROW_HEIGHT = 15.33
const COMPACT_ROW_GAP = 5.33
/** A name longer than this is taken to wrap in a compact row (about 180 px of 10 pt semibold sans). */
export const COMPACT_LONG_NAME_CHARS = 24
/** Room kept free at the foot of the page so rounding never pushes a row onto a second sheet. */
const SLACK = 4

export interface SheetLayoutInput {
  /** The rider's name as the header shows it. A name that wraps makes the header taller. */
  riderName?: string
  /** The ride names as the ride record shows them, in date order. */
  names: readonly string[]
  hasAwards: boolean
  /** Whether the legend row shows (false only when every ride is a flèche). */
  hasLegend?: boolean
}

export interface SheetLayout {
  /** Whether the ride record uses the compact one-line row. */
  compact: boolean
  /** Height of the map. */
  mapHeight: number
  /** Height added to the timeline's plot, in px on the sheet. */
  timelineExtra: number
}

/**
 * How many lines the rider's name takes in the sheet's header. The browser
 * breaks it at a space or after a hyphen; a single word too wide for the line
 * overflows without wrapping. Widths come from the serif's advance table (the
 * shareable image's), which matches WebKit to within a few px, on the wide
 * side.
 */
export function headerNameLines(name: string): number {
  const words = name.trim().split(/\s+/).filter(Boolean)
  // Pieces a line can end after: "Wiechers-" then "Maxwell".
  const pieces = words.flatMap((word, w) =>
    (word.match(/[^-]+-*|-+/g) ?? [word]).map((text, i) => ({ text, space: i === 0 && w > 0 }))
  )
  const width = (text: string) => measureText(text, 'serif', NAME_SIZE, NAME_TRACKING_EM)
  let lines = 1
  let line = ''
  for (const piece of pieces) {
    const next = line + (piece.space ? ' ' : '') + piece.text
    if (line && width(next) > NAME_WIDTH - NAME_WIDTH_MARGIN) {
      lines++
      line = piece.text
    } else {
      line = next
    }
  }
  return lines
}

/** Height of one ride record column. */
function columnHeight(names: readonly string[], compact: boolean): number {
  if (names.length === 0) return 0
  const longName = compact ? COMPACT_LONG_NAME_CHARS : LONG_NAME_CHARS
  const wrapped = names.filter((n) => n.length > longName).length
  const row = compact ? COMPACT_ROW_HEIGHT : LIST_ROW_HEIGHT
  const gap = compact ? COMPACT_ROW_GAP : ROW_GAP
  return names.length * row + wrapped * NAME_LINE + (names.length - 1) * gap
}

/** Height of everything on the sheet but the map and the timeline's plot. */
function fixedHeight(
  { names, hasAwards, hasLegend = true, riderName }: SheetLayoutInput,
  compact: boolean
): number {
  const list = Math.max(...listColumns(names).map((col) => columnHeight(col, compact)), 0)
  return (
    HEADER +
    (riderName ? headerNameLines(riderName) - 1 : 0) * NAME_LINE_HEIGHT +
    (hasAwards ? AWARDS_LINE : 0) +
    HEADER_GAP +
    (hasLegend ? LEGEND : 0) +
    TIMELINE_SECTION +
    LIST_HEADING +
    list
  )
}

export function sheetLayout(input: SheetLayoutInput): SheetLayout {
  const smallest = (compact: boolean) =>
    fixedHeight(input, compact) + MAP_MIN_HEIGHT + TIMELINE_PLOT
  // The full row unless the season needs the compact one to fit a page.
  const compact = smallest(false) > CONTENT_HEIGHT - SLACK
  const spare = Math.max(0, CONTENT_HEIGHT - SLACK - smallest(compact))
  const mapHeight = Math.floor(Math.min(MAP_MAX_HEIGHT, MAP_MIN_HEIGHT + spare))
  const left = spare - (mapHeight - MAP_MIN_HEIGHT)
  return {
    compact,
    mapHeight,
    timelineExtra: Math.floor(Math.min(TIMELINE_MAX_EXTRA, Math.max(0, left))),
  }
}

/**
 * The content height the sheet takes for this season and layout, in px, from
 * the measured heights above. One page holds `CONTENT_HEIGHT`.
 */
export function sheetContentHeight(input: SheetLayoutInput, layout: SheetLayout): number {
  return (
    fixedHeight(input, layout.compact) + layout.mapHeight + TIMELINE_PLOT + layout.timelineExtra
  )
}

/**
 * Whether the season fits one printed page. The print stylesheet makes a
 * one-page sheet a single unbreakable box (see year-in-review-print.css).
 */
export function fitsOnePage(input: SheetLayoutInput): boolean {
  return sheetContentHeight(input, sheetLayout(input)) <= CONTENT_HEIGHT
}

/** Rides split into the two ride record columns, filling the first column first, in date order. */
export function listColumns<T>(rides: readonly T[]): T[][] {
  const half = Math.ceil(rides.length / 2)
  return [rides.slice(0, half), rides.slice(half)].filter((col) => col.length > 0)
}

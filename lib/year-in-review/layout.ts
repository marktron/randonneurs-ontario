/**
 * Layout rules for the year in review sheet that depend on the rider's
 * season. Pure. The sheet is laid out to fixed pixel sizes (Letter portrait at
 * 96 px per inch), so the heights below are the rendered heights of each
 * part as built in components/year-in-review/.
 *
 * Short seasons (eight or fewer rides) get the proposal in
 * docs/plans/2026-12-05-year-in-review-design.md ("Short seasons"): a single
 * full-width list column, and a taller map row with the overview matching it,
 * using the height the list no longer needs. The flexible gaps between
 * sections are filled first, so the map only grows once they are at their caps.
 */

/** Seasons with this many rides or fewer use the short season layout. */
export const SHORT_SEASON_MAX_RIDES = 8
export const MAP_WIDTH = 476
export const MAP_MIN_HEIGHT = 288
export const MAP_MAX_HEIGHT = 400

/** Content height of the sheet: 1056 px Letter height less 48 px padding top and bottom. */
export const SHEET_CONTENT_HEIGHT = 960
/** Caps of the three flexible gaps between sections, as on the boards. */
export const GAP_CAPS = [28, 28, 20] as const

/** Header without and with the awards line (12 px margin and an 18 px line). */
const HEADER = 66
const AWARDS_LINE = 30
/** Margin above the map row, and the legend row under the map (8 px margin, 16 px line). */
const MAP_ROW_MARGIN = 16
const LEGEND = 24
/** Margin above the timeline, and the timeline itself. */
const TIMELINE = 10 + 116
/** "Ride record" heading with its margins. */
const LIST_HEADING = 12 + 16 + 6
/** Top border of a list column, and one row: 34 px outline, 3 px padding each side, 1 px rule. */
const LIST_BORDER = 1
export const LIST_ROW_HEIGHT = 41

export interface SheetLayoutInput {
  rideCount: number
  hasAwards: boolean
  /** Whether the legend row shows (false only when every ride is a flèche). */
  hasLegend?: boolean
}

export interface SheetLayout {
  /** Columns in the ride record. */
  listColumns: 1 | 2
  /** Height of the map and of the overview column beside it. */
  mapHeight: number
}

export function sheetLayout({
  rideCount,
  hasAwards,
  hasLegend = true,
}: SheetLayoutInput): SheetLayout {
  if (rideCount > SHORT_SEASON_MAX_RIDES) {
    return { listColumns: 2, mapHeight: MAP_MIN_HEIGHT }
  }
  const used =
    HEADER +
    (hasAwards ? AWARDS_LINE : 0) +
    MAP_ROW_MARGIN +
    MAP_MIN_HEIGHT +
    (hasLegend ? LEGEND : 0) +
    TIMELINE +
    LIST_HEADING +
    LIST_BORDER +
    rideCount * LIST_ROW_HEIGHT +
    GAP_CAPS.reduce((sum, g) => sum + g, 0)
  const spare = Math.max(0, SHEET_CONTENT_HEIGHT - used)
  return {
    listColumns: 1,
    mapHeight: Math.min(MAP_MAX_HEIGHT, MAP_MIN_HEIGHT + spare),
  }
}

/** Rides split into list columns, filling the first column first, in date order. */
export function listColumns<T>(rides: readonly T[], columns: 1 | 2): T[][] {
  if (columns === 1) return [[...rides]]
  const half = Math.ceil(rides.length / 2)
  return [rides.slice(0, half), rides.slice(half)]
}

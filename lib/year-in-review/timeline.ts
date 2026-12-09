/**
 * The season timeline: January to December, one bar per ride, bar height and
 * colour by distance. Pure: no React, no DOM. `buildTimeline` returns
 * everything a renderer needs; see components/year-in-review/season-timeline.tsx.
 *
 * A port of `timeline` in docs/plans/year-in-review-reference/generate.py,
 * which is the specification. The rules are in
 * docs/plans/2026-12-05-year-in-review-design.md ("Rules that must be computed
 * per rider"). Coordinates are SVG units with y pointing down.
 *
 * Two deliberate departures from generate.py, from the sheet's restyle: bars
 * are a little wider (`MAX_BAR_WIDTH`, `MIN_BAR_WIDTH`), and a Devil Week
 * ride's name drops its "DW: " (`rideDisplayName`). Positions, heights and
 * the month and gridline coordinates are unchanged. The renderer crops the
 * drawing to the plot's left and right edges and puts the gridline labels
 * inside the plot.
 */
import { fixed } from './map'
import { formatRideDate, rideDisplayName } from './summary'
import type { DistanceClass, ReviewRide } from './types'

export const TIMELINE_WIDTH = 720
export const TIMELINE_HEIGHT = 116
/** Plot area: left and right ends of the year, top and bottom of the bars. */
const X0 = 60
const X1 = 716
const YT = 26
const BASE_YB = 92
/** Width of the plot, which is all the sheet draws. */
export const TIMELINE_PLOT_WIDTH = X1 - X0
/** Height of the plot (top gridline to baseline) at `extraHeight` 0, in drawing units. */
export const TIMELINE_PLOT_HEIGHT = BASE_YB - YT
/** The plot never gets shorter than this, however negative `extraHeight` is. */
export const TIMELINE_MIN_PLOT_HEIGHT = 24
/** Candidate gridline steps in km, smallest first. The first giving at most three steps wins. */
const STEPS = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000]
/** The tallest distance the axis shows, a common randonneuring distance. Longer rides are drawn at this height. */
export const AXIS_CAP_KM = 1200
/**
 * Bar widths. Wider than generate.py's 5 and 3.5 on purpose: the sheet
 * restyle asked for slightly heavier bars.
 */
const MAX_BAR_WIDTH = 6
const MIN_BAR_WIDTH = 4
/** Estimated width of one character of a 12px, weight 500 annotation. */
const LABEL_CHAR_WIDTH = 6.6
/** Height of a 12px annotation above its baseline, and how far it hangs below. */
const LABEL_ASCENT = 12
const LABEL_DESCENT = 3
const MAX_ANNOTATIONS = 3
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type TimelineRide = Pick<ReviewRide, 'date' | 'name' | 'distanceKm' | 'cls' | 'devilWeek'>

export interface TimelineAnnotation {
  kind: 'longest' | 'devil-week'
  text: string
  /** Text is centred on `x`; `y` is the baseline. */
  x: number
  y: number
  /** The Devil Week bracket: a path over the bars it spans. Null for a plain label. */
  bracket: string | null
}

export interface TimelineModel {
  width: number
  height: number
  /**
   * Top of the viewBox. Zero unless an annotation had to be stacked above
   * another and runs past the top, in which case the drawing grows upward.
   */
  top: number
  /** Horizontal gridlines, top first. `label` is empty for the baseline. */
  gridlines: Array<{ y: number; label: string }>
  /** Month ticks at the first of each month (`x`) and the label just right of it (`labelX`). */
  months: Array<{ x: number; labelX: number; label: string }>
  barWidth: number
  bars: Array<{
    x: number
    y: number
    height: number
    cls: DistanceClass
    /** e.g. "Pancake, Nov 7, 400 km". Devil Week names lose their "DW: " (see `rideDisplayName`). */
    title: string
  }>
  /** At most three: the longest ride always, Devil Week when completed. */
  annotations: TimelineAnnotation[]
  /** Accessible name for the whole chart. */
  label: string
  /** Plot edges, for drawing gridlines and ticks. */
  plot: { x0: number; x1: number; yTop: number; yBottom: number }
}

export interface TimelineInput {
  rides: readonly TimelineRide[]
  year: number
  /** The ride to label as the longest (see `longestRide`). */
  longest: TimelineRide
  /** True when the rider completed Devil Week this season. */
  devilWeekCompleted: boolean
  /**
   * Plot height added in drawing units: positive makes the plot taller,
   * negative shorter (down to `TIMELINE_MIN_PLOT_HEIGHT`). Bars and
   * gridlines stretch; text does not. The sheet uses it to draw a compact
   * plot and to give a short season's spare height to the chart.
   */
  extraHeight?: number
}

const round1 = (v: number) => Number(fixed(v, 1))

/** Day of the year, 0 for January 1, from a `YYYY-MM-DD` date. Uses UTC so no zone shifts it. */
function dayOfYear(date: string, year: number): number {
  const [y, m, d] = date.split('-').map(Number)
  return (Date.UTC(y, m - 1, d) - Date.UTC(year, 0, 1)) / 86_400_000
}

function textBox(text: string, x: number, y: number) {
  const half = (text.length * LABEL_CHAR_WIDTH) / 2
  return { x0: x - half, x1: x + half, y0: y - LABEL_ASCENT, y1: y + LABEL_DESCENT }
}

type Box = ReturnType<typeof textBox>

function overlaps(a: Box, b: Box): boolean {
  return !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)
}

export function buildTimeline({
  rides,
  year,
  longest,
  devilWeekCompleted,
  extraHeight = 0,
}: TimelineInput): TimelineModel {
  const extra = Math.max(TIMELINE_MIN_PLOT_HEIGHT - TIMELINE_PLOT_HEIGHT, extraHeight)
  const YB = BASE_YB + extra
  const span = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000
  const fx = (date: string) => X0 + ((dayOfYear(date, year) + 0.5) / span) * (X1 - X0)

  // The axis stops at 1200 km. A longer ride's bar runs to the top and the
  // top gridline reads "1200+", so one 2000 km ride does not flatten the rest.
  const most = Math.max(...rides.map((r) => r.distanceKm), 1)
  const capped = most >= AXIS_CAP_KM
  const step = capped
    ? AXIS_CAP_KM / 2
    : (STEPS.find((s) => most / s <= 3) ?? STEPS[STEPS.length - 1])
  const TOP = capped ? AXIS_CAP_KM : Math.ceil(most / step) * step
  const fy = (km: number) => YB - (Math.min(km, TOP) / TOP) * (YB - YT)

  const topLabel = most > AXIS_CAP_KM ? `${TOP}+ km` : `${TOP} km`
  const gridlines: TimelineModel['gridlines'] = [{ y: round1(fy(TOP)), label: topLabel }]
  for (let v = TOP - step; v > 0; v -= step) gridlines.push({ y: round1(fy(v)), label: String(v) })
  gridlines.push({ y: round1(fy(0)), label: '' })

  const months = MONTHS.map((label, i) => {
    const first = `${year}-${String(i + 1).padStart(2, '0')}-01`
    const x = X0 + (dayOfYear(first, year) / span) * (X1 - X0)
    return { x: round1(x), labelX: round1(x + 4), label }
  })

  // Narrower bars only when two rides fall on neighbouring days.
  const days = rides.map((r) => dayOfYear(r.date, year)).sort((a, b) => a - b)
  let minGapDays = 99
  for (let i = 1; i < days.length; i++) {
    const gap = days[i] - days[i - 1]
    if (gap > 0 && gap < minGapDays) minGapDays = gap
  }
  const gapPx = (minGapDays / span) * (X1 - X0)
  const BW = round1(Math.min(MAX_BAR_WIDTH, Math.max(MIN_BAR_WIDTH, gapPx - 0.75)))

  const bars = rides.map((r) => {
    const y = fy(r.distanceKm)
    return {
      x: round1(fx(r.date) - BW / 2),
      y: round1(y),
      height: round1(YB - y),
      cls: r.cls,
      title: `${rideDisplayName(r)}, ${formatRideDate(r.date)}, ${r.distanceKm} km`,
    }
  })

  const annotations: TimelineAnnotation[] = []
  const boxes: Box[] = []

  // Devil Week first, so the longest-ride label can move clear of it.
  const dw = rides.filter((r) => r.devilWeek)
  if (devilWeekCompleted && dw.length > 0) {
    const xa = fx(dw[0].date) - BW / 2
    const xb = fx(dw[dw.length - 1].date) + BW / 2
    const yb = Math.min(...dw.map((r) => fy(r.distanceKm))) - 6
    const x = (xa + xb) / 2
    const y = yb - 6
    annotations.push({
      kind: 'devil-week',
      text: 'Devil Week',
      x: round1(x),
      y: round1(y),
      bracket:
        `M${fixed(xa, 1)},${fixed(yb + 3, 1)} L${fixed(xa, 1)},${fixed(yb, 1)} ` +
        `L${fixed(xb, 1)},${fixed(yb, 1)} L${fixed(xb, 1)},${fixed(yb + 3, 1)}`,
    })
    boxes.push(textBox('Devil Week', x, y), { x0: xa, x1: xb, y0: yb, y1: yb + 3 })
  }

  const longestName = rideDisplayName(longest)
  const tw = longestName.length * LABEL_CHAR_WIDTH
  const lx = Math.min(Math.max(fx(longest.date), X0 + tw / 2), X1 - tw / 2)
  let ly = fy(longest.distanceKm) - 8
  // When the longest ride is inside Devil Week the two labels would collide:
  // stack the ride's name above whatever it hits. Each pass moves it up past
  // one box, so this ends.
  for (let pass = 0; pass < boxes.length; pass++) {
    const clash = boxes.filter((b) => overlaps(textBox(longestName, lx, ly), b))
    if (clash.length === 0) break
    ly = Math.min(...clash.map((b) => b.y0)) - LABEL_DESCENT - 1
  }
  annotations.unshift({
    kind: 'longest',
    text: longestName,
    x: round1(lx),
    y: round1(ly),
    bracket: null,
  })

  const kept = annotations.slice(0, MAX_ANNOTATIONS)
  const highest = Math.min(...kept.map((a) => a.y - LABEL_ASCENT))
  const top = highest < 0 ? Math.floor(highest) - 2 : 0

  const labelled = kept.some((a) => a.kind === 'devil-week')
    ? ' Devil Week and the longest ride are labelled.'
    : ' The longest ride is labelled.'

  return {
    width: TIMELINE_WIDTH,
    height: TIMELINE_HEIGHT + extra,
    top,
    gridlines,
    months,
    barWidth: BW,
    bars,
    annotations: kept,
    label: `Every ${year} ride by date, January to December. Bar height and colour show distance.${labelled}`,
    plot: { x0: X0, x1: X1, yTop: YT, yBottom: YB },
  }
}

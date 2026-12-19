/**
 * Colours for the year in review map, timeline and legend. A muted "map ink"
 * set, not the medal tokens. They began as the table in
 * docs/plans/2026-12-05-year-in-review-design.md ("Colours"); the populaire,
 * 200 and 300 inks were then darkened so every route colour has at least
 * 4.5:1 contrast against both the land and the water (see
 * tests/unit/lib/year-in-review/colours.test.ts and docs/year-in-review.md).
 */
import type { DistanceClass } from './types'

/** Route and bar colour per distance class. Flèche is used on the timeline only. */
export const DISTANCE_INK: Record<DistanceClass, string> = {
  pop: '#3d6b8f',
  '200': '#7e630c',
  '300': '#546f31',
  '400': '#7a5596',
  '600': '#a3352b',
  '1000': '#262626',
  fleche: '#6a7282',
}

/** Legend order and labels. Flèche is never in the legend. */
export const LEGEND_CLASSES: ReadonlyArray<{
  cls: Exclude<DistanceClass, 'fleche'>
  label: string
}> = [
  { cls: 'pop', label: 'Populaire' },
  { cls: '200', label: '200 km' },
  { cls: '300', label: '300 km' },
  { cls: '400', label: '400 km' },
  { cls: '600', label: '600 km' },
  { cls: '1000', label: '1000+ km' },
]

export const MAP_COLOURS = {
  land: '#f7f4ec',
  water: '#e1e8ec',
  shoreline: '#b4c0c8',
  lakeName: '#566978',
  /** Town labels and the outline of start dots. */
  ink: '#404040',
  /** Muted text, as used by the legend. */
  muted: '#6a7282',
} as const

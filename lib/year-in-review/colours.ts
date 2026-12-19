/**
 * Colours for the year in review map, timeline and legend. A muted "map ink"
 * set, not the medal tokens. Values are from the table in
 * docs/plans/2026-12-05-year-in-review-design.md ("Colours") and `COL` in
 * docs/plans/year-in-review-reference/generate.py.
 */
import type { DistanceClass } from './types'

/** Route and bar colour per distance class. Flèche is used on the timeline only. */
export const DISTANCE_INK: Record<DistanceClass, string> = {
  pop: '#3f6f94',
  '200': '#a88410',
  '300': '#5c7a36',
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

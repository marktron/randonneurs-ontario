/**
 * What the reference generator (docs/plans/year-in-review-reference) drew
 * with, for the golden tests. The site has since darkened three inks and
 * made route lines heavier for contrast, so those tests compare geometry and
 * class against the reference, and translate its colours and widths here.
 */
import type { DistanceClass } from '@/lib/year-in-review/types'

export const REFERENCE_INK: Record<DistanceClass, string> = {
  pop: '#3f6f94',
  '200': '#a88410',
  '300': '#5c7a36',
  '400': '#7a5596',
  '600': '#a3352b',
  '1000': '#262626',
  fleche: '#6a7282',
}

/** The reference's route line widths before scaling: ordinary, and 1000 km and over. */
export const REFERENCE_ROUTE_WIDTH = { ordinary: 1.25, long: 1.85 } as const

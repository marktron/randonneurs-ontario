import { describe, expect, it } from 'vitest'
import { DISTANCE_INK, LEGEND_CLASSES, MAP_COLOURS } from '@/lib/year-in-review/colours'

/** WCAG 2 relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('year in review route colours', () => {
  // WCAG 1.4.11 asks 3:1 for lines; the routes are thin, so they are held to
  // the 4.5:1 that text needs, against both surfaces a route can cross.
  it.each(LEGEND_CLASSES.map((c) => [c.label, DISTANCE_INK[c.cls]] as const))(
    '%s has at least 4.5:1 against land and water',
    (_label, ink) => {
      expect(contrast(ink, MAP_COLOURS.land)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ink, MAP_COLOURS.water)).toBeGreaterThanOrEqual(4.5)
    }
  )

  it('keeps the legend swatches readable on the white sheet', () => {
    for (const { cls } of LEGEND_CLASSES) {
      expect(contrast(DISTANCE_INK[cls], '#ffffff')).toBeGreaterThanOrEqual(4.5)
    }
  })
})

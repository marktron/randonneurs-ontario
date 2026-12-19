import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DISTANCE_INK, LEGEND_CLASSES, MAP_COLOURS } from '@/lib/year-in-review/colours'
import { buildSeasonMap, PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS } from '@/lib/year-in-review/map'
import { RELIEF_DARKEST, RELIEF_PATH, reliefImages } from '@/lib/year-in-review/relief'
import { fixtureRides } from '@/tests/fixtures/year-in-review'

const DIR = path.join(process.cwd(), 'public', RELIEF_PATH)

describe('reliefImages', () => {
  it('uses the finer cells for a frame a few cells wide, each overlapping its neighbours', () => {
    // Around Ottawa: three cells east to west, one north to south.
    const images = reliefImages({ lng0: -78, lng1: -73.9, lat0: 44.15, lat1: 45.75 })
    expect(images.map((i) => i.file)).toEqual(['-78_44.jpg', '-76_44.jpg', '-74_44.jpg'])
    for (const i of images) {
      expect(i.lng1 - i.lng0).toBeCloseTo(2.04, 6)
      expect(i.lat1 - i.lat0).toBeCloseTo(2.04, 6)
    }
    expect(images[0].lng1).toBeGreaterThan(images[1].lng0)
  })

  it('uses the one overview for a wide frame', () => {
    const images = reliefImages({ lng0: -86.5, lng1: -74.5, lat0: 41.6, lat1: 46.3 })
    expect(images.map((i) => i.file)).toEqual(['overview.jpg'])
  })

  it('uses the overview when a small frame reaches past the finer cells', () => {
    const images = reliefImages({ lng0: -90, lng1: -88, lat0: 48, lat1: 49 })
    expect(images.map((i) => i.file)).toEqual(['overview.jpg'])
  })

  it('gives nothing for a frame off the relief altogether', () => {
    expect(reliefImages({ lng0: 2, lng1: 3, lat0: 48, lat1: 49 })).toEqual([])
  })

  it('never asks for more than six cells', () => {
    for (let lng = -86; lng < -74; lng += 0.7)
      for (let span = 0.5; span < 9; span += 0.9) {
        const images = reliefImages({ lng0: lng, lng1: lng + span, lat0: 43, lat1: 43 + span / 2 })
        expect(images.length).toBeLessThanOrEqual(6)
      }
  })

  it('has a file on disk for the overview and every cell', () => {
    const files = ['overview.jpg']
    for (let lng = -86; lng < -72; lng += 2)
      for (let lat = 40; lat < 48; lat += 2) files.push(`${lng}_${lat}.jpg`)
    for (const file of files) {
      expect(existsSync(path.join(DIR, file)), file).toBe(true)
      // Small enough to load with the page; the overview is the largest.
      expect(statSync(path.join(DIR, file)).size, file).toBeLessThan(1_000_000)
    }
  })
})

describe('relief on the season map', () => {
  it('places each image by its corners in the frame', () => {
    const model = buildSeasonMap(fixtureRides('fred-chagnon'), PAGE_MAP_OPTIONS)
    expect(model.relief.length).toBeGreaterThan(0)
    // Together the images cover the whole frame.
    const x0 = Math.min(...model.relief.map((r) => r.x))
    const y0 = Math.min(...model.relief.map((r) => r.y))
    const x1 = Math.max(...model.relief.map((r) => r.x + r.width))
    const y1 = Math.max(...model.relief.map((r) => r.y + r.height))
    expect(x0).toBeLessThanOrEqual(0)
    expect(y0).toBeLessThanOrEqual(0)
    expect(x1).toBeGreaterThanOrEqual(model.width)
    expect(y1).toBeGreaterThanOrEqual(model.height)
  })

  it('keeps the same pixel shape whatever the frame: a degree of latitude is 1/cos(43.3°) of longitude', () => {
    for (const options of [PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS]) {
      const [overview] = buildSeasonMap(fixtureRides('fred-chagnon'), options).relief
      expect(overview.file).toBe('overview.jpg')
      // 22° of longitude by 10.5° of latitude.
      const kx = Math.cos((43.3 * Math.PI) / 180)
      expect(overview.width / overview.height).toBeCloseTo((22 * kx) / 10.5, 2)
    }
  })

  it('draws no relief on the empty map', () => {
    expect(buildSeasonMap([]).relief).toEqual([])
  })
})

describe('route colours on the darkest relief', () => {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const lum = (rgb: number[]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

  // Plain land and water are held to 4.5:1 (colours.test.ts). The deepest
  // shade is rarer and darker, and is held to the 3:1 WCAG asks of lines.
  it.each(LEGEND_CLASSES.map((c) => [c.label, DISTANCE_INK[c.cls]] as const))(
    '%s has at least 3:1 against the deepest shade',
    (_label, ink) => {
      const shade = lum(rgb(MAP_COLOURS.land).map((c) => c * RELIEF_DARKEST))
      const line = lum(rgb(ink))
      expect(
        (Math.max(shade, line) + 0.05) / (Math.min(shade, line) + 0.05)
      ).toBeGreaterThanOrEqual(3)
    }
  )
})

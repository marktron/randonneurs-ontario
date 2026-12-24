import { describe, expect, it } from 'vitest'
import {
  CONTENT_HEIGHT,
  COMPACT_LONG_NAME_CHARS,
  CONTENT_WIDTH,
  fitsOnePage,
  GRID_COLUMN,
  GRID_GUTTER,
  gridSpan,
  headerNameLines,
  listColumns,
  LONG_NAME_CHARS,
  MAP_MAX_HEIGHT,
  TIMELINE_MAX_EXTRA,
  MAP_MIN_HEIGHT,
  MAP_WIDTH,
  SHEET_MARGIN,
  sheetContentHeight,
  sheetLayout,
} from '@/lib/year-in-review/layout'

const names = (n: number, name = 'Ride') => Array.from({ length: n }, () => name)

describe('sheet grid', () => {
  it('fills Letter width at 0.55in margins', () => {
    expect(SHEET_MARGIN).toBeCloseTo(52.8)
    expect(CONTENT_WIDTH).toBeCloseTo(710.4)
  })

  it('is six columns with 18pt gutters that add up to the content width', () => {
    expect(GRID_GUTTER).toBe(24)
    expect(6 * GRID_COLUMN + 5 * GRID_GUTTER).toBeCloseTo(CONTENT_WIDTH)
    expect(gridSpan(6)).toBeCloseTo(CONTENT_WIDTH)
  })

  it('gives the map four of the six columns', () => {
    expect(MAP_WIDTH).toBe(Math.round(gridSpan(4)))
    expect(gridSpan(4) + GRID_GUTTER + gridSpan(2)).toBeCloseTo(CONTENT_WIDTH)
  })
})

describe('sheetLayout', () => {
  it('keeps the smallest map for a full season of 20 rides with awards', () => {
    const { mapHeight } = sheetLayout({ names: names(20), hasAwards: true })
    expect(mapHeight).toBeGreaterThanOrEqual(MAP_MIN_HEIGHT)
    expect(mapHeight).toBeLessThan(MAP_MIN_HEIGHT + 20)
  })

  it('grows the map with the room the ride record leaves, up to its cap', () => {
    const eighteen = sheetLayout({ names: names(18), hasAwards: true }).mapHeight
    const sixteen = sheetLayout({ names: names(16), hasAwards: true }).mapHeight
    expect(eighteen).toBeGreaterThan(MAP_MIN_HEIGHT)
    expect(sixteen).toBeGreaterThan(eighteen)
    expect(sheetLayout({ names: names(1), hasAwards: false }).mapHeight).toBe(MAP_MAX_HEIGHT)
  })

  it('counts rows in the longer of two columns, so one more ride only costs a row every other ride', () => {
    const at = (n: number) => sheetLayout({ names: names(n), hasAwards: true }).mapHeight
    expect(at(13)).toBe(at(14))
    expect(at(14)).toBeGreaterThan(at(15))
  })

  it('leaves less room for the map when the header has an awards line', () => {
    const without = sheetLayout({ names: names(16), hasAwards: false }).mapHeight
    const withAwards = sheetLayout({ names: names(16), hasAwards: true }).mapHeight
    expect(withAwards).toBeLessThan(without)
  })

  it('leaves room for a name long enough to wrap to a second line', () => {
    const short = sheetLayout({ names: names(16), hasAwards: true }).mapHeight
    const long = sheetLayout({
      names: [...names(15), 'x'.repeat(LONG_NAME_CHARS + 1)],
      hasAwards: true,
    }).mapHeight
    expect(long).toBeLessThan(short)
  })

  it('fits a 20 ride season with an awards line on one page with the full row, the tightest it gets', () => {
    const input = { names: names(20, 'Autumnal Equinox Audax'), hasAwards: true }
    const layout = sheetLayout(input)
    expect(layout.compact).toBe(false)
    // Little to spare: the map stays near its minimum and the timeline compact.
    expect(layout.mapHeight).toBeGreaterThanOrEqual(MAP_MIN_HEIGHT)
    expect(layout.mapHeight).toBeLessThan(MAP_MIN_HEIGHT + 16)
    expect(layout.timelineExtra).toBe(0)
    expect(sheetContentHeight(input, layout)).toBeLessThanOrEqual(CONTENT_HEIGHT)
  })

  it('keeps the full row for a season that fits, and switches to the compact row when it does not', () => {
    // The map shrinks to its minimum first, which keeps the full row to 20 rides.
    expect(sheetLayout({ names: names(20), hasAwards: true }).compact).toBe(false)
    expect(sheetLayout({ names: names(22), hasAwards: true }).compact).toBe(true)
    expect(sheetLayout({ names: names(22), hasAwards: false }).compact).toBe(false)
    expect(sheetLayout({ names: names(24), hasAwards: false }).compact).toBe(true)
  })

  it('fits 30 rides, the club record for a season, on one page with the compact row', () => {
    const input = { names: names(30, 'Autumnal Equinox Audax'), hasAwards: true }
    const layout = sheetLayout(input)
    expect(layout.compact).toBe(true)
    expect(layout.mapHeight).toBeGreaterThanOrEqual(MAP_MIN_HEIGHT)
    expect(sheetContentHeight(input, layout)).toBeLessThanOrEqual(CONTENT_HEIGHT)
  })

  it('counts a compact row whose name wraps as taller', () => {
    const plain = sheetLayout({ names: names(30), hasAwards: true }).mapHeight
    const wrapped = sheetLayout({
      names: [...names(29), 'x'.repeat(COMPACT_LONG_NAME_CHARS + 1)],
      hasAwards: true,
    }).mapHeight
    expect(wrapped).toBeLessThan(plain)
  })

  it('does not fit 40 rides on one page even with the compact row', () => {
    const input = { names: names(40), hasAwards: true }
    const layout = sheetLayout(input)
    expect(layout.compact).toBe(true)
    expect(sheetContentHeight(input, layout)).toBeGreaterThan(CONTENT_HEIGHT)
  })

  it('says whether the season fits one page', () => {
    expect(fitsOnePage({ names: names(1), hasAwards: false })).toBe(true)
    expect(fitsOnePage({ names: names(18), hasAwards: true })).toBe(true)
    expect(fitsOnePage({ names: names(30), hasAwards: true })).toBe(true)
    expect(fitsOnePage({ names: names(40), hasAwards: true })).toBe(false)
  })

  it('fills the page exactly when there is spare room, up to the caps', () => {
    for (let n = 1; n <= 18; n++) {
      const input = { names: names(n), hasAwards: n % 2 === 0 }
      const layout = sheetLayout(input)
      const height = sheetContentHeight(input, layout)
      expect(height).toBeLessThanOrEqual(CONTENT_HEIGHT)
      const capped =
        layout.mapHeight === MAP_MAX_HEIGHT && layout.timelineExtra === TIMELINE_MAX_EXTRA
      // Below the caps the spare room is used up, to within rounding and the slack.
      if (!capped) expect(CONTENT_HEIGHT - height).toBeLessThan(6)
    }
  })

  it('never shrinks the map below its minimum when there is no spare room', () => {
    expect(sheetLayout({ names: names(40), hasAwards: true }).mapHeight).toBe(MAP_MIN_HEIGHT)
  })
})

describe('listColumns', () => {
  const rides = ['a', 'b', 'c', 'd', 'e']

  it('fills the first column first, in order, for any season', () => {
    expect(listColumns(rides)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ])
  })

  it('has no empty second column for a one-ride season', () => {
    expect(listColumns(['a'])).toEqual([['a']])
  })

  it('gives the timeline the height the map cannot use, up to its cap', () => {
    // A full season has nothing to spare.
    expect(sheetLayout({ names: names(18), hasAwards: true }).timelineExtra).toBe(0)
    // The map takes spare height first: no timeline growth until the map is at its cap.
    for (let n = 1; n <= 18; n++) {
      const l = sheetLayout({ names: names(n), hasAwards: false })
      if (l.timelineExtra > 0) expect(l.mapHeight).toBe(MAP_MAX_HEIGHT)
    }
    expect(sheetLayout({ names: names(1), hasAwards: false }).timelineExtra).toBe(
      TIMELINE_MAX_EXTRA
    )
  })
})

describe('a rider name too long for one line', () => {
  // Measured in WebKit print on 2026-12-24: the name has 616 px beside the
  // logo, and each further line adds 40 pt.
  it('counts the lines the name takes beside the logo', () => {
    expect(headerNameLines('Karl Caris')).toBe(1)
    expect(headerNameLines('Jean-Christophe Dumont')).toBe(1)
    // 611.6 px and 627.4 px in WebKit: either side of the line's width.
    expect(headerNameLines('Maximilian Featherstonii')).toBe(1)
    expect(headerNameLines('Maximilian Featherstoniii')).toBe(2)
    expect(headerNameLines('Brenda Wiechers-Maxwell')).toBe(2)
    expect(headerNameLines('Anne-Marie St-Pierre-Lavoie')).toBe(2)
  })

  it('does not count a line for a single word that cannot break', () => {
    expect(headerNameLines('Wolfeschlegelsteinhausenbergerdorff')).toBe(1)
  })

  it('takes the second line out of the map, so the season still fits one page', () => {
    const season = { names: names(27), hasAwards: true }
    const short = sheetLayout({ ...season, riderName: 'Karl Caris' })
    const long = sheetLayout({ ...season, riderName: 'Brenda Wiechers-Maxwell' })
    expect(short.mapHeight - long.mapHeight).toBeGreaterThanOrEqual(53)
    expect(
      sheetContentHeight({ ...season, riderName: 'Brenda Wiechers-Maxwell' }, long)
    ).toBeLessThanOrEqual(CONTENT_HEIGHT)
    expect(fitsOnePage({ ...season, riderName: 'Brenda Wiechers-Maxwell' })).toBe(true)
  })

  it('moves a season to the compact row a ride or two sooner', () => {
    const season = { names: names(20), hasAwards: true }
    expect(sheetLayout({ ...season, riderName: 'Karl Caris' }).compact).toBe(false)
    expect(sheetLayout({ ...season, riderName: 'Brenda Wiechers-Maxwell' }).compact).toBe(true)
  })

  it('says a season does not fit one page when the second line is what tips it over', () => {
    // The longest compact season that fits with a one-line name.
    let n = 30
    while (fitsOnePage({ names: names(n + 2), hasAwards: true, riderName: 'Karl Caris' })) n += 2
    const season = { names: names(n), hasAwards: true }
    expect(fitsOnePage({ ...season, riderName: 'Karl Caris' })).toBe(true)
    expect(fitsOnePage({ ...season, riderName: 'Brenda Wiechers-Maxwell' })).toBe(false)
  })
})

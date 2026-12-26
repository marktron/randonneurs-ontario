import { describe, expect, it } from 'vitest'
import {
  awardColour,
  awardRows,
  CONTENT_WIDTH,
  fitPostcardName,
  measureText,
  NAME_FIRST_LINE_WIDTH,
  NAME_MIN_SIZE,
  NAME_SIZE,
  NAME_TRACKING_EM,
  postcardFigures,
  postcardFileName,
  postcardSpacing,
  scalePath,
} from '@/lib/year-in-review/postcard'
import { awardLines } from '@/lib/year-in-review/summary'
import type { ReviewRide } from '@/lib/year-in-review/types'
import { fixtureSeasonReview } from '@/tests/fixtures/year-in-review'

const nameWidth = (text: string, size: number) => measureText(text, 'serif', size, NAME_TRACKING_EM)

describe('measureText', () => {
  it('errs a little wide of the browser for the board names, never narrow', () => {
    // Ink widths of the names as Chrome draws them on the reference boards (88 px).
    for (const [name, drawn] of [
      ['Fred Chagnon', 558],
      ['Tiago Varella-Cid', 673],
    ] as const) {
      expect(nameWidth(name, 88)).toBeGreaterThanOrEqual(drawn)
      expect(nameWidth(name, 88)).toBeLessThanOrEqual(drawn * 1.02)
    }
  })

  it('scales with the size and adds the tracking once per character', () => {
    expect(measureText('abc', 'serif', 50)).toBeCloseTo(measureText('abc', 'serif', 100) / 2)
    expect(measureText('abc', 'serif', 100, -0.1)).toBeCloseTo(
      measureText('abc', 'serif', 100) - 30
    )
  })

  it('measures an accented letter outside the table as its base letter', () => {
    // U+1EBD (ẽ) is past Latin Extended-A; it measures as "e".
    expect(measureText('ẽ', 'serif', 100)).toBe(measureText('e', 'serif', 100))
  })

  it('gives any other character a typical width rather than nothing', () => {
    expect(measureText('漢', 'sans-medium', 100)).toBeGreaterThan(40)
  })
})

describe('fitPostcardName', () => {
  it('keeps a name that fits beside the logo at 88 px on one line', () => {
    expect(fitPostcardName('Fred Chagnon')).toEqual({ size: NAME_SIZE, lines: ['Fred Chagnon'] })
    expect(fitPostcardName('Tiago Varella-Cid')).toEqual({
      size: NAME_SIZE,
      lines: ['Tiago Varella-Cid'],
    })
  })

  it('shrinks a slightly long name before wrapping it', () => {
    const name = 'Zoë Ångström-Ñúñez'
    expect(nameWidth(name, NAME_SIZE)).toBeGreaterThan(NAME_FIRST_LINE_WIDTH)
    const fit = fitPostcardName(name)
    expect(fit.lines).toEqual([name])
    expect(fit.size).toBeLessThan(NAME_SIZE)
    expect(fit.size).toBeGreaterThanOrEqual(NAME_MIN_SIZE)
    expect(nameWidth(name, fit.size)).toBeLessThanOrEqual(NAME_FIRST_LINE_WIDTH)
  })

  it('wraps at the smallest size when shrinking is not enough, at a space', () => {
    expect(fitPostcardName('Alexandrine Charbonneau')).toEqual({
      size: NAME_MIN_SIZE,
      lines: ['Alexandrine', 'Charbonneau'],
    })
  })

  it('picks the break that gives the most even lines, a hyphen included', () => {
    const fit = fitPostcardName('Bartholomew Vandenberghe-Lefebvre')
    expect(fit.size).toBe(NAME_MIN_SIZE)
    expect(fit.lines).toEqual(['Bartholomew', 'Vandenberghe-Lefebvre'])
    expect(nameWidth(fit.lines[0], fit.size)).toBeLessThanOrEqual(NAME_FIRST_LINE_WIDTH)
    expect(nameWidth(fit.lines[1], fit.size)).toBeLessThanOrEqual(CONTENT_WIDTH)
  })

  it('breaks after a hyphen when there is no space', () => {
    expect(fitPostcardName('Vandenberghe-Lefebvre-Charbonneau').lines).toEqual([
      'Vandenberghe-',
      'Lefebvre-Charbonneau',
    ])
  })

  it('shrinks a name with no usable break until it fits on one line', () => {
    const name = 'Wolfeschlegelsteinhausenbergerdorff'
    const fit = fitPostcardName(name)
    expect(fit.lines).toEqual([name])
    expect(fit.size).toBeLessThan(NAME_MIN_SIZE)
    expect(nameWidth(name, fit.size)).toBeLessThanOrEqual(NAME_FIRST_LINE_WIDTH)
  })

  it('collapses runs of spaces', () => {
    expect(fitPostcardName('  Fred   Chagnon ').lines).toEqual(['Fred Chagnon'])
  })
})

function ride(
  distanceKm: number,
  minutes: number | null,
  eventType: ReviewRide['eventType'] = 'brevet'
) {
  const base = fixtureSeasonReview('tiago-varella-cid').rides[0]
  return { ...base, distanceKm, minutes, eventType }
}

describe('postcardFigures', () => {
  it("gives Fred's board figures", () => {
    expect(postcardFigures(fixtureSeasonReview('fred-chagnon'))).toEqual({
      totalKm: '6,006',
      figures: [
        { value: '18', unit: null, label: 'Rides' },
        { value: '342', unit: 'h', label: 'Elapsed time' },
        { value: '1,000', unit: 'km', label: 'Longest brevet' },
      ],
    })
  })

  it('is null for a season with no finished ride', () => {
    expect(postcardFigures({ rides: [] })).toBeNull()
  })

  it('takes the longest ride whatever its kind', () => {
    const numbers = postcardFigures({
      rides: [ride(400, 1500), ride(1200, 5000, 'permanent'), ride(360, 1440, 'fleche')],
    })
    expect(numbers?.figures[2]).toEqual({ value: '1,200', unit: 'km', label: 'Longest brevet' })
  })

  it('formats totals of 10,000 km and more with separators', () => {
    const numbers = postcardFigures({ rides: [ride(6000, 12000), ride(4380, 9000)] })
    expect(numbers?.totalKm).toBe('10,380')
    expect(numbers?.figures[1].value).toBe('350')
  })
})

describe('awardColour', () => {
  it("uses each badge's text colour", () => {
    expect(awardColour('Super Randonneur')).toBe('#973c00') // amber-800
    expect(awardColour('Completed Devil Week')).toBe('#9f0712') // red-800
    expect(awardColour('O-5000')).toBe('#005f78') // cyan-800
    expect(awardColour('Ontario Rover')).toBe('#3c6300') // lime-800
    expect(awardColour('Course Record')).toBe('#461901') // amber-950
  })

  it('ignores the count suffix', () => {
    expect(awardColour('Super Randonneur × 2')).toBe(awardColour('Super Randonneur'))
  })

  it('has a colour for every award the club gives', () => {
    const titles = [
      'Completed Devil Week',
      'First Brevet',
      'Super Randonneur',
      'Ontario Rover',
      'Ontario Explorer',
      'O-5000',
      'O-12',
      'Paris-Brest-Paris',
      'Granite Anvil',
      'Course Record',
      'Ontario Rouleur',
      'Randonneur 5000',
      'Randonneur 10000',
      'Coronation Cup',
      'Some future award',
    ]
    for (const title of titles) expect(awardColour(title)).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('awardRows', () => {
  const fred = awardLines(fixtureSeasonReview('fred-chagnon').awards)

  it("keeps Fred's four awards on one row", () => {
    expect(awardRows(fred)).toEqual([fred])
  })

  it('moves whole awards to a second row when they do not fit', () => {
    const more = [...fred, 'Ontario Explorer', 'Paris-Brest-Paris']
    const rows = awardRows(more)
    expect(rows).toHaveLength(2)
    expect(rows.flat()).toEqual(more)
  })

  it('is empty with no awards', () => {
    expect(awardRows([])).toEqual([])
  })

  it('puts an award wider than the row on a row of its own', () => {
    expect(awardRows(['A', 'Ontario Explorer', 'B'], 50)).toEqual([
      ['A'],
      ['Ontario Explorer'],
      ['B'],
    ])
  })
})

describe('postcardSpacing', () => {
  it("uses the board's gaps for a one-line name and one row of awards", () => {
    expect(postcardSpacing(1, 1)).toEqual({ headline: 36, map: 36, footer: 56, awards: 40 })
    expect(postcardSpacing(1, 0)).toEqual(postcardSpacing(1, 1))
  })

  // The awards label and each further row or name line take their height from
  // the gaps: measured on rendered cards, these keep the last awards row 16 px
  // or more above the club's address without the renderer squeezing anything.
  it('gives up 20 px of gaps for a second row of awards', () => {
    expect(postcardSpacing(1, 2)).toEqual({ headline: 32, map: 32, footer: 48, awards: 24 })
  })

  it('tightens the gaps under a wrapped name, more so with awards below', () => {
    expect(postcardSpacing(2, 0)).toEqual({ headline: 24, map: 24, footer: 40, awards: 40 })
    expect(postcardSpacing(2, 1)).toEqual({ headline: 20, map: 20, footer: 32, awards: 28 })
    expect(postcardSpacing(2, 2)).toEqual({ headline: 8, map: 16, footer: 28, awards: 20 })
  })

  it('never gives a taller card more room than a shorter one', () => {
    const total = (n: number, a: number) =>
      Object.values(postcardSpacing(n, a)).reduce((sum, v) => sum + v, 0)
    expect(total(1, 2)).toBeLessThan(total(1, 1))
    expect(total(2, 1)).toBeLessThan(total(1, 1))
    expect(total(2, 2)).toBeLessThan(total(2, 1))
  })
})

describe('scalePath', () => {
  it('scales every coordinate, negative ones included', () => {
    expect(scalePath('M72.0,197.7 L-3.3,0.5Z M1,2 L3,4Z', 2)).toBe('M144,395.4 L-6.6,1Z M2,4 L6,8Z')
  })
})

describe('postcardFileName', () => {
  it('names the file after the rider and season', () => {
    expect(postcardFileName('fred-chagnon', 2026)).toBe('fred-chagnon-2026-season.png')
  })
})

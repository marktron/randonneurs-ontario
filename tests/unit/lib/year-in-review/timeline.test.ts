import { describe, expect, it } from 'vitest'
import { classOf } from '@/lib/year-in-review/summary'
import {
  buildTimeline,
  TIMELINE_MIN_PLOT_HEIGHT,
  TIMELINE_PLOT_HEIGHT,
  type TimelineRide,
} from '@/lib/year-in-review/timeline'

function ride(date: string, km: number, extra: Partial<TimelineRide> = {}): TimelineRide {
  return {
    date,
    name: `Ride ${date}`,
    distanceKm: km,
    cls: classOf(km, 'brevet'),
    devilWeek: false,
    ...extra,
  }
}

function build(rides: TimelineRide[], opts: { devilWeekCompleted?: boolean; year?: number } = {}) {
  const longest = rides.reduce((a, b) => (b.distanceKm > a.distanceKm ? b : a))
  return buildTimeline({
    rides,
    year: opts.year ?? 2026,
    longest,
    devilWeekCompleted: opts.devilWeekCompleted ?? false,
  })
}

const DEVIL_WEEK = [
  ride('2026-06-15', 600, { devilWeek: true, name: 'DW 600' }),
  ride('2026-06-18', 400, { devilWeek: true, name: 'DW 400' }),
  ride('2026-06-20', 300, { devilWeek: true, name: 'DW 300' }),
  ride('2026-06-21', 200, { devilWeek: true, name: 'DW 200' }),
]

describe('buildTimeline', () => {
  it('always runs January to December, even for one ride in July', () => {
    const model = build([ride('2026-07-04', 200)])
    expect(model.months.map((m) => m.label)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ])
    expect(model.months[0].x).toBe(60)
  })

  it('draws one bar per ride, coloured by class, in ride order', () => {
    const rides = [ride('2026-04-11', 80), ride('2026-05-02', 300), ride('2026-09-05', 1000)]
    expect(build(rides).bars.map((b) => b.cls)).toEqual(['pop', '300', '1000'])
  })

  it("tops the axis at the rider's own longest ride with two or three round gridlines", () => {
    const short = build([ride('2026-05-01', 200), ride('2026-06-01', 300)])
    expect(short.gridlines.map((g) => g.label)).toEqual(['300 km', '200', '100', ''])
    const long = build([ride('2026-05-01', 200), ride('2026-09-05', 1000)])
    expect(long.gridlines.map((g) => g.label)).toEqual(['1000 km', '500', ''])
    // The top gridline sits at the top of the plot whatever the scale.
    expect(short.gridlines[0].y).toBe(26)
    expect(long.gridlines[0].y).toBe(26)
  })

  it('stops the axis at 1200 km and draws a longer ride at that height', () => {
    const exact = build([ride('2026-05-01', 200), ride('2026-09-05', 1200)])
    expect(exact.gridlines.map((g) => g.label)).toEqual(['1200 km', '600', ''])
    const over = build([
      ride('2026-05-01', 200),
      ride('2026-08-04', 2000),
      ride('2026-09-05', 1200),
    ])
    expect(over.gridlines.map((g) => g.label)).toEqual(['1200+ km', '600', ''])
    const [short, longest, twelve] = over.bars
    expect(longest.y).toBe(over.gridlines[0].y)
    expect(longest.height).toBe(twelve.height)
    // The 200 keeps a sixth of the plot, not a tenth.
    expect(short.height / twelve.height).toBeCloseTo(1 / 6, 1)
    // The real distance stays in the bar's title.
    expect(longest.title).toContain('2000 km')
  })

  it('makes the longest bar reach the top line', () => {
    const model = build([ride('2026-05-01', 200), ride('2026-06-01', 300)])
    expect(model.bars[1].y).toBe(26)
    expect(model.bars[1].height).toBe(66)
  })

  it('uses 6px bars when no two rides are on neighbouring days', () => {
    expect(build([ride('2026-05-01', 200), ride('2026-05-08', 200)]).barWidth).toBe(6)
  })

  it('narrows bars to 4px when two rides are on neighbouring days', () => {
    expect(build([ride('2026-05-01', 200), ride('2026-05-02', 200)]).barWidth).toBe(4)
  })

  it('ignores two rides on the same day when choosing the bar width', () => {
    expect(build([ride('2026-05-01', 200), ride('2026-05-01', 300)]).barWidth).toBe(6)
  })

  it('drops the "DW: " from a Devil Week ride in its bar title and label', () => {
    const longest = ride('2026-06-15', 600, { name: 'DW: Great Grimsby Gambit', devilWeek: true })
    const model = build([ride('2026-05-01', 200), longest])
    expect(model.bars[1].title).toBe('Great Grimsby Gambit, Jun 15, 600 km')
    expect(model.annotations[0].text).toBe('Great Grimsby Gambit')
  })

  it('always labels the longest ride above its bar', () => {
    const rides = [ride('2026-05-01', 200), ride('2026-09-05', 1000, { name: 'Griddlecake' })]
    const model = build(rides)
    expect(model.annotations).toHaveLength(1)
    expect(model.annotations[0]).toMatchObject({ kind: 'longest', text: 'Griddlecake', y: 18 })
  })

  it('keeps the longest-ride label inside the plot near the year ends', () => {
    const name = 'A very long ride name in early January'
    const model = build([ride('2026-01-01', 300, { name })])
    const half = (name.length * 6.6) / 2
    expect(model.annotations[0].x - half).toBeGreaterThanOrEqual(60 - 0.05)
  })

  it('brackets Devil Week when the rider completed it', () => {
    const model = build([ride('2026-09-05', 1000), ...DEVIL_WEEK], { devilWeekCompleted: true })
    const dw = model.annotations.find((a) => a.kind === 'devil-week')
    expect(dw?.text).toBe('Devil Week')
    expect(dw?.bracket).toMatch(/^M[\d.]+,[\d.]+ L/)
  })

  it('does not bracket Devil Week rides when the rider did not complete it', () => {
    const model = build([ride('2026-09-05', 1000), ...DEVIL_WEEK.slice(0, 2)], {
      devilWeekCompleted: false,
    })
    expect(model.annotations.map((a) => a.kind)).toEqual(['longest'])
  })

  it('stacks the longest-ride label above Devil Week when the longest ride is in it', () => {
    const model = build(DEVIL_WEEK, { devilWeekCompleted: true })
    const [longest, dw] = model.annotations
    expect(longest.kind).toBe('longest')
    expect(dw.kind).toBe('devil-week')
    // The ride's name sits wholly above the Devil Week label (12px tall text).
    expect(longest.y).toBeLessThanOrEqual(dw.y - 12)
    // The drawing grows upward so the stacked label is not cut off.
    expect(model.top).toBeLessThanOrEqual(longest.y - 12)
    expect(model.top).toBeLessThan(0)
  })

  it('never has more than three annotations', () => {
    const model = build([ride('2026-09-05', 1000), ...DEVIL_WEEK], { devilWeekCompleted: true })
    expect(model.annotations.length).toBeLessThanOrEqual(3)
  })

  it('places dates by day of the year, using 366 days in a leap year', () => {
    const plain = build([ride('2026-12-31', 200)], { year: 2026 })
    const leap = build([ride('2028-12-31', 200)], { year: 2028 })
    // The last day's bar centre is half a day from the right end in both years.
    const centre = (m: typeof plain) => m.bars[0].x + m.barWidth / 2
    expect(716 - centre(plain)).toBeCloseTo((0.5 / 365) * 656, 1)
    expect(716 - centre(leap)).toBeCloseTo((0.5 / 366) * 656, 1)
  })

  it('names the chart and says what is labelled', () => {
    const model = build([ride('2026-09-05', 1000), ...DEVIL_WEEK], { devilWeekCompleted: true })
    expect(model.label).toBe(
      'Every 2026 ride by date, January to December. Bar height and colour show distance. Devil Week and the longest ride are labelled.'
    )
  })

  it('stretches the plot by the extra height and leaves its top where it was', () => {
    const rides = [ride('2026-05-02', 200), ride('2026-09-26', 300)]
    const longest = rides[1]
    const args = { rides, year: 2026, longest, devilWeekCompleted: false }
    const plain = buildTimeline(args)
    const tall = buildTimeline({ ...args, extraHeight: 50 })
    expect(tall.height).toBe(plain.height + 50)
    expect(tall.plot.yTop).toBe(plain.plot.yTop)
    expect(tall.plot.yBottom).toBe(plain.plot.yBottom + 50)
    // The longest bar still reaches the top gridline and is 50 taller.
    expect(tall.bars[1].y).toBe(plain.bars[1].y)
    expect(tall.bars[1].height).toBe(plain.bars[1].height + 50)
    // Its label stays above the bar.
    expect(tall.annotations[0].y).toBe(plain.annotations[0].y)
  })

  it('shortens the plot for a negative extra height, but never below its minimum', () => {
    const rides = [ride('2026-05-02', 200), ride('2026-09-26', 400)]
    const args = { rides, year: 2026, longest: rides[1], devilWeekCompleted: false }
    const plain = buildTimeline(args)
    const short = buildTimeline({ ...args, extraHeight: -20 })
    expect(short.plot.yBottom - short.plot.yTop).toBe(TIMELINE_PLOT_HEIGHT - 20)
    expect(short.height).toBe(plain.height - 20)
    // The longest bar still spans the whole plot.
    expect(short.bars[1].height).toBeCloseTo(short.plot.yBottom - short.plot.yTop, 1)
    const floor = buildTimeline({ ...args, extraHeight: -1000 })
    expect(floor.plot.yBottom - floor.plot.yTop).toBe(TIMELINE_MIN_PLOT_HEIGHT)
    expect(floor.bars.every((b) => b.height > 0)).toBe(true)
  })
})

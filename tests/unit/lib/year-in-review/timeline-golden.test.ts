/**
 * Golden comparison: the timeline and the list route outlines for both
 * reference riders against fresh output of
 * docs/plans/year-in-review-reference/generate.py, saved in
 * tests/fixtures/year-in-review-generated/. How to refresh them is in
 * docs/year-in-review.md ("Tests").
 *
 * The sheet's restyle departs from generate.py on purpose, so these are no
 * longer compared: bar widths (bars are compared by their centre instead),
 * the ends of the Devil Week bracket (they sit on the outer edges of the
 * wider bars; its height and centre are still compared), where the gridline
 * labels are drawn (now inside the plot, a renderer choice; the label text
 * and gridline heights are still compared), and the "DW: " at the start of
 * Devil Week ride names and the distance at the end of a name, in bar titles
 * and the longest ride's label (both dropped by `rideDisplayName`; the
 * reference text is compared with them removed).
 */
import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { REFERENCE_INK } from '@/tests/fixtures/year-in-review-reference'
import { buildRouteGlyph } from '@/lib/year-in-review/glyph'
import { longestRide } from '@/lib/year-in-review/summary'
import { buildTimeline } from '@/lib/year-in-review/timeline'
import { fixtureSeasonReview, type FixtureRiderSlug } from '@/tests/fixtures/year-in-review'

const GENERATED = path.resolve(__dirname, '../../../fixtures/year-in-review-generated')
const read = (file: string) => readFileSync(path.join(GENERATED, file), 'utf8')

const attr = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? ''
const unescape = (s: string) =>
  s
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

function parseTimeline(svg: string) {
  const all = (re: RegExp) => [...svg.matchAll(re)]
  const lines = all(/<line [^>]*>/g).map((m) => m[0])
  return {
    gridlines: lines.filter((l) => attr(l, 'x1') === '60').map((l) => Number(attr(l, 'y1'))),
    gridLabels: all(/<text [^>]*text-anchor="end"[^>]*>([^<]*)</g).map((m) => ({
      y: Number(attr(m[0], 'y')),
      label: m[1],
    })),
    ticks: lines.filter((l) => attr(l, 'x1') !== '60').map((l) => Number(attr(l, 'x1'))),
    months: all(/<text [^>]*letter-spacing[^>]*>([^<]*)</g).map((m) => ({
      x: Number(attr(m[0], 'x')),
      label: m[1],
    })),
    bars: all(/<rect ([^>]*)><title>([^<]*)<\/title>/g).map((m) => ({
      x: Number(attr(m[0], 'x')),
      y: Number(attr(m[0], 'y')),
      width: Number(attr(m[0], 'width')),
      height: Number(attr(m[0], 'height')),
      fill: attr(m[0], 'fill'),
      title: unescape(m[2]),
    })),
    brackets: all(/<path [^>]*>/g).map((m) => attr(m[0], 'd')),
    annotations: all(/<text [^>]*font-weight="500"[^>]*>([^<]*)</g).map((m) => ({
      text: unescape(m[1]),
      x: Number(attr(m[0], 'x')),
      y: Number(attr(m[0], 'y')),
    })),
  }
}

function timelineFor(slug: FixtureRiderSlug) {
  const review = fixtureSeasonReview(slug)
  return buildTimeline({
    rides: review.rides,
    year: review.year,
    longest: longestRide(review.rides)!,
    devilWeekCompleted: review.awards.includes('Completed Devil Week'),
  })
}

describe.each<FixtureRiderSlug>(['fred-chagnon', 'tiago-varella-cid'])(
  'timeline against generate.py for %s',
  (slug) => {
    const model = timelineFor(slug)
    const ref = parseTimeline(read(`${slug}.timeline.svg`))

    it('has the same gridlines and labels', () => {
      expect(model.gridlines.map((g) => g.y)).toEqual(ref.gridlines)
      expect(model.gridlines.filter((g) => g.label).map((g) => g.label)).toEqual(
        ref.gridLabels.map((g) => g.label)
      )
    })

    it('has the same month ticks and labels', () => {
      expect(model.months.map((m) => m.x)).toEqual(ref.ticks)
      expect(model.months.map((m) => ({ x: m.labelX, label: m.label }))).toEqual(ref.months)
    })

    it('has the same bars', () => {
      const centre = (x: number, width: number) => Number((x + width / 2).toFixed(1))
      const mine = model.bars.map((b) => ({
        centre: centre(b.x, model.barWidth),
        y: b.y,
        height: b.height,
        fill: REFERENCE_INK[b.cls],
        title: b.title,
      }))
      const theirs = ref.bars.map((b) => ({
        centre: centre(b.x, b.width),
        y: b.y,
        height: b.height,
        fill: b.fill,
        title: b.title.replace(/^DW: /, '').replace(/ \d{3,4}(?=, )/, ''),
      }))
      // Both sides round x to 0.1, so a centre can differ by one rounding step.
      mine.forEach((m, i) => {
        expect(Math.abs(m.centre - theirs[i].centre)).toBeLessThanOrEqual(0.1 + 1e-9)
        expect({ ...m, centre: 0 }).toEqual({ ...theirs[i], centre: 0 })
      })
      expect(mine).toHaveLength(theirs.length)
    })

    it('has the same annotations', () => {
      expect(model.annotations.map((a) => ({ text: a.text, x: a.x, y: a.y }))).toEqual(
        ref.annotations.map((a) => ({ ...a, text: a.text.replace(/ \d{3,4}$/, '') }))
      )
      // A bracket is "M xa,y+3 L xa,y L xb,y L xb,y+3": compare its heights and centre.
      const shape = (d: string) => {
        const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [
          Number(m[1]),
          Number(m[2]),
        ])
        return { ys: pts.map((p) => p[1]), centre: (pts[0][0] + pts[3][0]) / 2 }
      }
      const mine = model.annotations.flatMap((a) => (a.bracket ? [shape(a.bracket)] : []))
      const theirs = ref.brackets.map(shape)
      expect(mine.map((b) => b.ys)).toEqual(theirs.map((b) => b.ys))
      mine.forEach((b, i) =>
        expect(Math.abs(b.centre - theirs[i].centre)).toBeLessThanOrEqual(0.1 + 1e-9)
      )
      expect(model.top).toBe(0)
    })
  }
)

describe.each<FixtureRiderSlug>(['fred-chagnon', 'tiago-varella-cid'])(
  'route outlines against generate.py for %s',
  (slug) => {
    const review = fixtureSeasonReview(slug)
    // The first glyph in the file is the overview's (44 x 36), then one per list row (44 x 34).
    const [overview, ...rows] = read(`${slug}.glyphs.html`).trim().split('\n')

    const drawn = (svg: string) => ({
      paths: [...svg.matchAll(/<path [^>]*>/g)].map((m) => ({
        d: attr(m[0], 'd'),
        stroke: attr(m[0], 'stroke'),
      })),
      circle: svg.match(/<circle [^>]*>/)?.[0] ?? null,
    })

    function mine(ride: (typeof review.rides)[number], w: number, h: number) {
      const g = buildRouteGlyph(ride, w, h)
      if (g.kind === 'route') {
        return {
          paths: g.paths.map((d) => ({ d, stroke: REFERENCE_INK[g.cls] })),
          start: g.start,
        }
      }
      if (g.kind === 'fleche') {
        return { paths: [g.shaft, g.head].map((d) => ({ d, stroke: '#6a7282' })), start: null }
      }
      throw new Error('No placeholder is expected in the fixtures')
    }

    function theirs(svg: string) {
      const { paths, circle } = drawn(svg)
      return {
        paths,
        start: circle ? { x: Number(attr(circle, 'cx')), y: Number(attr(circle, 'cy')) } : null,
      }
    }

    it('draws every list row the same', () => {
      expect(rows).toHaveLength(review.rides.length)
      review.rides.forEach((ride, i) => {
        expect(mine(ride, 44, 34)).toEqual(theirs(rows[i]))
      })
    })

    it('draws the longest ride in the overview the same', () => {
      expect(mine(longestRide(review.rides)!, 44, 36)).toEqual(theirs(overview))
    })
  }
)

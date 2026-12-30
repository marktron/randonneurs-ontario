import { LEGEND_CLASSES } from '@/lib/year-in-review/colours'
import { describe, expect, it } from 'vitest'
import type { LatLng } from '@/lib/route-geometry'
import {
  buildSeasonMap,
  DEFAULT_BOUNDS,
  fixed,
  PAGE_MAP_OPTIONS,
  POSTCARD_MAP_OPTIONS,
  type SeasonMapModel,
} from '@/lib/year-in-review/map'
import type { DistanceClass, ReviewRide } from '@/lib/year-in-review/types'
import { fixtureRides } from '@/tests/fixtures/year-in-review'

const KX = Math.cos(43.3 * (Math.PI / 180))

let nextId = 0
function ride(partial: Partial<ReviewRide> = {}): ReviewRide {
  nextId++
  const line = partial.line === undefined ? null : partial.line
  return {
    resultId: `result-${nextId}`,
    date: '2026-06-01',
    name: `Ride ${nextId}`,
    eventType: 'brevet',
    distanceKm: 200,
    minutes: 600,
    cls: '200',
    startTown: null,
    teamName: null,
    devilWeek: false,
    club: null,
    routeId: `route-${nextId}`,
    start: line ? line[0][0] : null,
    ...partial,
    line,
  }
}

const p = (lng: number, lat: number): LatLng => ({ lat, lng })

/** A closed loop around a box, starting at its south-west corner. */
function loop(lng0: number, lat0: number, lng1: number, lat1: number): LatLng[][] {
  return [[p(lng0, lat0), p(lng1, lat0), p(lng1, lat1), p(lng0, lat1), p(lng0, lat0)]]
}

/** Every number in an SVG path, as [x, y] pairs. */
function points(d: string): Array<[number, number]> {
  const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
  const out: Array<[number, number]> = []
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]])
  return out
}

function routeExtent(model: SeasonMapModel) {
  const pts = model.routes.flatMap((r) => points(r.d))
  return {
    minX: Math.min(...pts.map((q) => q[0])),
    maxX: Math.max(...pts.map((q) => q[0])),
    minY: Math.min(...pts.map((q) => q[1])),
    maxY: Math.max(...pts.map((q) => q[1])),
  }
}

/** A tight zigzag of route around a start, so every label spot near it is crowded. */
function crowded(lng: number, lat: number): LatLng[][] {
  const seg: LatLng[] = []
  for (let i = 0; i <= 20; i++) {
    const y = lat - 0.05 + i * 0.005
    const xs = [lng - 0.08, lng + 0.08]
    if (i % 2) xs.reverse()
    seg.push(p(xs[0], y), p(xs[1], y))
  }
  return [seg]
}

// Inland near Kitchener and Guelph: no lake falls in these frames.
const INLAND = { lng: -80.5, lat: 43.5 }

/**
 * The box a page-size (11px) town label takes up, from the same estimate the
 * map uses: 6 units a character, 2 units of air each side, cap height above
 * the baseline and a little below.
 */
function townLabelBox(t: SeasonMapModel['townLabels'][number]) {
  const tw = t.text.length * 6
  const x0 = t.anchor === 'start' ? t.x - 2 : t.anchor === 'end' ? t.x - tw - 2 : t.x - tw / 2
  return { x0, x1: x0 + (t.anchor === 'middle' ? tw : tw + 4), y0: t.y - 11, y1: t.y + 2 }
}

/** How far a dot's centre is from a box (0 inside it). */
function dotDistance(box: ReturnType<typeof townLabelBox>, dot: { x: number; y: number }) {
  const dx = Math.max(box.x0 - dot.x, 0, dot.x - box.x1)
  const dy = Math.max(box.y0 - dot.y, 0, dot.y - box.y1)
  return Math.hypot(dx, dy)
}

/** Route length inside a box, measured on the drawn paths. */
function routeUnder(model: SeasonMapModel, box: ReturnType<typeof townLabelBox>) {
  let total = 0
  for (const r of model.routes) {
    const pts = points(r.d)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      // Sample each segment finely; plenty for straight test routes.
      const len = Math.hypot(bx - ax, by - ay)
      const n = Math.max(1, Math.ceil(len * 4))
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n
        const x = ax + (bx - ax) * t
        const y = ay + (by - ay) * t
        if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) total += len / n
      }
    }
  }
  return total
}

describe('buildSeasonMap: frame', () => {
  it('fits a wide season to the width, leaving the padding at each side, centred vertically', () => {
    const model = buildSeasonMap([ride({ line: loop(-81, 43.4, -80, 43.6) })])
    const e = routeExtent(model)
    expect(e.minX).toBe(16)
    expect(e.maxX).toBe(460)
    expect(e.minY + e.maxY).toBeCloseTo(288, 0)
    expect(e.minY).toBeGreaterThan(16)
    expect(model.bounds).toEqual({ minLng: -81, minLat: 43.4, maxLng: -80, maxLat: 43.6 })
  })

  it('fits a tall season to the height with the postcard padding', () => {
    const model = buildSeasonMap(
      [ride({ line: loop(-80.6, 43.2, -80.4, 43.8) })],
      POSTCARD_MAP_OPTIONS
    )
    const e = routeExtent(model)
    expect(e.minY).toBe(18)
    expect(e.maxY).toBe(232)
    expect(e.minX + e.maxX).toBeCloseTo(468, 0)
    expect(model.width).toBe(468)
    expect(model.height).toBe(250)
  })

  it('scales longitude by cos(43.3) so a square in kilometres draws square', () => {
    const side = 0.2
    const model = buildSeasonMap([
      ride({ line: loop(INLAND.lng, INLAND.lat, INLAND.lng + side / KX, INLAND.lat + side) }),
    ])
    const e = routeExtent(model)
    expect(e.maxX - e.minX).toBeCloseTo(e.maxY - e.minY, 0)
    expect(e.maxY - e.minY).toBe(256)
  })
})

describe('buildSeasonMap: routes', () => {
  it('draws the longest ride first so it sits underneath, keeping ride order on ties', () => {
    const a = ride({ distanceKm: 200, cls: '200', line: loop(-80.6, 43.4, -80.5, 43.5) })
    const b = ride({ distanceKm: 1000, cls: '1000', line: loop(-80.5, 43.4, -80.4, 43.5) })
    const c = ride({ distanceKm: 400, cls: '400', line: loop(-80.4, 43.4, -80.3, 43.5) })
    const d = ride({ distanceKm: 200, cls: '200', line: loop(-80.3, 43.4, -80.2, 43.5) })
    const model = buildSeasonMap([a, b, c, d])
    expect(model.routes.map((r) => r.cls)).toEqual(['1000', '400', '200', '200'])
    // a before d: both 200 km, a was ridden first.
    expect(points(model.routes[2].d)[0][0]).toBeLessThan(points(model.routes[3].d)[0][0])
  })

  it('draws every class at one width and scales it for the postcard', () => {
    const rides = [
      ride({ distanceKm: 1000, cls: '1000', line: loop(-80.6, 43.4, -80.5, 43.5) }),
      ride({ distanceKm: 300, cls: '300', line: loop(-80.5, 43.4, -80.4, 43.5) }),
    ]
    expect(buildSeasonMap(rides).routes.map((r) => r.strokeWidth)).toEqual([1.3, 1.3])
    expect(buildSeasonMap(rides, POSTCARD_MAP_OPTIONS).routes.map((r) => r.strokeWidth)).toEqual([
      1.76, 1.76,
    ])
  })

  it('draws a route ridden twice once, and every leg of a collection', () => {
    const line = loop(-80.6, 43.4, -80.4, 43.6)
    const twice = [ride({ routeId: 'r1', line }), ride({ routeId: 'r1', line })]
    expect(buildSeasonMap(twice).routes).toHaveLength(1)

    const legs = [
      [p(-80.6, 43.4), p(-80.5, 43.5)],
      [p(-80.5, 43.5), p(-80.4, 43.6)],
      [p(-80.4, 43.6), p(-80.6, 43.4)],
    ]
    expect(
      buildSeasonMap([ride({ cls: '1000', distanceKm: 1000, line: legs })]).routes
    ).toHaveLength(3)
  })
})

describe('buildSeasonMap: starts and town labels', () => {
  it('draws one dot per distinct start, merging starts within 6 km', () => {
    const rides = [
      ride({ startTown: 'Guelph', line: loop(-80.25, 43.55, -80.1, 43.65) }),
      // About 1 km away: the same start.
      ride({ startTown: 'Guelph', line: loop(-80.24, 43.555, -80.0, 43.7) }),
      // About 20 km away: a new start.
      ride({ startTown: 'Cambridge', line: loop(-80.31, 43.36, -80.2, 43.45) }),
    ]
    const model = buildSeasonMap(rides)
    expect(model.dots).toHaveLength(2)
  })

  it("puts the dot at the ride's own start when it differs from the route's first point", () => {
    const line = loop(-80.6, 43.4, -80.2, 43.6)
    const model = buildSeasonMap([ride({ line, start: p(-80.2, 43.6) })])
    const e = routeExtent(model)
    expect(model.dots).toEqual([{ x: e.maxX, y: e.minY }])
  })

  it('names each town once even when it has two distinct starts, and leaves unnamed starts bare', () => {
    const rides = [
      ride({ startTown: 'Kitchener', line: loop(-80.6, 43.4, -80.5, 43.45) }),
      ride({ startTown: 'Kitchener', line: loop(-80.2, 43.7, -80.1, 43.75) }),
      ride({ startTown: null, line: loop(-80.6, 43.7, -80.55, 43.75) }),
    ]
    const model = buildSeasonMap(rides)
    expect(model.dots).toHaveLength(3)
    expect(model.townLabels.map((t) => t.text)).toEqual(['Kitchener'])
  })

  it('moves a label off the side where a route runs through the start', () => {
    // The start sits on the middle of the loop's top edge, so the right and
    // left spots both lie on the route and the spot above is off the map.
    const start = p(-80.5, 43.6)
    const line = [[start, p(-80.2, 43.6), p(-80.2, 43.3), p(-80.8, 43.3), p(-80.8, 43.6), start]]
    const model = buildSeasonMap([ride({ startTown: 'Waterloo', line })])
    const [dot] = model.dots
    const [label] = model.townLabels
    expect(label.anchor).toBe('middle')
    expect(label.x).toBe(dot.x)
    expect(label.y).toBeGreaterThan(dot.y)
  })

  it('names at most five towns on the postcard, the most-used first', () => {
    const towns = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    const rides: ReviewRide[] = []
    // Ridden least-used first, so ride order and use order differ.
    ;[...towns].reverse().forEach((town) => {
      const i = towns.indexOf(town)
      const lng = -80.9 + (i % 4) * 0.25
      const lat = 43.35 + Math.floor(i / 4) * 0.3
      // A straight out and back south of the start leaves the side spots clear.
      const line = [[p(lng, lat), p(lng, lat - 0.08), p(lng, lat)]]
      // Town A is ridden 7 times, B 6 times and so on.
      for (let n = 0; n < towns.length - i; n++)
        rides.push(ride({ startTown: town, routeId: town, line }))
    })
    const postcard = buildSeasonMap(rides, POSTCARD_MAP_OPTIONS)
    expect(postcard.water).toEqual([])
    expect(postcard.dots).toHaveLength(7)
    expect(postcard.townLabels.map((t) => t.text)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(buildSeasonMap(rides, PAGE_MAP_OPTIONS).townLabels).toHaveLength(7)
  })

  it('ranks starts by drawn rides only', () => {
    // A straight out and back south of each start leaves the side spots clear.
    const at = (town: string, lng: number, lat: number) =>
      ride({
        startTown: town,
        routeId: town,
        line: [[p(lng, lat), p(lng, lat - 0.08), p(lng, lat)]],
      })
    const rides = [
      at('Ayr', -80.8, 43.4),
      at('Ayr', -80.8, 43.4),
      at('Baden', -80.2, 43.4),
      at('Conestogo', -80.5, 43.7),
      // Three more Conestogo rides with no stored geometry would make it the most used if counted.
      ...[1, 2, 3].map(() => ride({ startTown: 'Conestogo' })),
    ]
    const model = buildSeasonMap(rides, { ...PAGE_MAP_OPTIONS, maxLabels: 2 })
    expect(model.townLabels.map((t) => t.text)).toEqual(['Ayr', 'Baden'])
  })

  it('keeps the first spot, right of the dot, on a sparse map', () => {
    const start = p(INLAND.lng, INLAND.lat)
    const model = buildSeasonMap([
      ride({ startTown: 'Elmira', line: [[start, p(INLAND.lng, INLAND.lat - 0.3), start]] }),
    ])
    const [dot] = model.dots
    expect(model.townLabels).toEqual([
      { text: 'Elmira', x: dot.x + 7, y: dot.y + 4, anchor: 'start', halo: 'land', leader: null },
    ])
  })

  it('draws a leader from the dot to a label that sits a step away', () => {
    const model = buildSeasonMap(fixtureRides('fred-chagnon'), PAGE_MAP_OPTIONS)
    const led = model.townLabels.filter((t) => t.leader)
    expect(led.length).toBeGreaterThan(0)
    for (const t of led) {
      const { x1, y1, x2, y2 } = t.leader!
      // Starts on a dot. The outer ring is one step out; a label with no
      // room there sits at most 32 units further out (a diagonal is longer).
      expect(model.dots.some((d) => Math.hypot(d.x - x1, d.y - y1) < 0.2)).toBe(true)
      const length = Math.hypot(x2 - x1, y2 - y1)
      expect(length).toBeGreaterThan(6)
      expect(length).toBeLessThan(56)
    }
  })

  it('moves a label to a diagonal when routes cross every side of the dot', () => {
    // Routes run through the start east-west and north-south, so the right,
    // left, above and below spots all sit on a route. The diagonals are clear.
    const start = p(INLAND.lng, INLAND.lat)
    const line = [
      [p(INLAND.lng - 0.3, INLAND.lat), p(INLAND.lng + 0.3, INLAND.lat)],
      [p(INLAND.lng, INLAND.lat - 0.2), p(INLAND.lng, INLAND.lat + 0.2)],
    ]
    const model = buildSeasonMap([ride({ startTown: 'Breslau', line, start })])
    const [dot] = model.dots
    const [label] = model.townLabels
    expect(label.text).toBe('Breslau')
    // Up and to the right: the first diagonal.
    expect(label.anchor).toBe('start')
    expect(label.x).toBeGreaterThan(dot.x)
    expect(label.y).toBeLessThan(dot.y)
    expect(routeUnder(model, townLabelBox(label))).toBe(0)
  })

  it("does not cover another start's dot when a free spot exists", () => {
    // Ayton's routes leave west, north and south, so its only uncrossed
    // cardinal spot is the right one, which would cover Bruce's dot.
    const ayton = p(-80.6, 43.5)
    const bruce = p(-80.5, 43.5)
    const aytonLine = [
      [ayton, p(-80.7, 43.5)],
      [p(-80.6, 43.58), p(-80.6, 43.42)],
    ]
    const rides = [
      ride({ startTown: 'Ayton', routeId: 'a', line: aytonLine, start: ayton }),
      ride({ startTown: 'Ayton', routeId: 'a', line: aytonLine, start: ayton }),
      ride({ startTown: 'Bruce', line: [[bruce, p(-80.5, 43.42), bruce]] }),
      // Far to the south: widens the frame so the two starts sit close together.
      ride({ line: [[p(-81.5, 43.0), p(-79.5, 43.0)]] }),
    ]
    const model = buildSeasonMap(rides)
    expect(model.dots).toHaveLength(3)
    const label = model.townLabels.find((t) => t.text === 'Ayton')!
    expect(label).toBeDefined()
    expect(dotDistance(townLabelBox(label), model.dots[1])).toBeGreaterThan(3)
    for (const dot of model.dots)
      for (const t of model.townLabels) expect(dotDistance(townLabelBox(t), dot)).toBeGreaterThan(3)
  })

  it('leaves a start unnamed when every spot around it is buried in route, and keeps its dot', () => {
    const rides = [
      ride({
        startTown: 'Tangle',
        line: crowded(INLAND.lng, INLAND.lat),
        start: p(INLAND.lng, INLAND.lat),
      }),
      ride({ startTown: 'Clear', line: [[p(-80.0, 43.8), p(-80.0, 43.7), p(-80.0, 43.8)]] }),
    ]
    for (const options of [PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS]) {
      const model = buildSeasonMap(rides, options)
      expect(model.dots).toHaveLength(2)
      expect(model.townLabels.map((t) => t.text)).toEqual(['Clear'])
    }
  })

  describe('a start with no room beside its dot', () => {
    // A small knot of route around the start: every spot beside the dot has
    // route under it, and there is open ground a little further out.
    const knot: LatLng[][] = [[]]
    for (let i = 0; i <= 8; i++) {
      const y = INLAND.lat - 0.02 + i * 0.005
      const xs = [INLAND.lng - 0.03, INLAND.lng + 0.03]
      if (i % 2) xs.reverse()
      knot[0].push(p(xs[0], y), p(xs[1], y))
    }
    const busy = (id: number) =>
      ride({
        resultId: `knot-${id}`,
        routeId: 'knot',
        startTown: 'Tangle',
        line: knot,
        start: p(INLAND.lng, INLAND.lat),
      })
    const other = ride({
      startTown: 'Clear',
      line: [[p(-80.0, 43.8), p(-80.0, 43.7), p(-80.0, 43.8)]],
    })

    it('names it further out on a leader, clear of the routes, when it was used twice', () => {
      const model = buildSeasonMap([busy(1), busy(2), other])
      const label = model.townLabels.find((t) => t.text === 'Tangle')!
      expect(label).toBeDefined()
      expect(label.leader).not.toBeNull()
      const [dot] = model.dots
      expect(Math.hypot(label.leader!.x1 - dot.x, label.leader!.y1 - dot.y)).toBeLessThan(0.2)
      expect(routeUnder(model, townLabelBox(label))).toBe(0)
      for (const d of model.dots) expect(dotDistance(townLabelBox(label), d)).toBeGreaterThan(3)
    })

    it('names the most-used start first, so a label limit never drops it', () => {
      const model = buildSeasonMap([other, busy(1), busy(2)], { maxLabels: 1 })
      expect(model.townLabels.map((t) => t.text)).toEqual(['Tangle'])
    })

    it('never gives a one-off start a leader that long', () => {
      const model = buildSeasonMap([busy(1), other])
      const label = model.townLabels.find((t) => t.text === 'Tangle')
      // Beside its dot or not at all.
      if (label?.leader) {
        const { x1, y1, x2, y2 } = label.leader
        expect(Math.hypot(x2 - x1, y2 - y1)).toBeLessThan(20)
      }
    })
  })

  it('keeps a gap between a lake name and a town label', () => {
    // On Tiago's postcard "Toronto" sat on the line above "Lake Ontario".
    const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
    let pairs = 0
    for (const slug of ['fred-chagnon', 'tiago-varella-cid'] as const)
      for (const options of [PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS]) {
        const model = buildSeasonMap(fixtureRides(slug), options)
        const k = options.labelSize / 11
        for (const t of model.townLabels) {
          const tw = t.text.length * 6 * k
          const x0 =
            t.anchor === 'start' ? t.x - 2 : t.anchor === 'end' ? t.x - tw - 2 : t.x - tw / 2
          const town = box(
            x0,
            t.y - 11 * k,
            x0 + (t.anchor === 'middle' ? tw : tw + 4),
            t.y + 2 * k
          )
          for (const l of model.lakeLabels) {
            const lw = l.text.length * 7.6
            const lake = box(l.x - lw / 2, l.y - 11, l.x + lw / 2, l.y + 4)
            const dx = Math.max(lake.x0 - town.x1, town.x0 - lake.x1, 0)
            const dy = Math.max(lake.y0 - town.y1, town.y0 - lake.y1, 0)
            // Six units, less the rounding of the drawn positions.
            expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(5.5)
            pairs++
          }
        }
      }
    expect(pairs).toBeGreaterThan(0)
  })

  it("leaves a start unnamed when its only clear spots would read as another town's", () => {
    // On Tiago's postcard Vaughan's dot sits just above two Toronto dots: the
    // spots clear of route put the name beside a Toronto dot. On the taller
    // page map there is room above them.
    const rides = fixtureRides('tiago-varella-cid')
    const postcard = buildSeasonMap(rides, POSTCARD_MAP_OPTIONS)
    expect(postcard.dots).toHaveLength(5)
    expect(postcard.townLabels.map((t) => t.text)).toEqual(['Toronto', 'Chatham'])
    const tall = buildSeasonMap(rides, { ...PAGE_MAP_OPTIONS, height: 400 })
    expect(tall.townLabels.map((t) => t.text)).toEqual(['Toronto', 'Vaughan', 'Chatham'])
  })

  describe('rivers', () => {
    // A loop west of Ottawa: the Ottawa River runs along the top of the frame.
    const ottawa = [ride({ line: loop(-76.4, 45.1, -75.5, 45.6) })]

    it('draws the rivers that cross the frame, and marks the major ones', () => {
      const model = buildSeasonMap(ottawa)
      const names = model.rivers.map((r) => r.name)
      expect(names).toContain('Ottawa River')
      expect(names).toContain('Rideau River')
      expect(model.rivers.find((r) => r.name === 'Ottawa River')!.major).toBe(true)
      expect(model.rivers.find((r) => r.name === 'Rideau River')!.major).toBe(false)
      for (const r of model.rivers) expect(r.d.startsWith('M')).toBe(true)
    })

    it('leaves out rivers nowhere near the frame', () => {
      const names = buildSeasonMap(ottawa).rivers.map((r) => r.name)
      expect(names).not.toContain('Thames River')
      expect(names).not.toContain('St. Clair River')
    })

    it('draws a major river wider on a closer map, within limits', () => {
      const close = buildSeasonMap(ottawa).riverWidth
      const far = buildSeasonMap([
        ...ottawa,
        ride({ line: loop(-83, 42.2, -82.5, 42.5) }),
      ]).riverWidth
      expect(close).toBeGreaterThan(far)
      expect(far).toBeGreaterThanOrEqual(1)
      expect(close).toBeLessThanOrEqual(3)
    })

    it('places town labels as if the rivers were not there', () => {
      // Rivers are background: a label may sit across one, as it may across a lake shore.
      const rides = fixtureRides('fred-chagnon')
      const model = buildSeasonMap(rides)
      expect(model.rivers.length).toBeGreaterThan(0)
      expect(model.townLabels.length).toBeGreaterThan(0)
    })
  })

  it('gives the same map every time for the same rides', () => {
    const rides = fixtureRides('fred-chagnon')
    for (const options of [PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS]) {
      const first = buildSeasonMap(rides, options)
      const again = buildSeasonMap(structuredClone(rides), options)
      expect(again).toEqual(first)
      expect(first.townLabels.length).toBeGreaterThan(0)
    }
  })
})

describe('buildSeasonMap: lakes', () => {
  // A U on land around the west end of Lake Ontario, from Port Hope by
  // Hamilton into New York. The lake fills the middle of the frame.
  const shoreLoop = [[p(-78.2, 43.98), p(-79.95, 43.98), p(-79.95, 43.12), p(-78.2, 43.12)]]

  it('names a visible lake inside its water', () => {
    const model = buildSeasonMap([ride({ line: shoreLoop })])
    expect(model.water.map((w) => w.name)).toContain('Lake Ontario')
    const label = model.lakeLabels.find((l) => l.text === 'Lake Ontario')
    expect(label).toBeDefined()
    // Mid-frame, well away from the shore lines at the top and bottom.
    expect(label!.y).toBeGreaterThan(80)
    expect(label!.y).toBeLessThan(220)
  })

  it('skips a lake name when routes cross all of its water', () => {
    // Back and forth across the lake, inside the same bounding box, so the frame does not change.
    const zigzag: LatLng[] = []
    for (let lat = 43.3; lat <= 43.85; lat += 0.02) zigzag.push(p(-79.8, lat), p(-78.3, lat + 0.01))
    const crossed = buildSeasonMap([ride({ line: [...shoreLoop, zigzag] })])
    const clear = buildSeasonMap([ride({ line: shoreLoop })])
    expect(crossed.bounds).toEqual(clear.bounds)
    expect(crossed.water.map((w) => w.name)).toContain('Lake Ontario')
    expect(crossed.lakeLabels.map((l) => l.text)).not.toContain('Lake Ontario')
  })

  it('moves a lake name along the water when a route crosses its best spot', () => {
    const clear = buildSeasonMap([ride({ line: shoreLoop })])
    const spot = clear.lakeLabels.find((l) => l.text === 'Lake Ontario')!
    // A ferry line straight down through the name, inside the same bounding box.
    const { minLng, maxLng, minLat, maxLat } = clear.bounds
    const scale = Math.min((476 - 32) / ((maxLng - minLng) * KX), (288 - 32) / (maxLat - minLat))
    const lng = (minLng + maxLng) / 2 + (spot.x - 238) / (KX * scale)
    const ferry = [p(lng, 43.98), p(lng, 43.12)]
    const crossed = buildSeasonMap([ride({ line: [...shoreLoop, ferry] })])
    expect(crossed.bounds).toEqual(clear.bounds)
    const lineX = points(crossed.routes[crossed.routes.length - 1].d)[0][0]
    const halfName = ('Lake Ontario'.length * 7.6) / 2
    // The route did cross the old spot.
    expect(Math.abs(spot.x - lineX)).toBeLessThan(halfName)
    const label = crossed.lakeLabels.find((l) => l.text === 'Lake Ontario')
    expect(label).toBeDefined()
    expect(Math.abs(label!.x - lineX)).toBeGreaterThan(halfName)
  })

  it('names a lake whose visible water is wide but shallow', () => {
    // On Fred's postcard Lake Ontario shows as a strip along the top right.
    // The reference measured room as a circle and left the name off.
    const model = buildSeasonMap(fixtureRides('fred-chagnon'), POSTCARD_MAP_OPTIONS)
    expect(model.lakeLabels.map((l) => l.text)).toContain('Lake Ontario')
  })

  it('skips a lake name when only a sliver of the lake is in view', () => {
    // Port Stanley north past London: the frame catches a strip of Lake Erie
    // along its bottom edge, well away from the route.
    const model = buildSeasonMap([ride({ line: [[p(-81.2, 42.68), p(-81.2, 43.18)]] })])
    expect(model.water.map((w) => w.name)).toEqual(['Lake Erie'])
    expect(model.lakeLabels).toEqual([])
  })
})

describe('buildSeasonMap: legend', () => {
  it('labels the longest class "1000+ km", since it covers every longer ride', () => {
    expect(LEGEND_CLASSES.find((c) => c.cls === '1000')?.label).toBe('1000+ km')
  })

  it('lists the classes the rider rode in legend order, never the flèche', () => {
    const cls = (c: DistanceClass, line: LatLng[][] | null) => ride({ cls: c, line })
    const model = buildSeasonMap([
      cls('600', loop(-80.6, 43.4, -80.5, 43.5)),
      cls('fleche', null),
      cls('pop', loop(-80.5, 43.4, -80.4, 43.5)),
      cls('200', loop(-80.4, 43.4, -80.3, 43.5)),
      // No stored geometry: not on the map, but still ridden, and on the timeline.
      cls('300', null),
    ])
    expect(model.legend).toEqual(['pop', '200', '300', '600'])
  })
})

describe('buildSeasonMap: nothing to draw', () => {
  it('returns the default frame of southern Ontario with its lakes and no routes', () => {
    const model = buildSeasonMap([])
    expect(model.empty).toBe(true)
    expect(model.bounds).toEqual(DEFAULT_BOUNDS)
    expect(model.routes).toEqual([])
    expect(model.dots).toEqual([])
    expect(model.townLabels).toEqual([])
    expect(model.legend).toEqual([])
    expect(model.water.map((w) => w.name)).toEqual(
      expect.arrayContaining(['Lake Erie', 'Lake Ontario', 'Lake Huron'])
    )
  })

  it('treats a season of flèches and missing geometry as empty', () => {
    const model = buildSeasonMap([
      ride({ eventType: 'fleche', cls: 'fleche', routeId: null, startTown: 'Toronto' }),
      ride({ cls: '400', startTown: 'Ottawa' }),
    ])
    expect(model.empty).toBe(true)
    expect(model.dots).toEqual([])
    expect(model.townLabels).toEqual([])
    expect(model.legend).toEqual(['400'])
  })

  it('ignores rides with no line', () => {
    const drawn = ride({ startTown: 'Guelph', line: loop(-80.3, 43.5, -80.1, 43.6) })
    const without = buildSeasonMap([drawn])
    const withNull = buildSeasonMap([
      ride({ cls: '1000', distanceKm: 1000, startTown: 'Windsor' }),
      drawn,
      ride({ startTown: 'Guelph' }),
    ])
    expect(withNull.bounds).toEqual(without.bounds)
    expect(withNull.routes).toEqual(without.routes)
    expect(withNull.dots).toEqual(without.dots)
    expect(withNull.townLabels).toEqual(without.townLabels)
  })

  it('still frames a route that is a single point', () => {
    const model = buildSeasonMap([ride({ startTown: 'Elora', line: [[p(-80.43, 43.68)]] })])
    expect(model.dots).toEqual([{ x: 238, y: 144 }])
    expect(model.townLabels.map((t) => t.text)).toEqual(['Elora'])
  })
})

describe('fixed', () => {
  it("rounds like Python's format, with exact ties to the even digit", () => {
    expect(fixed(0.25, 1)).toBe('0.2')
    expect(fixed(0.75, 1)).toBe('0.8')
    expect(fixed(-0.25, 1)).toBe('-0.2')
    expect(fixed(2.5, 0)).toBe('2')
    expect(fixed(-0.5, 0)).toBe('-0')
    expect(fixed(-461.85, 1)).toBe('-461.9')
    expect(fixed(318.46, 1)).toBe('318.5')
  })
})

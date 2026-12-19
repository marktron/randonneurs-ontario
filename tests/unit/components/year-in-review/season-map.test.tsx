/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { SeasonMap, SeasonMapSvg } from '@/components/year-in-review/season-map'
import { MAP_COLOURS } from '@/lib/year-in-review/colours'
import { buildSeasonMap, PAGE_MAP_OPTIONS, POSTCARD_MAP_OPTIONS } from '@/lib/year-in-review/map'
import { fixtureRides } from '@/tests/fixtures/year-in-review'

describe('SeasonMap', () => {
  const rides = fixtureRides('tiago-varella-cid')

  it('draws the map as one image named for its routes and towns', () => {
    // 400 tall, as the sheet draws Tiago's map: Vaughan is named at this height.
    const options = { ...PAGE_MAP_OPTIONS, height: 400 }
    const { container } = render(<SeasonMap rides={rides} options={options} />)
    const map = screen.getByRole('img', {
      name: 'Map with every route of the season drawn, starting from Toronto, Vaughan and Chatham',
    })
    expect(map.getAttribute('viewBox')).toBe('0 0 476 400')
    const model = buildSeasonMap(rides, options)
    // Routes are drawn solid: any opacity would cost them contrast.
    const routes = container.querySelectorAll(
      'path[fill="none"][stroke-linecap="round"]:not([data-river])'
    )
    expect(routes).toHaveLength(model.routes.length)
    routes.forEach((r) => expect(r.hasAttribute('opacity')).toBe(false))
    expect(container.querySelectorAll('circle')).toHaveLength(model.dots.length)
    expect(container.querySelectorAll('text[font-size="13"]')).toHaveLength(model.lakeLabels.length)
  })

  it('draws river banks under the lakes and major river water over them, so no bank caps a river mouth', () => {
    const { container } = render(<SeasonMap rides={rides} />)
    const all: Element[] = [...container.querySelectorAll('svg > *')]
    const stroke = (el: Element) => el.getAttribute('stroke')
    const rivers = all.filter((el) => el.hasAttribute('data-river'))
    const banks = rivers.filter((el) => stroke(el) === MAP_COLOURS.shoreline)
    const cores = rivers.filter((el) => stroke(el) === MAP_COLOURS.water)
    expect(banks.length).toBeGreaterThan(0)
    expect(cores.length).toBeGreaterThan(0)
    const fills = all.filter((el) => el.hasAttribute('data-water')).map((el) => all.indexOf(el))
    for (const bank of banks) expect(all.indexOf(bank)).toBeLessThan(Math.min(...fills))
    for (const core of cores) expect(all.indexOf(core)).toBeGreaterThan(Math.max(...fills))
  })

  it('draws the shaded relief over the land and under the water', () => {
    const { container } = render(<SeasonMap rides={rides} />)
    const model = buildSeasonMap(rides)
    const images = [...container.querySelectorAll('image[data-relief]')]
    expect(images).toHaveLength(model.relief.length)
    expect(images.length).toBeGreaterThan(0)
    expect(images[0].getAttribute('href')).toBe(`/year-in-review/relief/${model.relief[0].file}`)
    // Stretched to its place exactly: the frame's shape decides, not the file's.
    expect(images[0].getAttribute('preserveAspectRatio')).toBe('none')
    const all: Element[] = [...container.querySelectorAll('svg > *')]
    const land = all.findIndex((el) => el.tagName.toLowerCase() === 'rect')
    const firstShore = all.findIndex((el) => el.hasAttribute('data-shore'))
    for (const image of images) {
      expect(all.indexOf(image)).toBeGreaterThan(land)
      expect(all.indexOf(image)).toBeLessThan(firstShore)
    }
  })

  it('draws every shoreline before any water, so no line crosses where two lakes meet', () => {
    // Lake Huron, Georgian Bay and Saginaw Bay are separate outlines that
    // share an edge. A stroke on each water path drew that edge in open water.
    const { container } = render(<SeasonMap rides={rides} />)
    const model = buildSeasonMap(rides)
    expect(model.water.length).toBeGreaterThan(1)
    const paths: Element[] = [...container.querySelectorAll('path')]
    const shores = [...container.querySelectorAll('path[data-shore]')]
    const water = [...container.querySelectorAll('path[data-water]')]
    expect(shores).toHaveLength(model.water.length)
    expect(water).toHaveLength(model.water.length)
    for (const w of water) expect(w.hasAttribute('stroke')).toBe(false)
    for (const sh of shores) {
      expect(sh.getAttribute('fill')).toBe('none')
      // Only the half on land shows, so the stroke is twice the shore width.
      expect(Number(sh.getAttribute('stroke-width'))).toBe(2 * model.shoreWidth)
    }
    const lastShore = Math.max(...shores.map((p) => paths.indexOf(p)))
    const firstWater = Math.min(...water.map((p) => paths.indexOf(p)))
    expect(lastShore).toBeLessThan(firstWater)
  })

  it('draws each river under the routes: a bank line, and water on top for a major one', () => {
    const { container } = render(<SeasonMap rides={rides} />)
    const model = buildSeasonMap(rides)
    const majors = model.rivers.filter((r) => r.major)
    expect(model.rivers.length).toBeGreaterThan(majors.length)
    expect(majors.length).toBeGreaterThan(0)
    const drawn = [...container.querySelectorAll('path[data-river]')]
    expect(drawn).toHaveLength(model.rivers.length + majors.length)
    const banks = drawn.filter((p) => p.getAttribute('stroke') === MAP_COLOURS.shoreline)
    const water = drawn.filter((p) => p.getAttribute('stroke') === MAP_COLOURS.water)
    expect(banks).toHaveLength(model.rivers.length)
    expect(water.map((p) => p.getAttribute('data-river'))).toEqual(majors.map((r) => r.name))
    // Every river comes before the first route in the document, so routes draw over it.
    const paths: Element[] = [...container.querySelectorAll('path')]
    const firstRoute = paths.findIndex(
      (p) => p.getAttribute('stroke-linecap') === 'round' && !p.hasAttribute('data-river')
    )
    for (const p of drawn) expect(paths.indexOf(p)).toBeLessThan(firstRoute)
  })

  it('gives each town label a land halo, a water halo clipped to the lakes, and the name on top', () => {
    const { container } = render(<SeasonMap rides={rides} />)
    const clip = container.querySelector('clipPath')
    expect(clip?.querySelectorAll('path').length).toBeGreaterThan(0)
    const toronto = [...container.querySelectorAll('g')].find((g) =>
      g.textContent?.includes('Toronto')
    )
    const layers = toronto!.querySelectorAll('text')
    expect(layers).toHaveLength(3)
    expect(layers[0].getAttribute('stroke')).toBe(MAP_COLOURS.land)
    expect(layers[1].getAttribute('stroke')).toBe(MAP_COLOURS.water)
    expect(layers[1].getAttribute('clip-path')).toBe(`url(#${clip!.id})`)
    expect(layers[2].getAttribute('fill')).toBe(MAP_COLOURS.ink)
  })

  it('draws a leader line for each label that has one', () => {
    const rides = fixtureRides('fred-chagnon')
    const model = buildSeasonMap(rides, PAGE_MAP_OPTIONS)
    const { container } = render(<SeasonMap rides={rides} />)
    const drawn = [...container.querySelectorAll('line[data-leader]')].map((l) =>
      l.getAttribute('data-leader')
    )
    expect(drawn).toEqual(model.townLabels.filter((t) => t.leader).map((t) => t.text))
    expect(drawn.length).toBeGreaterThan(0)
  })

  it('lists only the distances ridden in the legend', () => {
    render(<SeasonMap rides={rides} />)
    const legend = screen.getByRole('group', { name: 'Route colours by distance' })
    expect(
      within(legend)
        .getAllByText(/km|Populaire/)
        .map((el) => el.textContent)
    ).toEqual(['200 km', '300 km'])
  })

  it('leaves the legend out when asked, or when nothing was ridden', () => {
    const { rerender } = render(<SeasonMap rides={rides} legend={false} />)
    expect(screen.queryByRole('group')).toBeNull()
    rerender(<SeasonMap rides={[]} />)
    expect(screen.queryByRole('group')).toBeNull()
    screen.getByRole('img', {
      name: 'Map of southern Ontario. There are no routes to draw for this season.',
    })
  })

  it('draws the postcard map at twice its size', () => {
    render(
      <SeasonMapSvg
        model={buildSeasonMap(rides, POSTCARD_MAP_OPTIONS)}
        width={936}
        height={500}
        label="Tiago's 2026 season"
      />
    )
    const map = screen.getByRole('img', { name: "Tiago's 2026 season" })
    expect(map.getAttribute('viewBox')).toBe('0 0 468 250')
    expect(map.getAttribute('width')).toBe('936')
  })
})

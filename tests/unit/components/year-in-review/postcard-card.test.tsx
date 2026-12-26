/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { postcardCard, postcardReliefFiles } from '@/components/year-in-review/postcard-card'
import { awardLines } from '@/lib/year-in-review/summary'
import { fixtureSeasonReview } from '@/tests/fixtures/year-in-review'

const LOGO = 'data:image/svg+xml;base64,AAAA'

function card(review: ReturnType<typeof fixtureSeasonReview>) {
  const tree = postcardCard({ review, logoSrc: LOGO })
  if (!tree) return null
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(tree)
  return host
}

const fred = fixtureSeasonReview('fred-chagnon')
const fredReview = { ...fred, awards: awardLines(fred.awards) }

describe('postcardCard', () => {
  it('is null for a season with no finished ride', () => {
    expect(postcardCard({ review: { ...fredReview, rides: [] }, logoSrc: LOGO })).toBeNull()
  })

  it('shows the club, the rider, the season, the total and the three figures', () => {
    const text = card(fredReview)!.textContent
    expect(text).toContain('Randonneurs Ontario')
    expect(text).toContain('Fred Chagnon')
    expect(text).toContain('2026 season')
    expect(text).toContain('6,006km')
    expect(text).toContain('18Rides')
    expect(text).toContain('342hElapsed time')
    expect(text).toContain('1,000kmLongest brevet')
  })

  it("sets each award in its badge's colour with dots between", () => {
    const host = card(fredReview)!
    const award = (name: string) =>
      [...host.querySelectorAll('span')].find((s) => s.textContent === name)!
    expect(award('Super Randonneur × 2').style.color).toMatch(/#973c00|rgb\(151, 60, 0\)/)
    expect(award('Completed Devil Week').style.color).toMatch(/#9f0712|rgb\(159, 7, 18\)/)
    const dots = [...host.querySelectorAll('span')].filter((s) => s.textContent === '·')
    expect(dots).toHaveLength(fredReview.awards.length - 1)
  })

  it("carries the club's address, with or without awards", () => {
    for (const awards of [fredReview.awards, []]) {
      const host = card({ ...fredReview, awards })!
      const address = [...host.querySelectorAll('p')].filter(
        (p) => p.textContent === 'randonneursontario.ca'
      )
      expect(address).toHaveLength(1)
      // Pinned to the foot of the card and centred, out of the flow of the awards rows.
      expect(address[0].style.position).toBe('absolute')
      expect(address[0].style.bottom).not.toBe('')
      expect(address[0].style.left).toBe('0px')
      expect(address[0].style.right).toBe('0px')
      expect(address[0].style.justifyContent).toBe('center')
    }
  })

  it('draws the relief images it is given, and plain land for any it is not', () => {
    const files = postcardReliefFiles(fredReview)
    expect(files.length).toBeGreaterThan(0)
    const src = 'data:image/jpeg;base64,AAAA'
    const tree = postcardCard({
      review: fredReview,
      logoSrc: LOGO,
      relief: Object.fromEntries(files.map((f) => [f, src])),
    })!
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(tree)
    expect(host.querySelectorAll(`img[src="${src}"]`)).toHaveLength(files.length)
    expect(card(fredReview)!.querySelectorAll(`img[src="${src}"]`)).toHaveLength(0)
  })

  it('heads the awards with a label, and leaves the label out when there are none', () => {
    const withAwards = card(fredReview)!
    const label = [...withAwards.querySelectorAll('p')].find((p) => p.textContent === 'Awards')
    expect(label).toBeDefined()
    // The label comes before the first award in its block.
    expect(label!.parentElement!.textContent!.startsWith('Awards' + fredReview.awards[0])).toBe(
      true
    )
    const without = card({ ...fredReview, awards: [] })!
    expect([...without.querySelectorAll('p')].some((p) => p.textContent === 'Awards')).toBe(false)
  })

  it('leaves out the awards line when there are none', () => {
    const host = card({ ...fredReview, awards: [] })!
    expect([...host.querySelectorAll('span')].some((s) => s.textContent === '·')).toBe(false)
  })

  it('keeps all text out of the map SVGs, where the image renderer has no fonts', () => {
    const host = card(fredReview)!
    const svgs = host.querySelectorAll('svg')
    expect(svgs).toHaveLength(2)
    for (const svg of svgs) expect(svg.querySelector('text')).toBeNull()
    expect(host.textContent).toContain('Lake Erie')
  })

  it('draws the routes and start dots at twice the model size', () => {
    const [, routes] = card(fredReview)!.querySelectorAll('svg')
    expect(routes.getAttribute('viewBox')).toBe('0 0 468 250')
    expect(routes.getAttribute('width')).toBe('936')
    expect(routes.getAttribute('height')).toBe('500')
    expect(routes.querySelectorAll('circle').length).toBeGreaterThan(0)
  })

  it('wraps a long name to two lines', () => {
    const host = card({
      ...fredReview,
      rider: { ...fredReview.rider, name: 'Bartholomew Vandenberghe-Lefebvre' },
    })!
    const lines = [...host.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toContain('Bartholomew')
    expect(lines).toContain('Vandenberghe-Lefebvre')
  })
})

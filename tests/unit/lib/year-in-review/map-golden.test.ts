/**
 * Golden comparison: the season map for Tiago against the boards that
 * docs/plans/year-in-review-reference/generate.py produced with no hand
 * placement. Frame, water, routes and dots must match. Town labels and lake
 * names are placed by our own rules now (see docs/year-in-review-map.md), so
 * they are not compared; map.test.ts covers them.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { DISTANCE_INK } from '@/lib/year-in-review/colours'
import {
  buildSeasonMap,
  PAGE_MAP_OPTIONS,
  POSTCARD_MAP_OPTIONS,
  type SeasonMapModel,
} from '@/lib/year-in-review/map'
import { fixtureRides } from '@/tests/fixtures/year-in-review'

const BOARDS = path.resolve(__dirname, '../../../../docs/plans/year-in-review-reference/boards')

function boardMap(file: string): string {
  const html = readFileSync(path.join(BOARDS, file), 'utf8')
  const svg = html.match(/<svg role="img" aria-label="Map[\s\S]*?<\/svg>/)
  if (!svg) throw new Error(`No map in ${file}`)
  return svg[0]
}

const attr = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? ''

function parse(svg: string) {
  const tags = (re: RegExp) => [...svg.matchAll(re)]
  return {
    water: tags(/<path [^>]*fill="#e1e8ec"[^>]*>/g).map((m) => attr(m[0], 'd')),
    routes: tags(/<path [^>]*fill="none"[^>]*>/g).map((m) => ({
      d: attr(m[0], 'd'),
      stroke: attr(m[0], 'stroke'),
      width: Number(attr(m[0], 'stroke-width')),
    })),
    dots: tags(/<circle [^>]*>/g).map((m) => ({
      x: Number(attr(m[0], 'cx')),
      y: Number(attr(m[0], 'cy')),
    })),
  }
}

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

function compare(model: SeasonMapModel, board: ReturnType<typeof parse>) {
  // Water: the board was drawn from a slightly different copy of lakes.geojson,
  // so a few outline points differ by 0.1px.
  expect(model.water).toHaveLength(board.water.length)
  model.water.forEach((w, i) => {
    const mine = numbers(w.d)
    const theirs = numbers(board.water[i])
    expect(mine).toHaveLength(theirs.length)
    const worst = Math.max(...mine.map((v, k) => Math.abs(v - theirs[k])))
    expect(worst).toBeLessThanOrEqual(0.1 + 1e-9)
  })

  expect(model.routes.map((r) => r.d)).toEqual(board.routes.map((r) => r.d))
  expect(model.routes.map((r) => DISTANCE_INK[r.cls])).toEqual(board.routes.map((r) => r.stroke))
  expect(model.routes.map((r) => r.strokeWidth)).toEqual(board.routes.map((r) => r.width))

  expect(model.dots).toEqual(board.dots)
}

describe('season map against the Tiago boards', () => {
  const rides = fixtureRides('tiago-varella-cid')

  it('matches the page board', () => {
    const board = parse(boardMap('page-tiago-varella-cid.html'))
    expect(board.routes).toHaveLength(5)
    compare(buildSeasonMap(rides, PAGE_MAP_OPTIONS), board)
  })

  it('matches the postcard board', () => {
    const board = parse(boardMap('postcard-tiago-varella-cid.html'))
    expect(board.routes).toHaveLength(5)
    compare(buildSeasonMap(rides, POSTCARD_MAP_OPTIONS), board)
  })
})

/**
 * Real 2026 club events for the finish validator's try-it page.
 *
 * Reads the public calendar snapshot in `supabase/seed.sql` (events and
 * routes only: no rider data), keeps the 2026 brevets (and populaires of
 * 200 km or more) that have a start time and a route with one RideWithGPS id,
 * and fetches each route once from RideWithGPS with the functions the site
 * itself uses, so the controls are the ones the site would import.
 *
 * Writes into the output folder:
 *   events.json            [{ id, slug, name, date, startTime, distanceKm, routeKey, chapter, controlCount }]
 *   routes/<rwgpsId>.json  { totalKm, line: [[lat, lng], ...], controls: [{ name, km, lat, lng }] }
 *
 * Usage:
 *   npx tsx scripts/finish-validator/demo-page/build-events.ts [--out <dir>] [--cache <dir>] [--max-routes 60]
 *
 * With RWGPS_API_KEY and RWGPS_AUTH_TOKEN set, routes come from the v1 API
 * through `fetchRwgpsRouteForImport`, exactly as the site imports them.
 * Without them the public route address is read instead and reshaped into
 * what the v1 API answers (see `fromPublicRoute`), then put through the same
 * `extractControlsWithCoords`. Calls are sequential, 300 ms apart, and every
 * answer is kept in the cache folder so a rerun fetches nothing twice.
 * build.mjs copies the output into the page.
 */
import '../../load-env'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { haversineMeters } from '@/lib/geo'
import { assembleRideSpec } from '@/lib/finish-validator/ride-spec'
import {
  extractControlsWithCoords,
  fetchRwgpsRouteForImport,
  fetchRwgpsRouteMap,
  type ParsedControlWithCoords,
} from '@/lib/rwgps'

const DEFAULT_DATA_DIR = '.finish-check-data'
const SEASON = '2026'
const CALL_GAP_MS = 300
/** Above this a route file is thinned (points closer than THIN_M dropped). */
const MAX_ROUTE_BYTES = 400 * 1024
const THIN_M = 15

function arg(name: string): string | null {
  const args = process.argv.slice(2)
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : null
}

// ---- seed.sql ----------------------------------------------------------------

type Cell = string | number | boolean | null

/** One `VALUES (...)` tuple, starting at the opening parenthesis. */
function parseTuple(sql: string, open: number): Cell[] {
  const cells: Cell[] = []
  let i = open + 1
  for (;;) {
    while (sql[i] === ' ' || sql[i] === '\n') i++
    if (sql[i] === "'") {
      let text = ''
      i++
      for (;;) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          text += "'"
          i += 2
        } else if (sql[i] === "'") {
          i++
          break
        } else text += sql[i++]
      }
      cells.push(text)
    } else {
      let raw = ''
      while (sql[i] !== ',' && sql[i] !== ')') raw += sql[i++]
      raw = raw.trim()
      cells.push(
        raw === 'NULL' ? null : raw === 'true' ? true : raw === 'false' ? false : Number(raw)
      )
    }
    while (sql[i] === ' ') i++
    if (sql[i] === ')') return cells
    i++ // the comma
  }
}

/** Every row inserted into one table, keyed by column name. */
function readTable(sql: string, table: string): Record<string, Cell>[] {
  const rows: Record<string, Cell>[] = []
  const head = new RegExp(`^INSERT INTO public\\.${table} \\(([^)]*)\\) VALUES `, 'gm')
  let m: RegExpExecArray | null
  while ((m = head.exec(sql))) {
    const columns = m[1].split(',').map((c) => c.trim().replace(/"/g, ''))
    const cells = parseTuple(sql, m.index + m[0].length)
    rows.push(Object.fromEntries(columns.map((c, i) => [c, cells[i] ?? null])))
  }
  return rows
}

// ---- RideWithGPS, politely ---------------------------------------------------

function installCachedFetch(cacheDir: string): { calls: () => number } {
  mkdirSync(cacheDir, { recursive: true })
  const real = globalThis.fetch
  let calls = 0
  let last = 0
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input)
    const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex')}.json`)
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as { status: number; body: string }
      return new Response(saved.body, { status: saved.status })
    }
    const wait = last + CALL_GAP_MS - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    const response = await real(input, init)
    last = Date.now()
    calls++
    const body = await response.text()
    // A missing or private route is an answer worth keeping; a busy server is not.
    if (response.ok || response.status === 403 || response.status === 404) {
      writeFileSync(file, JSON.stringify({ status: response.status, body }))
    }
    return new Response(body, { status: response.status, statusText: response.statusText })
  }) as typeof fetch
  return { calls: () => calls }
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5

function thin(line: [number, number][], minM: number): [number, number][] {
  const out: [number, number][] = [line[0]]
  for (let i = 1; i < line.length - 1; i++) {
    const kept = out[out.length - 1]
    if (haversineMeters(kept[0], kept[1], line[i][0], line[i][1]) >= minM) out.push(line[i])
  }
  out.push(line[line.length - 1])
  return out
}

interface RouteFile {
  totalKm: number
  line: [number, number][]
  controls: { name: string; km: number; lat: number | null; lng: number | null }[]
}

interface Fetched {
  controls: ParsedControlWithCoords[]
  totalKm: number
  points: { lat: number; lng: number; km?: number }[]
}

/** Control pins the public answer has but that could not be placed on the track. */
let unplacedPins = 0

/**
 * The public `ridewithgps.com/routes/<id>.json` answer in the shape of the v1
 * API. The public answer names a pin's type `poi_type_name` and gives it no
 * `distances`; instead each track point the pin is attached to carries the
 * pin's id as `poi_id`, once per pass. Those track points' distances are the
 * pin's `distances`.
 */
async function fromPublicRoute(rwgpsId: string): Promise<Fetched> {
  const response = await fetch(`https://ridewithgps.com/routes/${rwgpsId}.json`)
  if (!response.ok) {
    throw new Error(`Failed to fetch route: ${response.status} ${response.statusText}`.trim())
  }
  const body = (await response.json()) as { route?: unknown }
  const route = (body.route ?? body) as {
    distance?: number
    course_points?: unknown[]
    track_points?: { x?: number; y?: number; d?: number; poi_id?: number }[]
    points_of_interest?: {
      id?: number
      name?: string
      lat?: number
      lng?: number
      description?: string
      poi_type_name?: string
    }[]
  }
  const passes = new Map<number, number[]>()
  for (const tp of route.track_points ?? []) {
    if (typeof tp.poi_id !== 'number' || typeof tp.d !== 'number') continue
    passes.set(tp.poi_id, [...(passes.get(tp.poi_id) ?? []), tp.d])
  }
  const pins = (route.points_of_interest ?? []).map((p) => {
    const distances = (typeof p.id === 'number' && passes.get(p.id)) || []
    if (['control', 'start', 'finish'].includes(p.poi_type_name ?? '') && distances.length === 0) {
      unplacedPins++
    }
    return { ...p, type: p.poi_type_name, distances }
  })
  const points: Fetched['points'] = []
  for (const tp of route.track_points ?? []) {
    if (typeof tp.x === 'number' && typeof tp.y === 'number' && typeof tp.d === 'number') {
      points.push({ lat: tp.y, lng: tp.x, km: tp.d / 1000 })
    }
  }
  return {
    controls: extractControlsWithCoords({
      ...route,
      points_of_interest: pins,
    } as Parameters<typeof extractControlsWithCoords>[0]),
    totalKm: typeof route.distance === 'number' ? route.distance / 1000 : 0,
    points,
  }
}

const hasCredentials = Boolean(process.env.RWGPS_API_KEY && process.env.RWGPS_AUTH_TOKEN)

async function fromApi(rwgpsId: string): Promise<Fetched> {
  try {
    return await fetchRwgpsRouteForImport(rwgpsId)
  } catch (err) {
    // A route with no controls marked still has a line (the answer is cached).
    if (!(err instanceof Error) || !err.message.startsWith('No control points found')) throw err
    const map = await fetchRwgpsRouteMap(rwgpsId)
    return { controls: [], totalKm: map.totalKm, points: map.points }
  }
}

async function loadRoute(rwgpsId: string): Promise<{ file: RouteFile; fetched: Fetched }> {
  const fetched = hasCredentials ? await fromApi(rwgpsId) : await fromPublicRoute(rwgpsId)
  if (fetched.points.length < 2) throw new Error('The route has no line')
  const file: RouteFile = {
    totalKm: Math.round(fetched.totalKm * 1000) / 1000,
    line: fetched.points.map((p) => [r5(p.lat), r5(p.lng)]),
    controls: fetched.controls.map((c) => ({
      name: c.name,
      km: Number(c.distance),
      lat: c.lat == null ? null : r5(c.lat),
      lng: c.lng == null ? null : r5(c.lng),
    })),
  }
  return { file, fetched }
}

/** Why the site itself would refuse to check this event on this route, or null. */
function siteRefusal(
  event: { date: string; startTime: string; distanceKm: number },
  fetched: Fetched
): string | null {
  const assembled = assembleRideSpec({
    event: {
      event_date: event.date,
      start_time: event.startTime,
      distance_km: event.distanceKm,
      event_type: 'brevet',
      direction: 'as_posted',
      start_offset_km: null,
    },
    controls: fetched.controls.map((c) => ({
      name: c.name,
      distance_km: Number(c.distance),
      lat: c.lat,
      lng: c.lng,
    })),
    route: { kind: 'single', points: fetched.points, totalKm: fetched.totalKm },
    routePrecisionM: 0,
  })
  return assembled.ok ? null : assembled.reason
}

async function main() {
  const out = resolve(arg('out') ?? DEFAULT_DATA_DIR)
  const cacheDir = resolve(arg('cache') ?? join(tmpdir(), 'rwgps-cache'))
  const maxRoutes = Number(arg('max-routes') ?? 60)
  const sql = readFileSync(resolve('supabase/seed.sql'), 'utf8')

  const routes = new Map(readTable(sql, 'routes').map((r) => [r.id as string, r]))
  const chapters = new Map(readTable(sql, 'chapters').map((c) => [c.id as string, c]))

  const skipped: Record<string, number> = {}
  const skip = (why: string) => (skipped[why] = (skipped[why] ?? 0) + 1)
  const picked: {
    id: string
    slug: string
    name: string
    date: string
    startTime: string
    distanceKm: number
    routeKey: string
    chapter: string | null
  }[] = []
  for (const e of readTable(sql, 'events')) {
    if (!String(e.event_date ?? '').startsWith(`${SEASON}-`)) continue
    const km = Number(e.distance_km)
    const type = e.event_type
    if (type !== 'brevet' && !(type === 'populaire' && km >= 200)) continue
    if (e.status === 'cancelled') {
      skip('cancelled')
      continue
    }
    if (typeof e.start_time !== 'string' || !/^\d{1,2}:\d{2}/.test(e.start_time)) {
      skip('no start time')
      continue
    }
    const route = typeof e.route_id === 'string' ? routes.get(e.route_id) : undefined
    if (!route) {
      skip('no route')
      continue
    }
    if (typeof route.rwgps_id !== 'string' || !/^\d+$/.test(route.rwgps_id.trim())) {
      skip('route without a single RideWithGPS id')
      continue
    }
    const chapter = typeof e.chapter_id === 'string' ? chapters.get(e.chapter_id) : undefined
    picked.push({
      id: String(e.id),
      slug: String(e.slug),
      name: String(e.name),
      date: String(e.event_date),
      startTime: e.start_time.slice(0, 5),
      distanceKm: km,
      routeKey: route.rwgps_id.trim(),
      chapter: chapter ? String(chapter.name) : null,
    })
  }
  picked.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))

  const routeKeys = [...new Set(picked.map((e) => e.routeKey))]
  const wanted = routeKeys.slice(0, maxRoutes)
  if (routeKeys.length > wanted.length) {
    console.log(`Stopping at ${wanted.length} of ${routeKeys.length} routes (--max-routes).`)
  }

  const cache = installCachedFetch(cacheDir)
  mkdirSync(join(out, 'routes'), { recursive: true })
  const ok = new Map<string, RouteFile>()
  const fetchedByKey = new Map<string, Fetched>()
  const failures: string[] = []
  let bytes = 0
  let thinned = 0
  for (const key of wanted) {
    try {
      const { file: route, fetched } = await loadRoute(key)
      fetchedByKey.set(key, fetched)
      let json = JSON.stringify(route)
      if (json.length > MAX_ROUTE_BYTES) {
        route.line = thin(route.line, THIN_M)
        json = JSON.stringify(route)
        thinned++
      }
      const file = join(out, 'routes', `${key}.json`)
      writeFileSync(file, json)
      bytes += statSync(file).size
      ok.set(key, route)
    } catch (err) {
      failures.push(`route ${key}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // An event the site would refuse outright (under 200 km, the wrong route
  // linked) is not offered on the page either.
  const refused: string[] = []
  const events = picked
    .filter((e) => ok.has(e.routeKey))
    .filter((e) => {
      const reason = siteRefusal(e, fetchedByKey.get(e.routeKey)!)
      if (reason)
        refused.push(`${e.date} ${e.name} (${e.distanceKm} km, route ${e.routeKey}): ${reason}`)
      return !reason
    })
    .map((e) => ({ ...e, controlCount: ok.get(e.routeKey)!.controls.length }))
  // Only the routes an offered event uses are published.
  const used = new Set(events.map((e) => e.routeKey))
  for (const key of [...ok.keys()]) {
    if (used.has(key)) continue
    const file = join(out, 'routes', `${key}.json`)
    bytes -= statSync(file).size
    rmSync(file)
    ok.delete(key)
  }
  const eventsFile = join(out, 'events.json')
  writeFileSync(eventsFile, JSON.stringify(events))
  bytes += statSync(eventsFile).size

  const noControls = [...ok].filter(([, r]) => r.controls.length === 0).map(([k]) => k)
  console.log(
    hasCredentials
      ? "Source: RideWithGPS v1 API (the site's own import)."
      : `Source: public route address, reshaped (no API credentials set). Control pins not placed on the track: ${unplacedPins}`
  )
  console.log(`Events in the ${SEASON} calendar that qualify: ${picked.length}`)
  for (const [why, n] of Object.entries(skipped)) console.log(`  left out, ${why}: ${n}`)
  console.log(`Events written: ${events.length}`)
  console.log(
    `Routes written: ${ok.size} of ${wanted.length} fetched (${thinned} thinned to ${THIN_M} m)`
  )
  console.log(`Routes with no controls marked: ${noControls.length} ${noControls.join(' ')}`)
  console.log(`RideWithGPS calls made: ${cache.calls()} (the rest from ${cacheDir})`)
  console.log(`Events the site would refuse to check (left out): ${refused.length}`)
  for (const r of refused) console.log(`  ${r}`)
  console.log(`Failures: ${failures.length}`)
  for (const f of failures) console.log(`  ${f}`)
  console.log(`Total bytes: ${bytes} in ${out}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

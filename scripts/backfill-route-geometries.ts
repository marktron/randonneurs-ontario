/**
 * Backfill (or refresh) the stored map geometry in `route_geometries`.
 *
 * Fetches each route's track from RideWithGPS, simplifies it and stores it
 * through the same code the admin save hook uses (refreshRouteGeometry).
 *
 * Default: only routes that have a RideWithGPS reference and whose stored row
 * is missing or was built from a different reference. With --all, every route
 * with a reference is refetched, and any stored row for a route that no longer
 * has a reference is deleted. Rows are only ever written or deleted by
 * refreshRouteGeometry.
 *
 * RWGPS_API_KEY and RWGPS_AUTH_TOKEN must be set (they are in .env.local).
 *
 * Usage:
 *   npx tsx scripts/backfill-route-geometries.ts --dry-run   # list, no RWGPS calls, no writes
 *   npx tsx scripts/backfill-route-geometries.ts --limit=20
 *   npx tsx scripts/backfill-route-geometries.ts
 *   npx tsx scripts/backfill-route-geometries.ts --all
 *
 * Point at another environment with --env-file (the printed database URL is
 * the check that you are where you think you are):
 *   npx tsx scripts/backfill-route-geometries.ts --env-file=.env.production.local --dry-run
 */
import './load-env'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/supabase'
import { refreshRouteGeometry, type RefreshResult } from '../lib/route-geometry/refresh'
import { sourceRefFor } from '../lib/route-geometry/build'

const PAUSE_MS = 300

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const all = args.includes('--all')
const limitArg = args.find((a) => a.startsWith('--limit='))
const limit = limitArg ? Number(limitArg.split('=')[1]) : null

if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
  console.error('--limit must be a positive integer')
  process.exit(1)
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
if (!dryRun && (!process.env.RWGPS_API_KEY || !process.env.RWGPS_AUTH_TOKEN)) {
  console.error('Missing RWGPS_API_KEY or RWGPS_AUTH_TOKEN')
  process.exit(1)
}

const supabase: SupabaseClient<Database> = createClient<Database>(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface RouteRow {
  id: string
  name: string
  rwgps_id: string | null
  rwgps_collection_id: string | null
}

async function selectRoutes(): Promise<RouteRow[]> {
  const { data: routes, error } = await supabase
    .from('routes')
    .select('id, name, rwgps_id, rwgps_collection_id')
    .order('name')
  if (error) throw new Error(`Failed to load routes: ${error.message}`)

  const { data: stored, error: storedError } = await supabase
    .from('route_geometries')
    .select('route_id, source_ref')
  if (storedError) throw new Error(`Failed to load geometries: ${storedError.message}`)
  const storedRef = new Map((stored ?? []).map((g) => [g.route_id, g.source_ref]))

  return (routes ?? []).filter((r) => {
    const ref = sourceRefFor(r)
    if (ref) return all || storedRef.get(r.id) !== ref
    // No reference: only relevant when a stale row needs deleting.
    return all && storedRef.has(r.id)
  })
}

async function main() {
  console.log(`Database: ${supabaseUrl}`)
  if (dryRun) console.log('=== DRY RUN: no RideWithGPS calls, no writes ===')
  console.log()

  let routes = await selectRoutes()
  const matched = routes.length
  if (limit !== null) routes = routes.slice(0, limit)
  console.log(
    `${matched} route(s) need work${limit !== null ? `, processing the first ${routes.length}` : ''}.\n`
  )

  if (dryRun) {
    for (const r of routes) {
      const ref = sourceRefFor(r)
      console.log(`  ${r.name}  ->  ${ref ? `would fetch ${ref}` : 'would delete stored row'}`)
    }
    console.log('\nDry run complete.')
    return
  }

  const counts: Record<RefreshResult['status'], number> = {
    updated: 0,
    unchanged: 0,
    removed: 0,
    failed: 0,
  }
  const failures: { name: string; error: string }[] = []
  const localities = new Map<string, number>()
  let blankLocalities = 0
  let totalIn = 0
  let totalOut = 0
  let totalBytes = 0

  for (const [i, r] of routes.entries()) {
    const result = await refreshRouteGeometry(supabase, r, { force: all })
    counts[result.status]++
    if (result.status === 'updated') {
      totalIn += result.pointsIn
      totalOut += result.pointsOut
      totalBytes += result.bytes
      if (result.locality) {
        localities.set(result.locality, (localities.get(result.locality) ?? 0) + 1)
      } else {
        blankLocalities++
      }
      console.log(
        `  ${r.name}: updated, ${result.pointsIn} -> ${result.pointsOut} points, ${result.bytes} bytes, locality ${result.locality ?? '(blank)'}`
      )
    } else if (result.status === 'failed') {
      failures.push({ name: r.name, error: result.error })
      console.log(`  ${r.name}: failed (${result.error})`)
    } else {
      console.log(`  ${r.name}: ${result.status}`)
    }
    if (i < routes.length - 1 && result.status !== 'removed') await sleep(PAUSE_MS)
  }

  console.log('\n=== Summary ===')
  console.log(
    `updated ${counts.updated}, unchanged ${counts.unchanged}, removed ${counts.removed}, failed ${counts.failed}`
  )
  if (counts.updated > 0) {
    console.log(`points ${totalIn} -> ${totalOut}, ${totalBytes} bytes of polyline`)
  }
  if (failures.length > 0) {
    console.log('\nFailures:')
    for (const f of failures) console.log(`  ${f.name}: ${f.error}`)
  }
  console.log(`\nBlank localities: ${blankLocalities}`)
  console.log('Distinct localities:')
  for (const [name, n] of [...localities.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  )) {
    console.log(`  ${n}  ${name}`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

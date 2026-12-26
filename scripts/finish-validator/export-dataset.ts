/**
 * Export the scoring dataset for the finish validator: every result of a
 * season that has a track and a ruling, with the route and controls it is
 * judged against, split into a small development share and a held-out share.
 *
 * Run by the club's developer against production. READ ONLY: it reads the
 * database and the `rider-submissions` bucket and writes local files. It
 * prints a summary only, never a row.
 *
 * Writes:
 *   <out>/dev       safe to hand to the people and agents working on the validator
 *   <out>/heldout   stays on the machine it was exported to
 *   <out>/export-salt.txt   the salt; keep it with the held-out share
 *
 * Usage:
 *   npx tsx scripts/finish-validator/export-dataset.ts --env-file=.env.production.local --season 2026 --out ../fv-data
 *
 * Options:
 *   --season 2026           season to export (default 2026)
 *   --out <dir>             where to write (required)
 *   --dev-share 0.15        share of rides in the dev split (default 0.15)
 *   --salt <text>           salt for ride ids and the split (default: <out>/export-salt.txt, created if missing)
 *   --limit <n>             only the first n results (for a trial run)
 *   --no-strip-metadata     keep <metadata>/<name>/<author>/<desc>/<link> in GPX copies (default: removed)
 *   --force                 overwrite an existing export in <out>
 *
 * RWGPS_API_KEY and RWGPS_AUTH_TOKEN should be set, so routes are the full
 * RideWithGPS tracks and not the simplified stored lines.
 *
 * Format, privacy rules and what to send back: docs/finish-validator-scoring.md.
 */
import '../load-env'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/supabase'
import {
  assignSplits,
  openDatasetWriter,
  parseElapsedMin,
  rideIdFor,
  stripGpxMetadata,
  stripTcxMetadata,
  type DatasetCheckin,
  type DatasetRide,
  type DatasetSplit,
  type DatasetTrackFile,
  type DatasetWriter,
} from '../../lib/finish-validator/dataset'
import { sniffTrackFormat } from '../../lib/finish-validator/parse-track'
import { loadRideSpecForEvent, type RideSpecResult } from '../../lib/finish-validator/ride-spec'
import {
  classifyRuling,
  rulingOwnership,
  type OrganizerClass,
} from '../../lib/finish-validator/scoring'
import { toGpx } from '../../lib/finish-validator/simulate'
import { classifyTrackLink, fetchTrackFromLink } from '../../lib/finish-validator/track-link'
import { argFlag, argValue, fail } from './args'

const BUCKET = 'rider-submissions'
const PAGE = 1000
const CHUNK = 100
const LINK_PAUSE_MS = 500

const season = Number(argValue('season') ?? '2026')
const outDir = argValue('out')
const devShare = Number(argValue('dev-share') ?? '0.15')
const limitArg = argValue('limit')
const limit = limitArg === undefined ? null : Number(limitArg)
const stripMetadata = argFlag('strip-metadata', true)
const force = argFlag('force')

if (!outDir) fail('--out <dir> is required')
if (!Number.isInteger(season) || season < 2000) fail('--season must be a year')
if (!(devShare >= 0 && devShare < 1)) fail('--dev-share must be at least 0 and below 1')
if (limit !== null && (!Number.isInteger(limit) || limit < 1))
  fail('--limit must be a positive integer')

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey)
  fail('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')

const supabase: SupabaseClient<Database> = createClient<Database>(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Links and addresses never reach the screen or the dataset through an error message. */
const redact = (text: string) =>
  text
    .replace(/https?:\/\/\S+/gi, '<link>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .slice(0, 300)

interface ResultRow {
  id: string
  event_id: string
  rider_id: string
  status: string | null
  finish_time: string | null
  gpx_file_path: string | null
  gpx_url: string | null
  note: string | null
  submitted_at: string | null
  prefilled_at: string | null
  organizer_edited_at: string | null
  events: {
    event_type: string
    distance_km: number
    direction: string
    start_offset_km: number | null
    status: string
  } | null
}

interface RegistrationRow {
  event_id: string
  rider_id: string
  pre_ride_date: string | null
  control_checkins: { control_id: string; checked_in_at: string; method: string }[] | null
}

async function loadResults(): Promise<ResultRow[]> {
  const rows: ResultRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('results')
      .select(
        'id, event_id, rider_id, status, finish_time, gpx_file_path, gpx_url, note, submitted_at, prefilled_at, organizer_edited_at, events (event_type, distance_km, direction, start_offset_km, status)'
      )
      .eq('season', season)
      .or('gpx_file_path.not.is.null,gpx_url.not.is.null')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`Failed to load results: ${error.message}`)
    rows.push(...((data ?? []) as unknown as ResultRow[]))
    if (!data || data.length < PAGE) break
  }
  return rows.filter((r) => (r.gpx_file_path ?? '').trim() || (r.gpx_url ?? '').trim())
}

/** Result ids an admin updated after the rider's own submission, from the audit log. */
async function loadAuditedAfterSubmission(rows: ResultRow[]): Promise<Set<string>> {
  const submittedAt = new Map(rows.map((r) => [r.id, r.submitted_at]))
  const audited = new Set<string>()
  for (let i = 0; i < rows.length; i += CHUNK) {
    const ids = rows.slice(i, i + CHUNK).map((r) => r.id)
    // Paged: a result edited many times has many entries, and PostgREST
    // returns at most 1000 rows a request.
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('id, entity_id, created_at')
        .eq('entity_type', 'result')
        .eq('action', 'update')
        .in('entity_id', ids)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`Failed to load the audit log: ${error.message}`)
      for (const log of data ?? []) {
        if (!log.entity_id || !log.created_at) continue
        const submitted = submittedAt.get(log.entity_id)
        if (!submitted || new Date(log.created_at).getTime() > new Date(submitted).getTime()) {
          audited.add(log.entity_id)
        }
      }
      if (!data || data.length < PAGE) break
    }
  }
  return audited
}

async function loadRegistrations(rows: ResultRow[]): Promise<Map<string, RegistrationRow>> {
  const eventIds = [...new Set(rows.map((r) => r.event_id))]
  const wanted = new Set(rows.map((r) => `${r.event_id}|${r.rider_id}`))
  const out = new Map<string, RegistrationRow>()
  for (let i = 0; i < eventIds.length; i += CHUNK) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('registrations')
        .select(
          'event_id, rider_id, pre_ride_date, control_checkins (control_id, checked_in_at, method)'
        )
        .in('event_id', eventIds.slice(i, i + CHUNK))
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`Failed to load registrations: ${error.message}`)
      for (const reg of (data ?? []) as unknown as RegistrationRow[]) {
        const key = `${reg.event_id}|${reg.rider_id}`
        if (wanted.has(key)) out.set(key, reg)
      }
      if (!data || data.length < PAGE) break
    }
  }
  return out
}

type TrackFetch =
  | { ok: true; file: { ext: string; bytes: Uint8Array }; source: 'file' | 'link' }
  | { ok: false; reason: string }

async function fetchUploadedFile(path: string): Promise<TrackFetch> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path)
  if (error || !data)
    return { ok: false, reason: 'The uploaded file could not be downloaded from storage.' }
  let bytes: Uint8Array = new Uint8Array(await data.arrayBuffer())
  if (bytes.length === 0) return { ok: false, reason: 'The uploaded file is empty.' }
  const format = sniffTrackFormat(bytes, path)
  const named = /\.([A-Za-z0-9]{1,5})$/.exec(path)?.[1].toLowerCase()
  const ext = format ?? (named && /^(gpx|tcx|fit)$/.test(named) ? named : 'bin')
  // Only UTF-8 text is rewritten; anything else is kept byte for byte.
  if (
    stripMetadata &&
    (format === 'gpx' || format === 'tcx') &&
    bytes[0] !== 0xff &&
    bytes[0] !== 0xfe
  ) {
    const text = new TextDecoder('utf-8').decode(bytes)
    bytes = new TextEncoder().encode(
      format === 'gpx' ? stripGpxMetadata(text) : stripTcxMetadata(text)
    )
  }
  return { ok: true, file: { ext, bytes }, source: 'file' }
}

async function fetchLinkedTrack(url: string): Promise<TrackFetch> {
  await sleep(LINK_PAUSE_MS)
  const fetched = await fetchTrackFromLink(url)
  if (!fetched.ok) return { ok: false, reason: redact(fetched.reason) }
  if (fetched.track.points.length === 0)
    return { ok: false, reason: 'The link gave a track with no points.' }
  // Saved as a bare GPX of positions and times: no name, no author.
  const gpx = toGpx({ points: fetched.track.points, name: 'Ride' })
  return { ok: true, file: { ext: 'gpx', bytes: new TextEncoder().encode(gpx) }, source: 'link' }
}

function tally(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function printTally(title: string, map: Map<string, number>) {
  console.log(title)
  if (map.size === 0) console.log('  (none)')
  for (const [key, n] of [...map.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  )) {
    console.log(`  ${String(n).padStart(5)}  ${key}`)
  }
}

async function main() {
  console.log(`Database: ${supabaseUrl}`)
  console.log(
    `Season ${season}, dev share ${devShare}, strip metadata: ${stripMetadata ? 'yes' : 'NO'}`
  )
  if (!process.env.RWGPS_API_KEY || !process.env.RWGPS_AUTH_TOKEN) {
    console.log(
      'WARNING: RWGPS_API_KEY / RWGPS_AUTH_TOKEN are not set. Routes will come from the simplified stored lines, which is not how production checks a ride.'
    )
  }

  const devDir = join(outDir!, 'dev')
  const heldoutDir = join(outDir!, 'heldout')
  if (
    !force &&
    (existsSync(join(devDir, 'rides.jsonl')) || existsSync(join(heldoutDir, 'rides.jsonl')))
  ) {
    fail(
      `${outDir} already holds an export. Choose another --out, or pass --force to overwrite it.`
    )
  }
  mkdirSync(outDir!, { recursive: true })

  const saltPath = join(outDir!, 'export-salt.txt')
  let salt = argValue('salt')
  if (!salt && existsSync(saltPath)) salt = readFileSync(saltPath, 'utf8').trim()
  if (!salt) salt = randomBytes(24).toString('hex')
  writeFileSync(saltPath, salt + '\n')

  let rows = await loadResults()
  const withTrack = rows.length
  const pending = rows.filter((r) => (r.status ?? 'pending') === 'pending').length
  rows = rows.filter((r) => (r.status ?? 'pending') !== 'pending')
  if (limit !== null) rows = rows.slice(0, limit)

  const audited = await loadAuditedAfterSubmission(rows)
  const registrations = await loadRegistrations(rows)

  // Rulings first: the split is stratified by them, before anything is downloaded.
  const rulings = new Map<string, DatasetRide['ruling']>()
  const classes = new Map<string, OrganizerClass>()
  for (const r of rows) {
    const eventSubmitted = r.events?.status === 'submitted'
    const own = rulingOwnership({
      status: r.status,
      submitted_at: r.submitted_at,
      prefilled_at: r.prefilled_at,
      organizer_edited_at: r.organizer_edited_at,
      eventSubmitted,
      auditedAfterSubmission: audited.has(r.id),
    })
    const ruling: DatasetRide['ruling'] = {
      status: r.status ?? 'pending',
      finishTime: r.finish_time,
      organizerEdited: own.organizerEdited,
      eventSubmitted,
      riderSubmitted: own.riderSubmitted,
      basis: own.basis,
      ...(r.note && r.note.trim() ? { note: r.note.trim() } : {}),
    }
    rulings.set(r.id, ruling)
    classes.set(r.id, classifyRuling(ruling).organizer)
  }
  const splits = assignSplits(
    rows.map((r) => ({ key: r.id, stratum: classes.get(r.id)! })),
    salt,
    devShare
  )

  const meta = (split: DatasetSplit) => ({
    kind: 'real' as const,
    split,
    season,
    createdAt: new Date().toISOString(),
    devShare,
    note:
      split === 'heldout'
        ? 'HELD OUT: stays with the club developer. Only totals from score.ts leave this machine.'
        : 'Development share. Private rider data: do not publish, commit or share outside the project.',
  })
  const writers: Record<DatasetSplit, DatasetWriter> = {
    dev: openDatasetWriter(devDir, meta('dev')),
    heldout: openDatasetWriter(heldoutDir, meta('heldout')),
  }

  const byStatus = new Map<string, number>()
  const byClass = new Map<string, number>()
  const bySplit = new Map<string, number>()
  const byTrackSource = new Map<string, number>()
  const byBasis = new Map<string, number>()
  const specFailures = new Map<string, number>()
  const trackFailures = new Map<string, number>()
  const routeSources = new Map<string, number>()
  let withCheckins = 0
  let preRides = 0

  const sharedSpecs = new Map<string, RideSpecResult>()
  let done = 0
  for (const r of rows) {
    const ruling = rulings.get(r.id)!
    const organizer = classes.get(r.id)!
    const split = splits.get(r.id)!
    const rideId = rideIdFor(r.id, salt)
    const registration = registrations.get(`${r.event_id}|${r.rider_id}`)
    const preRide = !!registration?.pre_ride_date
    // The typed time is only known to be the rider's while no organizer has written the row.
    const submittedElapsedMin = ruling.organizerEdited ? null : parseElapsedMin(r.finish_time)

    // One RideWithGPS fetch per event; a pre-ride has its own start, so its own spec.
    let specResult: RideSpecResult
    if (preRide) {
      specResult = await loadRideSpecForEvent(r.event_id, { riderId: r.rider_id })
    } else {
      specResult = sharedSpecs.get(r.event_id) ?? (await loadRideSpecForEvent(r.event_id))
      sharedSpecs.set(r.event_id, specResult)
    }
    const fullSpec = specResult.ok ? specResult.spec : null
    // Control ids are database ids: used below to place the check-ins, never written.
    const spec = fullSpec
      ? {
          ...fullSpec,
          controls: fullSpec.controls.map((c) => ({
            name: c.name,
            km: c.km,
            lat: c.lat,
            lng: c.lng,
            radiusM: c.radiusM,
          })),
          submittedElapsedMin,
        }
      : null
    if (!specResult.ok) tally(specFailures, redact(specResult.reason))
    else tally(routeSources, specResult.routeSource)

    let fetched: TrackFetch = { ok: false, reason: 'No file and no link.' }
    if (r.gpx_file_path?.trim()) fetched = await fetchUploadedFile(r.gpx_file_path.trim())
    if (!fetched.ok && r.gpx_url?.trim()) {
      const fromFile = r.gpx_file_path?.trim() ? `${fetched.reason} ` : ''
      const linked = await fetchLinkedTrack(r.gpx_url.trim())
      fetched = linked.ok ? linked : { ok: false, reason: `${fromFile}${linked.reason}` }
    }
    const provider = r.gpx_url?.trim() ? classifyTrackLink(r.gpx_url).provider : null
    if (fetched.ok)
      tally(byTrackSource, fetched.source === 'file' ? 'uploaded file' : `link (${provider})`)
    else {
      tally(
        byTrackSource,
        `unavailable (${r.gpx_file_path?.trim() ? 'file' : `link: ${provider}`})`
      )
      tally(trackFailures, fetched.reason)
    }

    let checkins: DatasetCheckin[] | undefined
    if (fullSpec && registration?.control_checkins?.length) {
      const indexById = new Map(fullSpec.controls.map((c, i) => [c.id, i]))
      checkins = registration.control_checkins
        .map((c) => ({
          controlIndex: indexById.get(c.control_id) ?? -1,
          at: new Date(c.checked_in_at).getTime(),
          method: c.method,
        }))
        .filter((c) => c.controlIndex >= 0 && Number.isFinite(c.at))
        .sort((a, b) => a.controlIndex - b.controlIndex)
      if (checkins.length) withCheckins++
      else checkins = undefined
    }
    if (preRide) preRides++

    const ride: DatasetRide = {
      rideId,
      split,
      event: {
        type: r.events?.event_type ?? 'unknown',
        nominalKm: spec?.nominalKm ?? Number(r.events?.distance_km ?? 0),
        routeKm: spec?.routeKm ?? null,
        startAt: spec?.startAt ?? null,
        direction: r.events?.direction ?? 'unknown',
        startOffsetKm: r.events?.start_offset_km ?? null,
        ...(preRide ? { preRide: true } : {}),
      },
      spec,
      ...(specResult.ok ? {} : { specError: redact(specResult.reason) }),
      routeSource: specResult.ok ? specResult.routeSource : null,
      ...(specResult.ok ? { controlsSource: specResult.controlsSource } : {}),
      track: {
        file: null,
        link: provider,
        ...(fetched.ok ? {} : { unavailableReason: fetched.reason }),
      },
      submittedElapsedMin,
      ruling,
      ...(checkins ? { checkins } : {}),
    }
    const track: DatasetTrackFile | undefined = fetched.ok
      ? { name: `${rideId}.${fetched.file.ext}`, bytes: fetched.file.bytes }
      : undefined
    writers[split].add(ride, track)

    tally(byStatus, ruling.status)
    tally(byClass, organizer)
    tally(bySplit, `${split}: ${organizer}`)
    tally(byBasis, ruling.basis)
    done++
    if (done % 25 === 0) console.error(`  ${done} of ${rows.length} rides done`)
  }

  const devMeta = writers.dev.close()
  const heldoutMeta = writers.heldout.close()

  console.log('')
  console.log('EXPORT SUMMARY (counts only)')
  console.log(`Results of ${season} with a file or a link: ${withTrack}`)
  console.log(`  still pending (no ruling, not exported): ${pending}`)
  console.log(`  exported: ${rows.length}${limit !== null ? ` (--limit ${limit})` : ''}`)
  printTally('By final status', byStatus)
  printTally(
    'By scoring class (approved / refused count; the others are left out of the score)',
    byClass
  )
  printTally('By how the ruling is known to be the organizer’s', byBasis)
  printTally('By track source', byTrackSource)
  printTally('By split and class', bySplit)
  printTally('Route line source', routeSources)
  console.log(`Rides with digital check-ins: ${withCheckins}; pre-rides: ${preRides}`)
  printTally(
    `Rides whose route could not be built: ${[...specFailures.values()].reduce((a, b) => a + b, 0)}`,
    specFailures
  )
  printTally(
    `Tracks that could not be fetched: ${[...trackFailures.values()].reduce((a, b) => a + b, 0)}`,
    trackFailures
  )

  const refusedTotal = byClass.get('refused') ?? 0
  const refusedDev = bySplit.get('dev: refused') ?? 0
  if (refusedTotal === 0) {
    console.log(
      'NOTE: no refused ride in this export. Pass mark 1 (zero false validations) cannot be tested on it.'
    )
  } else if (refusedDev === 0) {
    console.log(
      `NOTE: the dev share has no refused ride (${refusedTotal} in all: with one only, it stays held out).`
    )
  } else if (refusedDev === refusedTotal) {
    console.log(
      'NOTE: every refused ride is in the dev share, so the held-out share cannot test pass mark 1.'
    )
  }
  console.log('')
  console.log(
    `dev      ${devMeta.rides} rides  ${devDir}   (private; may be handed to the validator's developers)`
  )
  console.log(`heldout  ${heldoutMeta.rides} rides  ${heldoutDir}   (stays on this machine)`)
  console.log(
    `salt     ${saltPath}   (keep with the held-out share; reuse it to keep the same split)`
  )
}

main().catch((err) => {
  console.error(`Export failed: ${redact(err instanceof Error ? err.message : String(err))}`)
  process.exit(1)
})

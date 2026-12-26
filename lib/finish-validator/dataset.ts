/**
 * The scoring dataset: real (or, for dry runs, invented) rides with the track
 * the rider submitted and the organizer's final ruling, laid out on disk so
 * the validator can be scored with no network and no database.
 *
 * Layout and privacy rules: docs/finish-validator-scoring.md.
 * Node only (reads and writes files). Not exported from ./index.
 */
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NominalDistance } from '@/lib/brmTimes'
import type { RideSpec, RoutePoint } from './types'

export const DATASET_FORMAT_VERSION = 1

export type DatasetSplit = 'dev' | 'heldout'
export type DatasetKind = 'real' | 'synthetic'

/** `meta.json`: what the directory is. */
export interface DatasetMeta {
  formatVersion: number
  /** 'synthetic' rides are invented: they find bugs, they are never a score. */
  kind: DatasetKind
  split: DatasetSplit
  season: number | null
  createdAt: string
  rides: number
  /** Share of rides asked for in the dev split when the export was made. */
  devShare?: number
  note?: string
}

/** How the organizer's ruling is known to be the organizer's. See scoring.ts. */
export type RulingBasis =
  /** `results.organizer_edited_at` is set. */
  | 'organizer_stamp'
  /** The row was never submitted by the rider nor pre-filled by the card: an organizer typed it. */
  | 'organizer_entered'
  /** The audit log shows an admin updated the row after the rider submitted. */
  | 'audit_log'
  /** The event's results were sent to ACP: the organizer let the row stand. */
  | 'event_submitted'
  /** Nothing shows an organizer has looked at it yet. */
  | 'none'

export interface DatasetRuling {
  /** `results.status` as stored: pending, finished, dnf, dns, otl or dq. */
  status: string
  /** `results.finish_time` as stored (elapsed "HH:MM"), null when there is none. */
  finishTime: string | null
  /** True when an organizer wrote the row (stamp, own entry, or audit log). */
  organizerEdited: boolean
  /** True when the event's results have been sent to ACP. */
  eventSubmitted: boolean
  /** True when the rider sent the result through their own link. */
  riderSubmitted: boolean
  basis: RulingBasis
  /** The organizer's note on the result, when there is one. */
  note?: string
}

export interface DatasetCheckin {
  /** Index into `spec.controls` (ride order). */
  controlIndex: number
  /** `control_checkins.checked_in_at`, epoch ms. */
  at: number
  /** gps, manual or admin. */
  method: string
}

export interface DatasetTrackRef {
  /** Path relative to the dataset directory (always under `tracks/`), null when there is no file. */
  file: string | null
  /** Where a submitted link pointed: the provider from `classifyTrackLink` only. Never the URL. */
  link: string | null
  /** Why there is no usable file, in plain words. */
  unavailableReason?: string
}

export interface DatasetEvent {
  type: string
  nominalKm: number
  routeKm: number | null
  /** Official start of the ride being claimed, epoch ms. Null when no spec could be built. */
  startAt: number | null
  direction: string
  startOffsetKm: number | null
  /** True when the rider rode an approved pre-ride on another day. */
  preRide?: boolean
}

/** A ride as scoring code sees it. */
export interface DatasetRide {
  /** Opaque: a salted hash of the result id. Never a name, an email or a rider id. */
  rideId: string
  split: DatasetSplit
  event: DatasetEvent
  /** Null when the ride's route or controls could not be built; `specError` says why. */
  spec: RideSpec | null
  specError?: string
  routeSource: 'rwgps' | 'stored_geometry' | 'synthetic' | null
  /** Where the controls came from: 'event_controls', 'rwgps' (read live) or 'none'. */
  controlsSource?: string
  track: DatasetTrackRef
  /** Elapsed minutes the rider typed, when the row is still as the rider wrote it. */
  submittedElapsedMin: number | null
  ruling: DatasetRuling
  checkins?: DatasetCheckin[]
}

/** One line of `rides.jsonl`: the ride with its route line replaced by a reference. */
export type DatasetRideRecord = Omit<DatasetRide, 'spec'> & {
  spec: (Omit<RideSpec, 'route'> & { routeRef: string }) | null
}

/** `routes/<hash>.json`: each point as [lat, lng, km]. */
export interface DatasetRouteFile {
  points: [number, number, number][]
}

// ---------------------------------------------------------------- pure helpers

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** The opaque id of a ride: stable for one salt, meaningless without it. */
export function rideIdFor(resultId: string, salt: string): string {
  return sha256Hex(`ride:${salt}:${resultId}`).slice(0, 16)
}

/** A number in [0, 1) that decides the split: stable for one salt and result. */
export function splitFraction(resultId: string, salt: string): number {
  return parseInt(sha256Hex(`split:${salt}:${resultId}`).slice(0, 12), 16) / 2 ** 48
}

/**
 * Deterministic dev / held-out split.
 *
 * A ride goes to dev when its salted hash falls under `devShare`, so a later
 * export with the same salt keeps every ride where it was. The split is
 * stratified: within each `stratum` that has two rides or more and none in
 * dev by the hash alone, the ride with the lowest hash is moved to dev, so the
 * dev share has (for example) a refused ride whenever the export has two.
 */
export function assignSplits(
  rides: { key: string; stratum: string }[],
  salt: string,
  devShare: number
): Map<string, DatasetSplit> {
  const out = new Map<string, DatasetSplit>()
  const byStratum = new Map<string, { key: string; f: number }[]>()
  for (const r of rides) {
    const f = splitFraction(r.key, salt)
    out.set(r.key, f < devShare ? 'dev' : 'heldout')
    const list = byStratum.get(r.stratum) ?? []
    list.push({ key: r.key, f })
    byStratum.set(r.stratum, list)
  }
  if (devShare <= 0) return out
  for (const list of byStratum.values()) {
    if (list.length < 2) continue
    if (list.some((r) => out.get(r.key) === 'dev')) continue
    const lowest = list.reduce((a, b) => (b.f < a.f || (b.f === a.f && b.key < a.key) ? b : a))
    out.set(lowest.key, 'dev')
  }
  return out
}

export function encodeRoute(route: RoutePoint[]): { ref: string; text: string } {
  const file: DatasetRouteFile = { points: route.map((p) => [p.lat, p.lng, p.km]) }
  const text = JSON.stringify(file)
  return { ref: sha256Hex(text).slice(0, 16), text }
}

export function decodeRoute(text: string): RoutePoint[] {
  const file = JSON.parse(text) as DatasetRouteFile
  if (!file || !Array.isArray(file.points)) throw new Error('Route file has no points')
  return file.points.map(([lat, lng, km]) => ({ lat, lng, km }))
}

const GPX_PRIVATE_ELEMENTS = ['metadata', 'author', 'name', 'desc', 'cmt', 'link']
const TCX_PRIVATE_ELEMENTS = ['Author', 'Notes', 'UnitId']

function stripElements(xml: string, names: string[]): string {
  let out = xml
  for (const name of names) {
    const tag = `(?:[\\w.-]+:)?${name}`
    // Paired first (non-greedy, so one element at a time), then self-closing.
    out = out.replace(new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?</${tag}\\s*>`, 'g'), '')
    out = out.replace(new RegExp(`<${tag}(?:\\s[^>]*)?/>`, 'g'), '')
  }
  return out
}

/**
 * Removes the parts of a GPX file that name the rider or describe the
 * activity: `<metadata>`, `<author>`, `<name>`, `<desc>`, `<cmt>` and `<link>`
 * elements anywhere in the file. Positions and times are untouched, which is
 * all the validator reads. The points themselves still say where the rider
 * was: a stripped file is still private.
 */
export function stripGpxMetadata(xml: string): string {
  return stripElements(xml, GPX_PRIVATE_ELEMENTS)
}

/** The same for TCX: `<Author>`, `<Notes>` and the device serial `<UnitId>`. */
export function stripTcxMetadata(xml: string): string {
  return stripElements(xml, TCX_PRIVATE_ELEMENTS)
}

/** Elapsed "H:MM", "HH:MM" or "HHH:MM" (seconds tolerated) to minutes; null when it is not a time. */
export function parseElapsedMin(text: string | null | undefined): number | null {
  if (!text) return null
  const m = /^\s*(\d{1,3}):([0-5]\d)(?::([0-5]\d))?\s*$/.exec(text)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0)
}

export function toRecord(ride: DatasetRide): {
  record: DatasetRideRecord
  route?: { ref: string; text: string }
} {
  if (!ride.spec) return { record: { ...ride, spec: null } }
  const { route, ...rest } = ride.spec
  const encoded = encodeRoute(route)
  return { record: { ...ride, spec: { ...rest, routeRef: encoded.ref } }, route: encoded }
}

// ------------------------------------------------------------------------ files

const RIDES_FILE = 'rides.jsonl'
const META_FILE = 'meta.json'

/** Only plain names under `tracks/`: a dataset from elsewhere cannot point outside itself. */
function safeTrackPath(dir: string, file: string): string {
  if (!/^tracks\/[A-Za-z0-9._-]+$/.test(file) || file.includes('..')) {
    throw new Error(`Track path "${file}" is not a plain file under tracks/`)
  }
  return join(dir, file)
}

export interface DatasetTrackFile {
  /** File name under `tracks/`, e.g. `<rideId>.gpx`. */
  name: string
  bytes: Uint8Array
}

export interface DatasetWriter {
  /** Appends one ride; `track` is the bytes of its file, when it has one. */
  add(ride: DatasetRide, track?: DatasetTrackFile): void
  /** Writes meta.json and returns it. Until this is called the directory is not a readable dataset. */
  close(): DatasetMeta
}

/**
 * Starts a dataset directory from scratch (rides.jsonl, routes/, tracks/) and
 * writes rides one at a time, so an export never holds every track in memory.
 */
export function openDatasetWriter(
  dir: string,
  meta: Omit<DatasetMeta, 'formatVersion' | 'rides'>
): DatasetWriter {
  mkdirSync(join(dir, 'routes'), { recursive: true })
  mkdirSync(join(dir, 'tracks'), { recursive: true })
  const ridesPath = join(dir, RIDES_FILE)
  writeFileSync(ridesPath, '')
  const routesWritten = new Set<string>()
  const ids = new Set<string>()
  return {
    add(ride, track) {
      if (ride.split !== meta.split) {
        throw new Error(
          `Ride ${ride.rideId} is "${ride.split}" but the directory is "${meta.split}"`
        )
      }
      if (ids.has(ride.rideId)) throw new Error(`Ride ${ride.rideId} was added twice`)
      ids.add(ride.rideId)
      let trackRef = ride.track
      if (track) {
        const file = `tracks/${track.name}`
        writeFileSync(safeTrackPath(dir, file), track.bytes)
        trackRef = { ...ride.track, file }
      } else if (ride.track.file) {
        throw new Error(`Ride ${ride.rideId} names a track file but no bytes were given`)
      }
      const { record, route } = toRecord({ ...ride, track: trackRef })
      if (route && !routesWritten.has(route.ref)) {
        writeFileSync(join(dir, 'routes', `${route.ref}.json`), route.text)
        routesWritten.add(route.ref)
      }
      appendFileSync(ridesPath, JSON.stringify(record) + '\n')
    },
    close() {
      const full: DatasetMeta = { formatVersion: DATASET_FORMAT_VERSION, ...meta, rides: ids.size }
      writeFileSync(join(dir, META_FILE), JSON.stringify(full, null, 2) + '\n')
      return full
    },
  }
}

/**
 * Writes a whole dataset directory at once. `tracks` holds the bytes of each
 * ride's file by ride id; a ride whose `track.file` is set must have an entry.
 */
export function writeDataset(
  dir: string,
  meta: Omit<DatasetMeta, 'formatVersion' | 'rides'>,
  rides: DatasetRide[],
  tracks: Map<string, DatasetTrackFile>
): DatasetMeta {
  const writer = openDatasetWriter(dir, meta)
  for (const ride of rides) writer.add(ride, tracks.get(ride.rideId))
  return writer.close()
}

export interface Dataset {
  dir: string
  meta: DatasetMeta
  rides: DatasetRide[]
}

export function readDataset(dir: string): Dataset {
  const metaPath = join(dir, META_FILE)
  const ridesPath = join(dir, RIDES_FILE)
  if (!existsSync(metaPath) || !existsSync(ridesPath)) {
    throw new Error(`${dir} is not a dataset directory: meta.json or rides.jsonl is missing`)
  }
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as DatasetMeta
  if (meta.formatVersion !== DATASET_FORMAT_VERSION) {
    throw new Error(
      `Dataset format ${meta.formatVersion} is not the format this code reads (${DATASET_FORMAT_VERSION})`
    )
  }
  const routes = new Map<string, RoutePoint[]>()
  const rides: DatasetRide[] = []
  const lines = readFileSync(ridesPath, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (!line.trim()) return
    let record: DatasetRideRecord
    try {
      record = JSON.parse(line) as DatasetRideRecord
    } catch {
      throw new Error(`rides.jsonl line ${i + 1} is not JSON`)
    }
    if (!record.spec) {
      rides.push({ ...record, spec: null })
      return
    }
    const { routeRef, ...rest } = record.spec
    if (!/^[0-9a-f]{8,64}$/.test(routeRef)) {
      throw new Error(`rides.jsonl line ${i + 1} has a bad route reference`)
    }
    let route = routes.get(routeRef)
    if (!route) {
      route = decodeRoute(readFileSync(join(dir, 'routes', `${routeRef}.json`), 'utf8'))
      routes.set(routeRef, route)
    }
    rides.push({
      ...record,
      spec: { ...rest, nominalKm: rest.nominalKm as NominalDistance, route },
    })
  })
  return { dir, meta, rides }
}

/** The bytes of a ride's track file, or null when the ride has none. */
export function readTrackBytes(dir: string, ride: DatasetRide): Uint8Array | null {
  if (!ride.track.file) return null
  const path = safeTrackPath(dir, ride.track.file)
  if (!existsSync(path)) return null
  return new Uint8Array(readFileSync(path))
}

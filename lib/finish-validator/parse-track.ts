/**
 * Entry point for reading whatever file a rider uploads: works out the format
 * from the content (the extension is only a fallback), decodes it and hands it
 * to the right reader. Synchronous, and safe in Node and in the browser.
 * See docs/finish-validator.md.
 */
import { looksLikeFit, parseFit } from './parse-fit'
import { parseGpx, parseTcx } from './parse-gpx'
import type { ParsedTrack, TrackFormat } from './types'

const ACCEPTED = 'GPX, TCX or FIT'

/** How much of the start of a text file is looked at to tell GPX from TCX. */
const SNIFF_BYTES = 8192

/** Web pages and KML are XML-like but are neither GPX nor TCX. */
const OTHER_MARKUP = /<(?:!doctype\s+html|html[\s>]|kml[\s>])/i

function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  const text = new TextDecoder('utf-8').decode(bytes)
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function extensionOf(fileName: string | undefined): string {
  if (!fileName) return ''
  const m = /\.([A-Za-z0-9]+)\s*$/.exec(fileName)
  return m ? m[1].toLowerCase() : ''
}

/** Works out the format from the content, or null when it is none of the three. */
export function sniffTrackFormat(bytes: Uint8Array, fileName?: string): TrackFormat | null {
  if (looksLikeFit(bytes, 0)) return 'fit'
  const head = decodeText(bytes.subarray(0, Math.min(bytes.length, SNIFF_BYTES)))
  const gpx = /<(?:[\w.-]+:)?gpx[\s>]/i.exec(head)
  const tcx = /<(?:[\w.-]+:)?TrainingCenterDatabase[\s>]/i.exec(head)
  if (gpx && tcx) return gpx.index < tcx.index ? 'gpx' : 'tcx'
  if (gpx) return 'gpx'
  if (tcx) return 'tcx'
  // The content does not say. Trust the extension only for text that looks like XML,
  // so a renamed photo or web page is not fed to a reader.
  const ext = extensionOf(fileName)
  if ((ext === 'gpx' || ext === 'tcx') && /^\s*</.test(head) && !OTHER_MARKUP.test(head)) {
    return ext
  }
  return null
}

/**
 * Reads a rider's file. Throws an `Error` with a plain message when the file
 * is not one of the accepted formats.
 */
export function parseTrackFile(bytes: Uint8Array, fileName?: string): ParsedTrack {
  if (bytes.length === 0) {
    throw new Error(`This file is empty. Please upload the ${ACCEPTED} file of your ride.`)
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    throw new Error(
      `This file is compressed (gzip). Please unzip it and upload the ${ACCEPTED} file inside.`
    )
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] <= 0x07 && bytes[3] <= 0x08) {
    throw new Error(
      `This file is a zip archive. Please unzip it and upload the ${ACCEPTED} file inside.`
    )
  }
  const format = sniffTrackFormat(bytes, fileName)
  if (format === 'fit') return parseFit(bytes)
  if (format === 'gpx') return parseGpx(decodeText(bytes))
  if (format === 'tcx') return parseTcx(decodeText(bytes))

  const head = decodeText(bytes.subarray(0, Math.min(bytes.length, SNIFF_BYTES)))
  if (/<kml[\s>]/i.test(head)) {
    throw new Error(
      `This is a KML file, which cannot be checked. Please export the ride as ${ACCEPTED}.`
    )
  }
  if (/<(?:!doctype\s+html|html[\s>])/i.test(head)) {
    throw new Error(
      `This is a web page, not a ride recording. Please export the ride as ${ACCEPTED} and upload that file.`
    )
  }
  throw new Error(
    `This file is not a ride recording we can read. The formats accepted are ${ACCEPTED}.`
  )
}

function firstTime(track: ParsedTrack): number | null {
  for (const p of track.points) if (p.t !== null) return p.t
  return null
}

function lastTime(track: ParsedTrack): number | null {
  for (let i = track.points.length - 1; i >= 0; i--) {
    const t = track.points[i].t
    if (t !== null) return t
  }
  return null
}

/**
 * Joins the files of a ride that a device split in several parts, in order of
 * each file's first time. Planned lines are never mixed into a recording:
 * when at least one file is a recording, files that are only a route are left
 * out with a warning. Points are not re-sorted or de-duplicated.
 */
export function mergeTracks(tracks: ParsedTrack[]): ParsedTrack {
  if (tracks.length === 0) throw new Error('There is no file to read.')
  if (tracks.length === 1) {
    const only = tracks[0]
    return { ...only, points: only.points.slice(), warnings: only.warnings.slice() }
  }

  const anyRecording = tracks.some((t) => t.kind === 'track')
  const used = anyRecording ? tracks.filter((t) => t.kind === 'track') : tracks.slice()
  const leftOut = tracks.length - used.length

  // Stable sort: files with no time at all keep their given order, after the timed ones.
  const ordered = used
    .map((track, index) => ({ track, index, first: firstTime(track) }))
    .sort((a, b) => {
      if (a.first === null && b.first === null) return a.index - b.index
      if (a.first === null) return 1
      if (b.first === null) return -1
      return a.first - b.first || a.index - b.index
    })
    .map((x) => x.track)

  const points: ParsedTrack['points'] = []
  const warnings: string[] = []
  let overlap = false
  let previousEnd: number | null = null
  for (const track of ordered) {
    const first = firstTime(track)
    if (first !== null && previousEnd !== null && first < previousEnd) overlap = true
    const last = lastTime(track)
    if (last !== null && (previousEnd === null || last > previousEnd)) previousEnd = last
    for (const p of track.points) points.push(p)
    for (const w of track.warnings) if (!warnings.includes(w)) warnings.push(w)
  }
  // Warnings of the files left out still matter to a person reading the result.
  for (const track of tracks) {
    if (ordered.includes(track)) continue
    for (const w of track.warnings) if (!warnings.includes(w)) warnings.push(w)
  }
  warnings.push(`${ordered.length} files were joined into one ride, in order of their start times.`)
  if (leftOut > 0) {
    warnings.push(
      `${leftOut === 1 ? '1 file was' : `${leftOut} files were`} left out because ${leftOut === 1 ? 'it holds' : 'they hold'} a planned route, not a recording.`
    )
  }
  if (overlap) {
    warnings.push('The files overlap in time, so the same stretch may be recorded twice.')
  }

  return {
    format: ordered[0].format,
    kind: anyRecording ? 'track' : 'route',
    points,
    name: ordered.find((t) => t.name !== null)?.name ?? null,
    creator: ordered.find((t) => t.creator !== null)?.creator ?? null,
    warnings,
  }
}

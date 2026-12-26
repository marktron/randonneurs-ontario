/**
 * Which ride files a rider may upload with a result, and how they are told
 * apart. Pure, shared by the submission form (which looks at the file's
 * content) and the server action (which only sees its name and type).
 * See docs/file-uploads.md, "Rider Submissions Bucket".
 */
import { sniffTrackFormat } from './parse-track'
import type { TrackFormat } from './types'

/** Extensions offered in the file picker. `.xml` is a GPX or TCX saved under a generic name. */
export const TRACK_UPLOAD_EXTENSIONS = ['gpx', 'tcx', 'fit', 'xml'] as const
export const TRACK_UPLOAD_ACCEPT = '.gpx,.tcx,.fit,.xml'

/**
 * The media type each format is stored under. Browsers report FIT as
 * `application/octet-stream` (or nothing), so the form sets the type from
 * the content. The bucket's allowlist carries the same values
 * (supabase/migrations/*_rider_submissions_accept_fit_tcx.sql).
 */
export const TRACK_UPLOAD_MIME: Record<TrackFormat, string> = {
  gpx: 'application/gpx+xml',
  tcx: 'application/vnd.garmin.tcx+xml',
  fit: 'application/vnd.ant.fit',
}

/** Every media type the server accepts for a ride file. */
export const TRACK_UPLOAD_CONTENT_TYPES: readonly string[] = [
  TRACK_UPLOAD_MIME.gpx,
  'application/xml',
  'text/xml',
  TRACK_UPLOAD_MIME.tcx,
  TRACK_UPLOAD_MIME.fit,
]

/** How much of the start of a file the form reads to recognise it. */
export const TRACK_SNIFF_BYTES = 8192

export const TRACK_UPLOAD_HINT = 'Please upload the GPX, FIT or TCX file of your ride.'

function extensionOf(fileName: string): string {
  const m = /\.([A-Za-z0-9]+)\s*$/.exec(fileName ?? '')
  return m ? m[1].toLowerCase() : ''
}

/**
 * Server-side check on a ride upload's name and declared type. A FIT file
 * must be declared as FIT and an XML one as XML, so the stored type never
 * contradicts the extension.
 */
export function isAllowedTrackUpload(fileName: string, contentType: string): boolean {
  if (!TRACK_UPLOAD_CONTENT_TYPES.includes(contentType)) return false
  const ext = extensionOf(fileName)
  if (!(TRACK_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) return false
  return (ext === 'fit') === (contentType === TRACK_UPLOAD_MIME.fit)
}

export type TrackUploadDetection =
  { ok: true; format: TrackFormat; contentType: string } | { ok: false; error: string }

/**
 * What a chosen file is, from the first bytes of its content (the name is
 * only a fallback). A photo, a zip or a web page is turned away here, before
 * anything is uploaded.
 */
export function detectTrackUpload(head: Uint8Array, fileName: string): TrackUploadDetection {
  const format = sniffTrackFormat(head, fileName)
  if (!format) {
    return {
      ok: false,
      error: `This file is not a ride recording we can read. ${TRACK_UPLOAD_HINT}`,
    }
  }
  const ext = extensionOf(fileName)
  // The stored name keeps the rider's extension, so it has to agree with the content.
  const agrees = format === 'fit' ? ext === 'fit' : ext !== 'fit' && ext !== ''
  if (!agrees || !(TRACK_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      error: `This looks like a ${format.toUpperCase()} file, but its name does not end in .${format}. Rename it to end in .${format} and upload it again.`,
    }
  }
  return { ok: true, format, contentType: TRACK_UPLOAD_MIME[format] }
}

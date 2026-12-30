/**
 * Reads a Randonneurs USA member results page into rides for
 * `external_results`. Pure: no I/O. See docs/external-results.md.
 *
 * RUSA offers no export, so this parses the HTML of
 * `https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=<id>`. One table holds every
 * year; each ride is a `<TR class='individual-ride-result'>`. The columns are
 * Cert No., Type, Km, Climbing, Date, Region, Route, Time, but RUSA leaves
 * Climbing out for a member with no climbing data, so cells are found by their
 * column heading, never by position.
 */
import type { ExternalEventType } from './types'

export const RUSA_ORGANIZER = 'Randonneurs USA'

export interface RusaRide {
  /** RUSA's certificate number, e.g. `176454` or `RUSA-T119979`. */
  homologationNumber: string | null
  /** RUSA's type code as printed, e.g. `ACPB`. */
  rusaType: string
  eventType: ExternalEventType
  /** Null when the Km cell has no number. */
  distanceKm: number | null
  /** `YYYY-MM-DD`; null when the Date cell is not a date. */
  date: string | null
  /** e.g. `FL: Southern`. Permanents have none. */
  region: string | null
  /** RUSA's route name. Empty when RUSA prints `?`. */
  eventName: string
  /** `HH:MM` with hours not capped at 24; null when missing. */
  finishTime: string | null
}

export interface RusaResultsPage {
  /** The page's own header, e.g. `DOE, Jane Q`. Lets an admin check the match. */
  memberName: string | null
  rides: RusaRide[]
}

/**
 * The canonical results URL for a pasted RUSA link, or null when it is not a
 * member results link. The caller fetches the returned URL, never the pasted
 * one, so the request can only ever go to this one rusa.org script.
 */
export function rusaResultsUrl(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.hostname !== 'rusa.org' && url.hostname !== 'www.rusa.org') return null
  if (url.pathname !== '/cgi-bin/resultsearch_PF.pl') return null
  const mid = url.searchParams.get('mid') ?? ''
  if (!/^\d{1,9}$/.test(mid)) return null
  return `https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=${mid}&sortby=date`
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole
    }
    return ENTITIES[body.toLowerCase()] ?? whole
  })
}

/** Cell text: tags become spaces (so `1000<div>Unpaved: 3</div>` splits), entities decoded. */
function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * RUSA's type code as one of our four types. A permanent is recognised by its
 * route link or certificate prefix, because its type code (`RUSAT`) says
 * nothing a reader could guess. `RUSAP` is a populaire, not a permanent.
 */
function eventTypeOf(
  rusaType: string,
  routeCellHtml: string,
  cert: string | null,
  distanceKm: number | null
): ExternalEventType {
  if (/permview/i.test(routeCellHtml) || /^RUSA-T/i.test(cert ?? '')) return 'permanent'
  if (/F$/.test(rusaType)) return 'fleche'
  if (rusaType === 'RUSAP') return 'populaire'
  if (distanceKm !== null && distanceKm < 200) return 'populaire'
  return 'brevet'
}

/** A flèche prints `min 360 actual 376`: the distance ridden is the actual one. */
function distanceOf(text: string): number | null {
  const match = text.match(/actual\s+(\d{2,4})/i) ?? text.match(/\d{2,4}/)
  if (!match) return null
  return parseInt(match[1] ?? match[0], 10)
}

function dateOf(text: string): string | null {
  const match = text.match(/^(\d{4})\/(\d{2})\/(\d{2})$/)
  if (!match) return null
  const [, y, m, d] = match
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  // Reject 2026/02/31 and the like: Date rolls them over to another day.
  if (date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null
  return `${y}-${m}-${d}`
}

function timeOf(text: string): string | null {
  const match = text.match(/^(\d{1,3}):([0-5]\d)$/)
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null
}

const COLUMNS = {
  cert: /^cert/i,
  type: /^type/i,
  km: /^km/i,
  date: /^date/i,
  region: /^region/i,
  route: /^route/i,
  time: /^time/i,
} as const
type Column = keyof typeof COLUMNS

/**
 * Where each column sits, from the table's heading row. Null when a column is
 * missing: reading a neighbouring cell instead would import wrong rides.
 */
function columnIndexes(html: string): Record<Column, number> | null {
  const head = html.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i)
  if (!head) return null
  const headings = [...head[1].matchAll(/<TH\b[^>]*>([\s\S]*?)<\/TH>/gi)].map((h) => cellText(h[1]))
  const indexes = {} as Record<Column, number>
  for (const column of Object.keys(COLUMNS) as Column[]) {
    const index = headings.findIndex((heading) => COLUMNS[column].test(heading))
    if (index === -1) return null
    indexes[column] = index
  }
  return indexes
}

export function parseRusaResults(html: string): RusaResultsPage {
  const header = html.match(/<B>([^<]{1,120})<\/B>\s*\|[^|<]*\|\s*\d+/i)
  const memberName = header ? cellText(header[1]) || null : null

  const rides: RusaRide[] = []
  const at = columnIndexes(html)
  if (!at) return { memberName, rides }
  const lastColumn = Math.max(...Object.values(at))
  const rowPattern =
    /<TR[^>]*class=['"]individual-ride-result['"][^>]*>([\s\S]*?)(?=<TR\b|<\/TABLE|$)/gi
  for (const row of html.matchAll(rowPattern)) {
    const cells = [...row[1].matchAll(/<TD\b[^>]*>([\s\S]*?)<\/TD>/gi)].map((c) => c[1])
    if (cells.length <= lastColumn) continue

    const cert = cellText(cells[at.cert]) || null
    const rusaType = cellText(cells[at.type]).split(' ')[0].toUpperCase()
    const distanceKm = distanceOf(cellText(cells[at.km]))
    const route = cellText(cells[at.route])

    rides.push({
      homologationNumber: cert,
      rusaType,
      eventType: eventTypeOf(rusaType, cells[at.route], cert, distanceKm),
      distanceKm,
      date: dateOf(cellText(cells[at.date])),
      region: cellText(cells[at.region]) || null,
      eventName: route === '?' ? '' : route,
      finishTime: timeOf(cellText(cells[at.time])),
    })
  }

  return { memberName, rides }
}

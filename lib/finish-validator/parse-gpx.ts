/**
 * GPX and TCX readers for the finish validator.
 *
 * Pure string scanning: no DOMParser and no library, so the same code runs in
 * Node (server actions, scripts) and in the browser. The reader is tolerant of
 * the things real exports do (prefixes, CDATA, BOM, CRLF, cut-off files) but
 * strict about values: a coordinate or a time it cannot read exactly is
 * dropped with a warning, never guessed. Points stay in file order.
 * See docs/finish-validator.md.
 */
import type { ParsedTrack, TrackPoint } from './types'

// ---------------------------------------------------------------------------
// Minimal XML scanner
// ---------------------------------------------------------------------------

interface XmlHandler {
  /** When true the scanner reports character data through `text`. */
  wantText: boolean
  /** `name` is the lower-cased local name (prefix removed). Attributes are `src.slice(attrStart, attrEnd)`. */
  open(name: string, attrStart: number, attrEnd: number): void
  close(name: string): void
  text(chunk: string): void
}

const ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g

function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s
  return s.replace(ENTITY, (whole, body: string) => {
    switch (body) {
      case 'amp':
        return '&'
      case 'lt':
        return '<'
      case 'gt':
        return '>'
      case 'quot':
        return '"'
      case 'apos':
        return "'"
    }
    const code =
      body.charCodeAt(1) === 120 /* x */ ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole
    try {
      return String.fromCodePoint(code)
    } catch {
      return whole
    }
  })
}

function isNameEnd(c: number): boolean {
  // whitespace, '/', '>'
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 47 || c === 62
}

/**
 * Walks the tags of `src` once, calling the handler. Returns false when the
 * text ends in the middle of a tag, comment or CDATA section (a cut-off file).
 */
function scanXml(src: string, h: XmlHandler): boolean {
  const n = src.length
  let i = 0
  while (i < n) {
    const lt = src.indexOf('<', i)
    if (lt < 0) {
      if (h.wantText) h.text(decodeEntities(src.slice(i)))
      return true
    }
    if (h.wantText && lt > i) h.text(decodeEntities(src.slice(i, lt)))
    const c = src.charCodeAt(lt + 1)

    if (c === 33 /* ! */) {
      if (src.startsWith('<!--', lt)) {
        const end = src.indexOf('-->', lt + 4)
        if (end < 0) return false
        i = end + 3
        continue
      }
      if (src.startsWith('<![CDATA[', lt)) {
        const end = src.indexOf(']]>', lt + 9)
        if (end < 0) return false
        if (h.wantText) h.text(src.slice(lt + 9, end))
        i = end + 3
        continue
      }
      // <!DOCTYPE ...> possibly with an internal subset in [ ]
      const gt = src.indexOf('>', lt + 2)
      if (gt < 0) return false
      const bracket = src.indexOf('[', lt + 2)
      if (bracket >= 0 && bracket < gt) {
        const end = src.indexOf(']>', bracket)
        if (end < 0) return false
        i = end + 2
      } else {
        i = gt + 1
      }
      continue
    }
    if (c === 63 /* ? */) {
      const end = src.indexOf('?>', lt + 2)
      if (end < 0) return false
      i = end + 2
      continue
    }

    const closing = c === 47 /* / */
    const nameStart = closing ? lt + 2 : lt + 1
    let p = nameStart
    let colon = -1
    while (p < n) {
      const ch = src.charCodeAt(p)
      if (isNameEnd(ch)) break
      if (ch === 58 /* : */) colon = p
      p++
    }
    if (p >= n) return false
    const nameEnd = p
    if (nameEnd === nameStart) {
      // A stray '<' that starts no tag: treat it as text and move on.
      if (h.wantText) h.text('<')
      i = lt + 1
      continue
    }
    // Find the closing '>' of the tag, ignoring any inside quoted attribute values.
    let quote = 0
    while (p < n) {
      const ch = src.charCodeAt(p)
      if (quote !== 0) {
        if (ch === quote) quote = 0
      } else if (ch === 34 || ch === 39) {
        quote = ch
      } else if (ch === 62) {
        break
      }
      p++
    }
    if (p >= n) return false
    const gt = p
    const name = src.slice(colon >= 0 ? colon + 1 : nameStart, nameEnd).toLowerCase()
    if (closing) {
      h.close(name)
    } else {
      const selfClosing = src.charCodeAt(gt - 1) === 47
      h.open(name, nameEnd, selfClosing ? gt - 1 : gt)
      if (selfClosing) h.close(name)
    }
    i = gt + 1
  }
  return true
}

function readAttr(src: string, start: number, end: number, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    src.slice(start, end)
  )
  if (!m) return null
  return decodeEntities(m[1] ?? m[2] ?? '')
}

// ---------------------------------------------------------------------------
// Value readers (strict)
// ---------------------------------------------------------------------------

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

function readNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null
  const s = raw.trim()
  if (!NUMBER.test(s)) return null
  const v = Number(s)
  return Number.isFinite(v) ? v : null
}

const TIME =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?\s*([Zz]|[+-]\d{2}(?::?\d{2})?)?$/

/**
 * Reads an ISO 8601 / xsd:dateTime instant. Returns null when the text is not
 * an exact, real date and time. `zoned` is false when no zone was written.
 */
export function parseXmlTime(raw: string): { t: number; zoned: boolean } | null {
  const m = TIME.exec(raw.trim())
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const h = Number(m[4])
  const mi = Number(m[5])
  const s = Number(m[6])
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null
  const ms = m[7] ? Number((m[7] + '00').slice(0, 3)) : 0
  let t = Date.UTC(y, mo - 1, d, h, mi, s, ms)
  const check = new Date(t)
  // Rejects dates the calendar does not have (30 February and the like).
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null
  }
  const zone = m[8]
  if (!zone) return { t, zoned: false }
  if (zone !== 'Z' && zone !== 'z') {
    const sign = zone.charCodeAt(0) === 45 ? -1 : 1
    const digits = zone.slice(1).replace(':', '')
    const zh = Number(digits.slice(0, 2))
    const zm = digits.length >= 4 ? Number(digits.slice(2, 4)) : 0
    if (zh > 14 || zm > 59) return null
    t -= sign * (zh * 60 + zm) * 60_000
  }
  return { t, zoned: true }
}

function validPosition(lat: number | null, lng: number | null): boolean {
  if (lat === null || lng === null) return false
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false
  if (lat === 0 && lng === 0) return false
  return true
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function cleanLabel(s: string | null): string | null {
  if (s === null) return null
  const t = s.replace(/\s+/g, ' ').trim()
  return t === '' ? null : t
}

// ---------------------------------------------------------------------------
// Shared bookkeeping
// ---------------------------------------------------------------------------

interface Counters {
  badPosition: number
  badTime: number
  noZone: number
  malformed: number
}

function qualityWarnings(c: Counters, what: string): string[] {
  const out: string[] = []
  if (c.badPosition > 0) {
    out.push(
      `${plural(c.badPosition, 'point was', 'points were')} left out because the position was missing, unreadable or impossible.`
    )
  }
  if (c.badTime > 0) {
    out.push(
      `${plural(c.badTime, 'point was', 'points were')} left out because the time could not be read.`
    )
  }
  if (c.malformed > 0) {
    out.push(
      `${plural(c.malformed, 'point was', 'points were')} left out because the ${what} is damaged around ${c.malformed === 1 ? 'it' : 'them'}.`
    )
  }
  if (c.noZone > 0) {
    out.push(
      `${plural(c.noZone, 'time has', 'times have')} no time zone and ${c.noZone === 1 ? 'was' : 'were'} read as UTC.`
    )
  }
  return out
}

const CUT_OFF = 'The file ends in the middle of its data, so it may be incomplete.'

// ---------------------------------------------------------------------------
// GPX
// ---------------------------------------------------------------------------

type GpxPointKind = 'trkpt' | 'rtept' | 'wpt'

interface OpenPoint {
  kind: GpxPointKind
  depth: number
  lat: number | null
  lng: number | null
  time: string | null
  ele: string | null
}

interface Capture {
  depth: number
  target: 'time' | 'ele' | 'name'
  buf: string
}

/**
 * Reads a GPX 1.0 / 1.1 file. Track points are used when the file has any;
 * otherwise route points, otherwise waypoints (both kind 'route').
 * Throws when the text is not GPX at all.
 */
export function parseGpx(text: string): ParsedTrack {
  const src = stripBom(text)
  const stack: string[] = []
  const lists: Record<GpxPointKind, TrackPoint[]> = { trkpt: [], rtept: [], wpt: [] }
  const seen: Record<GpxPointKind, number> = { trkpt: 0, rtept: 0, wpt: 0 }
  const counters: Record<GpxPointKind, Counters> = {
    trkpt: { badPosition: 0, badTime: 0, noZone: 0, malformed: 0 },
    rtept: { badPosition: 0, badTime: 0, noZone: 0, malformed: 0 },
    wpt: { badPosition: 0, badTime: 0, noZone: 0, malformed: 0 },
  }
  const names: Record<string, string | null> = { metadata: null, trk: null, rte: null, gpx: null }
  let sawGpx = false
  let creator: string | null = null
  let cur: OpenPoint | null = null
  let cap: Capture | null = null
  let capNameOwner = ''

  const finish = (p: OpenPoint) => {
    const c = counters[p.kind]
    if (!validPosition(p.lat, p.lng)) {
      c.badPosition++
      return
    }
    let t: number | null = null
    if (p.time !== null && p.time.trim() !== '') {
      const parsed = parseXmlTime(p.time)
      if (!parsed) {
        c.badTime++
        return
      }
      t = parsed.t
      if (!parsed.zoned) c.noZone++
    }
    const point: TrackPoint = { lat: p.lat as number, lng: p.lng as number, t }
    const ele = readNumber(p.ele)
    if (ele !== null) point.ele = ele
    lists[p.kind].push(point)
  }

  const handler: XmlHandler = {
    wantText: false,
    open(name, a0, a1) {
      const depth = stack.length
      if (name === 'gpx' && !sawGpx) {
        sawGpx = true
        creator = cleanLabel(readAttr(src, a0, a1, 'creator'))
      } else if (name === 'trkpt' || name === 'rtept' || name === 'wpt') {
        if (cur) {
          // A point opened inside an unfinished point: the outer one cannot be trusted.
          counters[cur.kind].malformed++
          cap = null
          handler.wantText = false
        }
        seen[name]++
        cur = {
          kind: name,
          depth,
          lat: readNumber(readAttr(src, a0, a1, 'lat')),
          lng: readNumber(readAttr(src, a0, a1, 'lon')),
          time: null,
          ele: null,
        }
      } else if (cur && !cap && depth === cur.depth + 1 && (name === 'time' || name === 'ele')) {
        if (cur[name] === null) {
          cap = { depth, target: name, buf: '' }
          handler.wantText = true
        }
      } else if (!cur && !cap && name === 'name' && depth > 0) {
        const parent = stack[depth - 1]
        if (parent in names && names[parent] === null) {
          cap = { depth, target: 'name', buf: '' }
          capNameOwner = parent
          handler.wantText = true
        }
      }
      stack.push(name)
    },
    close(name) {
      const idx = stack.lastIndexOf(name)
      if (idx < 0) return
      stack.length = idx
      if (cap && idx <= cap.depth) {
        if (idx === cap.depth) {
          if (cap.target === 'name') names[capNameOwner] = cleanLabel(cap.buf)
          else if (cur) cur[cap.target] = cap.buf
        }
        cap = null
        handler.wantText = false
      }
      if (cur && idx <= cur.depth) {
        if (idx === cur.depth) finish(cur)
        else counters[cur.kind].malformed++
        cur = null
      }
    },
    text(chunk) {
      if (cap) cap.buf += chunk
    },
  }

  const complete = scanXml(src, handler)
  const openAtEnd = cur as OpenPoint | null
  if (openAtEnd) counters[openAtEnd.kind].malformed++

  const total = seen.trkpt + seen.rtept + seen.wpt
  if (!sawGpx && total === 0) {
    throw new Error('This is not a GPX file: it has no <gpx> element and no track points.')
  }

  const warnings: string[] = []
  let kind: ParsedTrack['kind']
  let used: GpxPointKind
  if (seen.trkpt > 0) {
    used = 'trkpt'
    const points = lists.trkpt
    if (points.some((p) => p.t !== null)) {
      kind = 'track'
      const untimed = points.reduce((k, p) => k + (p.t === null ? 1 : 0), 0)
      if (untimed > 0) {
        warnings.push(`${plural(untimed, 'point has', 'points have')} no time.`)
      }
    } else {
      kind = 'route'
      if (points.length > 0) {
        warnings.push(
          'None of the points in this file has a time, so it is a planned route line and not a recording of a ride.'
        )
      }
    }
  } else {
    used = seen.rtept > 0 ? 'rtept' : 'wpt'
    kind = 'route'
    if (total > 0) {
      warnings.push(
        used === 'rtept'
          ? 'This file holds a planned route and no recorded track.'
          : 'This file holds only waypoints and no recorded track.'
      )
    } else {
      warnings.push('This file has no points.')
    }
  }
  warnings.push(...qualityWarnings(counters[used], 'file'))
  if (!complete || stack.length > 0 || openAtEnd) warnings.push(CUT_OFF)

  return {
    format: 'gpx',
    kind,
    points: lists[used],
    name: names.metadata ?? names.trk ?? names.rte ?? names.gpx,
    creator,
    warnings,
  }
}

// ---------------------------------------------------------------------------
// TCX
// ---------------------------------------------------------------------------

interface OpenTrackpoint {
  depth: number
  inCourse: boolean
  time: string | null
  lat: string | null
  lng: string | null
  ele: string | null
}

type TcxTarget = 'time' | 'lat' | 'lng' | 'ele' | 'courseName' | 'creator' | 'author'

/**
 * Reads a Garmin Training Center (TCX) file. Trackpoints without a position
 * are skipped. A file that holds only a course (a planned line whose times
 * are made up by the planner) comes back as kind 'route' with no times.
 * Throws when the text is not TCX at all.
 */
export function parseTcx(text: string): ParsedTrack {
  const src = stripBom(text)
  const stack: string[] = []
  const activity: TrackPoint[] = []
  const course: TrackPoint[] = []
  const counters: Counters = { badPosition: 0, badTime: 0, noZone: 0, malformed: 0 }
  const courseCounters: Counters = { badPosition: 0, badTime: 0, noZone: 0, malformed: 0 }
  const labels: Record<'courseName' | 'creator' | 'author', string | null> = {
    courseName: null,
    creator: null,
    author: null,
  }
  let sawRoot = false
  let seenPoints = 0
  let cur: OpenTrackpoint | null = null
  let cap: { depth: number; target: TcxTarget; buf: string } | null = null

  const finish = (p: OpenTrackpoint) => {
    const c = p.inCourse ? courseCounters : counters
    if (p.lat === null && p.lng === null) return // no <Position>: paused or indoors
    const lat = readNumber(p.lat)
    const lng = readNumber(p.lng)
    if (!validPosition(lat, lng)) {
      c.badPosition++
      return
    }
    let t: number | null = null
    if (p.time !== null && p.time.trim() !== '') {
      const parsed = parseXmlTime(p.time)
      if (!parsed) {
        c.badTime++
        return
      }
      t = parsed.t
      if (!parsed.zoned) c.noZone++
    }
    // Course times are invented by the planner: never pass them on as ride times.
    const point: TrackPoint = { lat: lat as number, lng: lng as number, t: p.inCourse ? null : t }
    const ele = readNumber(p.ele)
    if (ele !== null) point.ele = ele
    ;(p.inCourse ? course : activity).push(point)
  }

  const begin = (depth: number, target: TcxTarget) => {
    cap = { depth, target, buf: '' }
    handler.wantText = true
  }

  const handler: XmlHandler = {
    wantText: false,
    open(name, _a0, _a1) {
      const depth = stack.length
      const parent = depth > 0 ? stack[depth - 1] : ''
      if (name === 'trainingcenterdatabase') {
        sawRoot = true
      } else if (name === 'trackpoint') {
        if (cur) {
          ;(cur.inCourse ? courseCounters : counters).malformed++
          cap = null
          handler.wantText = false
        }
        seenPoints++
        cur = {
          depth,
          inCourse: stack.includes('course') || stack.includes('courses'),
          time: null,
          lat: null,
          lng: null,
          ele: null,
        }
      } else if (cur && !cap) {
        if (depth === cur.depth + 1) {
          if (name === 'time' && cur.time === null) begin(depth, 'time')
          else if (name === 'altitudemeters' && cur.ele === null) begin(depth, 'ele')
        } else if (depth === cur.depth + 2 && parent === 'position') {
          if (name === 'latitudedegrees' && cur.lat === null) begin(depth, 'lat')
          else if (name === 'longitudedegrees' && cur.lng === null) begin(depth, 'lng')
        }
      } else if (!cur && !cap && name === 'name') {
        if (parent === 'course' && labels.courseName === null) begin(depth, 'courseName')
        else if (parent === 'creator' && labels.creator === null) begin(depth, 'creator')
        else if (parent === 'author' && labels.author === null) begin(depth, 'author')
      }
      stack.push(name)
    },
    close(name) {
      const idx = stack.lastIndexOf(name)
      if (idx < 0) return
      stack.length = idx
      if (cap && idx <= cap.depth) {
        if (idx === cap.depth) {
          const target = cap.target
          if (target === 'courseName' || target === 'creator' || target === 'author') {
            labels[target] = cleanLabel(cap.buf)
          } else if (cur) {
            cur[target] = cap.buf
          }
        }
        cap = null
        handler.wantText = false
      }
      if (cur && idx <= cur.depth) {
        if (idx === cur.depth) finish(cur)
        else (cur.inCourse ? courseCounters : counters).malformed++
        cur = null
      }
    },
    text(chunk) {
      if (cap) cap.buf += chunk
    },
  }

  const complete = scanXml(src, handler)
  const openAtEnd = cur as OpenTrackpoint | null
  if (openAtEnd) (openAtEnd.inCourse ? courseCounters : counters).malformed++

  if (!sawRoot && seenPoints === 0) {
    throw new Error(
      'This is not a TCX file: it has no <TrainingCenterDatabase> element and no trackpoints.'
    )
  }

  const warnings: string[] = []
  let points: TrackPoint[]
  let kind: ParsedTrack['kind']
  if (activity.length > 0 || course.length === 0) {
    points = activity
    kind = points.some((p) => p.t !== null) ? 'track' : 'route'
    if (points.length === 0) {
      warnings.push('This file has no points with a position.')
    } else if (kind === 'route') {
      warnings.push(
        'None of the points in this file has a time, so it is a planned route line and not a recording of a ride.'
      )
    } else {
      const untimed = points.reduce((k, p) => k + (p.t === null ? 1 : 0), 0)
      if (untimed > 0) warnings.push(`${plural(untimed, 'point has', 'points have')} no time.`)
    }
    warnings.push(...qualityWarnings(counters, 'file'))
  } else {
    points = course
    kind = 'route'
    warnings.push(
      'This file holds a planned course and no recorded activity. Its times come from the planner, so they were not used.'
    )
    warnings.push(...qualityWarnings({ ...courseCounters, noZone: 0 }, 'file'))
  }
  if (!complete || stack.length > 0 || openAtEnd) warnings.push(CUT_OFF)

  return {
    format: 'tcx',
    kind,
    points,
    name: labels.courseName,
    creator: labels.creator ?? labels.author,
    warnings,
  }
}

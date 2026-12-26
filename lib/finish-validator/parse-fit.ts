/**
 * Garmin FIT reader for the finish validator.
 *
 * A self-contained decoder of the FIT binary protocol, just enough to pull the
 * `record` messages (position, time, altitude) out of an activity file. It
 * runs in Node and in the browser (Uint8Array + DataView only).
 *
 * Handled: 12- and 14-byte headers, little- and big-endian definitions,
 * developer fields, compressed-timestamp headers, unknown messages and fields,
 * chained files, and truncated or damaged files (what was read before the
 * damage is returned with a warning). A value the decoder cannot place exactly
 * is dropped, never guessed.
 * See docs/finish-validator.md.
 */
import type { ParsedTrack, TrackPoint } from './types'

/** Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z). */
export const FIT_EPOCH_OFFSET_S = 631065600

/** FIT date_time values below this are seconds since power-on, not a date. */
const MIN_ABSOLUTE_TIMESTAMP = 0x10000000

const MESG_FILE_ID = 0
const MESG_RECORD = 20
const FIELD_TIMESTAMP = 253
const FILE_TYPE_COURSE = 6

const SEMICIRCLE_TO_DEG = 180 / 2147483648

/** A few makers riders actually use; anything else is reported by number. */
const MANUFACTURERS: Record<number, string> = {
  1: 'Garmin',
  23: 'Suunto',
  32: 'Wahoo',
  69: 'Stages',
  70: 'Sigma',
  123: 'Polar',
  258: 'Lezyne',
  260: 'Zwift',
  265: 'Strava',
  267: 'Bryton',
  289: 'Hammerhead',
  294: 'COROS',
}

interface FieldRef {
  /** Offset of the field inside a data message, after the record header. */
  offset: number
  size: number
}

interface Definition {
  global: number
  littleEndian: boolean
  /** Size of a data message of this type, without the header byte. */
  size: number
  timestamp: FieldRef | null
  // record
  lat: FieldRef | null
  lng: FieldRef | null
  altitude: FieldRef | null
  enhancedAltitude: FieldRef | null
  // file_id
  fileType: FieldRef | null
  manufacturer: FieldRef | null
  product: FieldRef | null
  productName: FieldRef | null
}

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401,
  0x5000, 0x9c01, 0x8801, 0x4400,
]

/** The FIT CRC-16 of `bytes[start, end)`. */
export function fitCrc(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0
  for (let i = start; i < end; i++) {
    const b = bytes[i]
    let tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf]
    tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf]
  }
  return crc
}

/** True when the bytes carry the `.FIT` signature of a FIT file header. */
export function looksLikeFit(bytes: Uint8Array, at = 0): boolean {
  return (
    bytes.length >= at + 12 &&
    bytes[at] >= 12 &&
    bytes[at + 8] === 0x2e &&
    bytes[at + 9] === 0x46 &&
    bytes[at + 10] === 0x49 &&
    bytes[at + 11] === 0x54
  )
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

/**
 * Decodes a FIT file (or several chained together) into a track.
 * Throws `Error` only when the bytes are not a FIT file at all.
 */
export function parseFit(bytes: Uint8Array): ParsedTrack {
  if (!looksLikeFit(bytes, 0)) {
    throw new Error('Not a FIT file: the ".FIT" signature is missing from the file header.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const total = bytes.length

  const recorded: TrackPoint[] = []
  const planned: TrackPoint[] = []
  const notes = new Set<string>()
  let badPosition = 0
  let relativeTime = 0
  let orphanCompressed = 0
  let manufacturer: number | null = null
  let product: number | null = null
  let productName: string | null = null

  let fileStart = 0
  while (looksLikeFit(bytes, fileStart)) {
    const headerSize = bytes[fileStart]
    const declared = view.getUint32(fileStart + 4, true)
    const dataStart = fileStart + headerSize
    if (dataStart > total) {
      notes.add('The file is cut off before its end. The points read before the cut were kept.')
      break
    }
    let dataEnd = dataStart + declared
    let hasCrc = true
    let openEnded = false
    if (declared === 0 && total - dataStart > 2) {
      openEnded = true
      // The device never went back to write the size (it lost power mid-ride).
      dataEnd = total
      hasCrc = false
      notes.add(
        'The file does not say how long it is, as happens when a device loses power while recording. It was read as far as it goes.'
      )
    } else if (dataEnd + 2 > total) {
      if (dataEnd > total) dataEnd = total
      hasCrc = false
      notes.add('The file is cut off before its end. The points read before the cut were kept.')
    }

    // Local message types and the running timestamp start afresh in each file.
    const defs: (Definition | undefined)[] = new Array(16)
    let lastTimestamp: number | null = null
    let isCourse = false
    let damaged = false
    let pos = dataStart

    while (pos < dataEnd) {
      const header = bytes[pos]
      const compressed = (header & 0x80) !== 0

      if (!compressed && (header & 0x40) !== 0) {
        // ---- definition message ----
        const hasDev = (header & 0x20) !== 0
        const local = header & 0x0f
        if (pos + 6 > dataEnd) {
          damaged = true
          break
        }
        const arch = bytes[pos + 2]
        if (arch > 1) {
          damaged = true
          break
        }
        const littleEndian = arch === 0
        const global = view.getUint16(pos + 3, littleEndian)
        const nFields = bytes[pos + 5]
        let p = pos + 6
        if (p + nFields * 3 > dataEnd) {
          damaged = true
          break
        }
        const def: Definition = {
          global,
          littleEndian,
          size: 0,
          timestamp: null,
          lat: null,
          lng: null,
          altitude: null,
          enhancedAltitude: null,
          fileType: null,
          manufacturer: null,
          product: null,
          productName: null,
        }
        let offset = 0
        for (let f = 0; f < nFields; f++, p += 3) {
          const num = bytes[p]
          const size = bytes[p + 1]
          const ref: FieldRef = { offset, size }
          if (num === FIELD_TIMESTAMP) def.timestamp = ref
          else if (global === MESG_RECORD) {
            if (num === 0) def.lat = ref
            else if (num === 1) def.lng = ref
            else if (num === 2) def.altitude = ref
            else if (num === 78) def.enhancedAltitude = ref
          } else if (global === MESG_FILE_ID) {
            if (num === 0) def.fileType = ref
            else if (num === 1) def.manufacturer = ref
            else if (num === 2) def.product = ref
            else if (num === 8) def.productName = ref
          }
          offset += size
        }
        if (hasDev) {
          if (p + 1 > dataEnd) {
            damaged = true
            break
          }
          const nDev = bytes[p]
          p += 1
          if (p + nDev * 3 > dataEnd) {
            damaged = true
            break
          }
          for (let f = 0; f < nDev; f++, p += 3) offset += bytes[p + 1]
        }
        def.size = offset
        defs[local] = def
        pos = p
        continue
      }

      // ---- data message ----
      const local = compressed ? (header >> 5) & 0x03 : header & 0x0f
      const def = defs[local]
      if (!def) {
        damaged = true
        break
      }
      const body = pos + 1
      if (body + def.size > dataEnd) {
        damaged = true
        break
      }
      const le = def.littleEndian

      // Timestamp: a full one in the message, or 5 bits in the header.
      let stamp: number | null = null
      let stampKnown = true
      if (def.timestamp && def.timestamp.size === 4) {
        const v = view.getUint32(body + def.timestamp.offset, le)
        if (v !== 0xffffffff) {
          stamp = v
          lastTimestamp = v
        }
      }
      if (compressed) {
        const offset5 = header & 0x1f
        if (lastTimestamp === null) {
          stampKnown = false
          stamp = null
        } else {
          let v: number = (lastTimestamp & 0xffffffe0) >>> 0
          v += offset5
          if (offset5 < (lastTimestamp & 0x1f)) v += 0x20
          lastTimestamp = v >>> 0
          stamp = lastTimestamp
        }
      }

      if (def.global === MESG_RECORD) {
        if (def.lat && def.lng && def.lat.size === 4 && def.lng.size === 4) {
          const rawLat = view.getInt32(body + def.lat.offset, le)
          const rawLng = view.getInt32(body + def.lng.offset, le)
          if (rawLat !== 0x7fffffff && rawLng !== 0x7fffffff) {
            const lat = rawLat * SEMICIRCLE_TO_DEG
            const lng = rawLng * SEMICIRCLE_TO_DEG
            if (lat < -90 || lat > 90 || (rawLat === 0 && rawLng === 0)) {
              badPosition++
            } else {
              let t: number | null = null
              if (stamp !== null) {
                if (stamp < MIN_ABSOLUTE_TIMESTAMP) relativeTime++
                else t = (stamp + FIT_EPOCH_OFFSET_S) * 1000
              } else if (!stampKnown) {
                orphanCompressed++
              }
              const point: TrackPoint = { lat, lng, t }
              let ele: number | null = null
              if (def.enhancedAltitude && def.enhancedAltitude.size === 4) {
                const v = view.getUint32(body + def.enhancedAltitude.offset, le)
                if (v !== 0xffffffff) ele = v / 5 - 500
              }
              if (ele === null && def.altitude && def.altitude.size === 2) {
                const v = view.getUint16(body + def.altitude.offset, le)
                if (v !== 0xffff) ele = v / 5 - 500
              }
              if (ele !== null) point.ele = ele
              if (isCourse) {
                // Course times are invented by the planner: never pass them on.
                point.t = null
                planned.push(point)
              } else {
                recorded.push(point)
              }
            }
          }
        }
      } else if (def.global === MESG_FILE_ID) {
        if (def.fileType && def.fileType.size === 1) {
          isCourse = bytes[body + def.fileType.offset] === FILE_TYPE_COURSE
        }
        if (manufacturer === null && def.manufacturer && def.manufacturer.size === 2) {
          const v = view.getUint16(body + def.manufacturer.offset, le)
          if (v !== 0xffff) manufacturer = v
        }
        if (product === null && def.product && def.product.size === 2) {
          const v = view.getUint16(body + def.product.offset, le)
          if (v !== 0xffff && v !== 0) product = v
        }
        if (productName === null && def.productName && def.productName.size > 0) {
          let s = ''
          const start = body + def.productName.offset
          for (let k = 0; k < def.productName.size; k++) {
            const ch = bytes[start + k]
            if (ch === 0) break
            if (ch >= 32 && ch < 127) s += String.fromCharCode(ch)
          }
          if (s.trim() !== '') productName = s.trim()
        }
      }
      pos = body + def.size
    }

    if (damaged && openEnded) {
      // Already said: the file was read as far as it goes.
    } else if (damaged) {
      notes.add(
        hasCrc
          ? 'The file is damaged part way through. The points read before the damage were kept and the rest was left out.'
          : 'The file is cut off before its end. The points read before the cut were kept.'
      )
    } else if (hasCrc) {
      const stored = view.getUint16(dataEnd, true)
      if (stored !== fitCrc(bytes, fileStart, dataEnd)) {
        notes.add(
          'The checksum of the file does not match its contents, so the file may have been damaged or edited after the device wrote it.'
        )
      }
    }
    if (!hasCrc) break
    fileStart = dataEnd + 2
  }

  const warnings: string[] = []
  let points: TrackPoint[]
  let kind: ParsedTrack['kind']
  if (recorded.length > 0 || planned.length === 0) {
    points = recorded
    kind = points.some((p) => p.t !== null) ? 'track' : 'route'
    if (points.length === 0) {
      warnings.push('This file has no points with a position.')
    } else if (kind === 'route') {
      warnings.push(
        'None of the points in this file has a usable time, so it cannot show when the ride happened.'
      )
    }
    if (planned.length > 0) {
      warnings.push('The file also holds a planned course, which was left out.')
    }
  } else {
    points = planned
    kind = 'route'
    warnings.push(
      'This file holds a planned course and no recorded activity. Its times come from the planner, so they were not used.'
    )
  }
  if (badPosition > 0) {
    warnings.push(
      `${plural(badPosition, 'point was', 'points were')} left out because the position was impossible.`
    )
  }
  if (relativeTime > 0 && kind === 'track') {
    warnings.push(
      `${plural(relativeTime, 'point has', 'points have')} no time because the device had not set its clock yet.`
    )
  }
  if (orphanCompressed > 0 && kind === 'track') {
    warnings.push(
      `${plural(orphanCompressed, 'point has', 'points have')} no time because the file gives no full time before ${orphanCompressed === 1 ? 'it' : 'them'}.`
    )
  }
  warnings.push(...notes)

  let creator: string | null = null
  if (manufacturer !== null) {
    creator = MANUFACTURERS[manufacturer] ?? `FIT manufacturer ${manufacturer}`
    if (productName !== null) creator += ` ${productName}`
    else if (product !== null) creator += ` (product ${product})`
  } else if (productName !== null) {
    creator = productName
  }

  return { format: 'fit', kind, points, name: null, creator, warnings }
}

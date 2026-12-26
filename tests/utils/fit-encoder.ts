/**
 * A small Garmin FIT *encoder* for tests. It writes exactly the bytes it is
 * told to, including the awkward corners of the protocol the decoder in
 * lib/finish-validator/parse-fit.ts must cope with: both byte orders,
 * developer fields, compressed-timestamp headers, 12- and 14-byte file
 * headers, chained files, bad checksums and cut-off files.
 *
 * It is deliberately independent of the decoder (it shares no code with it),
 * and its output is itself checked against Garmin's official SDK decoder: see
 * the cross-check note in tests/unit/lib/finish-validator/parse-fit.test.ts.
 */

/** Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z). */
const FIT_EPOCH_S = 631065600

export type FitBaseType =
  'enum' | 'sint8' | 'uint8' | 'sint16' | 'uint16' | 'sint32' | 'uint32' | 'string' | 'byte'

const BASE_TYPES: Record<FitBaseType, { code: number; size: number }> = {
  enum: { code: 0x00, size: 1 },
  sint8: { code: 0x01, size: 1 },
  uint8: { code: 0x02, size: 1 },
  sint16: { code: 0x83, size: 2 },
  uint16: { code: 0x84, size: 2 },
  sint32: { code: 0x85, size: 4 },
  uint32: { code: 0x86, size: 4 },
  string: { code: 0x07, size: 1 },
  byte: { code: 0x0d, size: 1 },
}

export interface FitFieldDef {
  num: number
  type: FitBaseType
  /** Total size in bytes. Defaults to the size of one value of the type. */
  size?: number
}

export interface FitDevFieldDef {
  num: number
  size: number
  devIndex?: number
}

export type FitValue = number | string | number[] | null

interface StoredDef {
  fields: FitFieldDef[]
  devFields: FitDevFieldDef[]
  bigEndian: boolean
}

/** FIT invalid marker for a base type (what a device writes for "no value"). */
function invalidValue(type: FitBaseType): number {
  switch (type) {
    case 'enum':
    case 'uint8':
    case 'byte':
      return 0xff
    case 'sint8':
      return 0x7f
    case 'sint16':
      return 0x7fff
    case 'uint16':
      return 0xffff
    case 'sint32':
      return 0x7fffffff
    case 'uint32':
      return 0xffffffff
    case 'string':
      return 0
  }
}

/** Degrees to FIT semicircles. */
export function semicircles(deg: number): number {
  return Math.round((deg * 2147483648) / 180)
}

/** Unix seconds (or an ISO string) to a FIT timestamp. */
export function fitTimestamp(when: number | string): number {
  const unix = typeof when === 'string' ? Date.parse(when) / 1000 : when
  return unix - FIT_EPOCH_S
}

/** Metres to the FIT altitude encoding (scale 5, offset 500). */
export function fitAltitude(metres: number): number {
  return Math.round((metres + 500) * 5)
}

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401,
  0x5000, 0x9c01, 0x8801, 0x4400,
]

function crc16(bytes: number[] | Uint8Array): number {
  let crc = 0
  for (const b of bytes) {
    let tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf]
    tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf]
  }
  return crc
}

export interface FitBuildOptions {
  /** 14 (default) writes the header CRC; 12 is the legacy header. */
  headerSize?: 12 | 14
  /** Write a wrong file checksum. */
  corruptCrc?: boolean
  /** Write this as the data size in the header instead of the real one. */
  dataSizeOverride?: number
}

export class FitBuilder {
  private data: number[] = []
  private defs = new Map<number, StoredDef>()

  /** Writes a definition message for local type `local`. */
  define(
    local: number,
    globalMesgNum: number,
    fields: FitFieldDef[],
    opts: { bigEndian?: boolean; devFields?: FitDevFieldDef[] } = {}
  ): this {
    const bigEndian = opts.bigEndian ?? false
    const devFields = opts.devFields ?? []
    let header = 0x40 | (local & 0x0f)
    if (devFields.length > 0) header |= 0x20
    this.data.push(header, 0, bigEndian ? 1 : 0)
    if (bigEndian) this.data.push((globalMesgNum >> 8) & 0xff, globalMesgNum & 0xff)
    else this.data.push(globalMesgNum & 0xff, (globalMesgNum >> 8) & 0xff)
    this.data.push(fields.length)
    for (const f of fields) {
      const base = BASE_TYPES[f.type]
      this.data.push(f.num, f.size ?? base.size, base.code)
    }
    if (devFields.length > 0) {
      this.data.push(devFields.length)
      for (const d of devFields) this.data.push(d.num, d.size, d.devIndex ?? 0)
    }
    this.defs.set(local, { fields, devFields, bigEndian })
    return this
  }

  /**
   * Writes a data message with a normal header. `values` line up with the
   * definition's fields; null writes the type's invalid marker. Developer
   * field bytes are filled with `devFill`.
   */
  message(local: number, values: FitValue[], devFill = 0xaa): this {
    this.data.push(local & 0x0f)
    this.writeBody(local, values, devFill)
    return this
  }

  /**
   * Writes a data message with a compressed-timestamp header: `local` must be
   * 0..3 and `timeOffset` is the low 5 bits of the message's timestamp.
   */
  compressed(local: number, timeOffset: number, values: FitValue[], devFill = 0xaa): this {
    if (local < 0 || local > 3) throw new Error('compressed headers only carry local types 0..3')
    this.data.push(0x80 | (local << 5) | (timeOffset & 0x1f))
    this.writeBody(local, values, devFill)
    return this
  }

  /** Appends raw bytes to the data section (for corrupt-file tests). */
  raw(bytes: number[]): this {
    this.data.push(...bytes)
    return this
  }

  private writeBody(local: number, values: FitValue[], devFill: number): void {
    const def = this.defs.get(local)
    if (!def) throw new Error(`local message ${local} is not defined`)
    if (values.length !== def.fields.length) {
      throw new Error(`expected ${def.fields.length} values, got ${values.length}`)
    }
    def.fields.forEach((f, i) => {
      const base = BASE_TYPES[f.type]
      const total = f.size ?? base.size
      const value = values[i]
      if (f.type === 'string') {
        const s = typeof value === 'string' ? value : ''
        for (let k = 0; k < total; k++) this.data.push(k < s.length ? s.charCodeAt(k) & 0x7f : 0)
        return
      }
      const count = total / base.size
      const list = Array.isArray(value) ? value : [value]
      for (let k = 0; k < count; k++) {
        const v = list[k]
        this.writeNumber(typeof v === 'number' ? v : invalidValue(f.type), base.size, def.bigEndian)
      }
    })
    for (const d of def.devFields) for (let k = 0; k < d.size; k++) this.data.push(devFill)
  }

  private writeNumber(value: number, size: number, bigEndian: boolean): void {
    // Two's complement for negatives, then split into bytes.
    let v = value < 0 ? value + 2 ** (8 * size) : value
    const out: number[] = []
    for (let k = 0; k < size; k++) {
      out.push(v % 256)
      v = Math.floor(v / 256)
    }
    if (bigEndian) out.reverse()
    this.data.push(...out)
  }

  /** The finished file: header, data, checksum. */
  build(opts: FitBuildOptions = {}): Uint8Array {
    const headerSize = opts.headerSize ?? 14
    const size = opts.dataSizeOverride ?? this.data.length
    const header = [
      headerSize,
      0x20, // protocol 2.0
      0x9d,
      0x52, // profile version (21149), little endian
      size & 0xff,
      (size >>> 8) & 0xff,
      (size >>> 16) & 0xff,
      (size >>> 24) & 0xff,
      0x2e,
      0x46,
      0x49,
      0x54, // ".FIT"
    ]
    if (headerSize === 14) {
      const c = crc16(header)
      header.push(c & 0xff, (c >> 8) & 0xff)
    }
    const body = header.concat(this.data)
    let crc = crc16(body)
    if (opts.corruptCrc) crc ^= 0x5a5a
    body.push(crc & 0xff, (crc >> 8) & 0xff)
    return Uint8Array.from(body)
  }
}

/** Joins FIT files end to end (a "chained" FIT file). */
export function chainFit(...files: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(files.reduce((n, f) => n + f.length, 0))
  let at = 0
  for (const f of files) {
    out.set(f, at)
    at += f.length
  }
  return out
}

/** Field layout of a typical `record` message (global 20). */
export const RECORD_FIELDS: FitFieldDef[] = [
  { num: 253, type: 'uint32' },
  { num: 0, type: 'sint32' },
  { num: 1, type: 'sint32' },
  { num: 2, type: 'uint16' },
]

/** Field layout of a `file_id` message (global 0): type, manufacturer, product. */
export const FILE_ID_FIELDS: FitFieldDef[] = [
  { num: 0, type: 'enum' },
  { num: 1, type: 'uint16' },
  { num: 2, type: 'uint16' },
]

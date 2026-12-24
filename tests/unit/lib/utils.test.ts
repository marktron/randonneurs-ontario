import { describe, it, expect } from 'vitest'
import {
  createSlug,
  formatStatus,
  isFinishedResultTime,
  formatEventType,
  parseLocalDate,
  formatFinishTime,
  formatFinishTimeHm,
  parseFinishTimeToMinutes,
  buildParticipantMailtoUrl,
  buildRiderInfoText,
  monthName,
  weekdayName,
  formatLongDate,
  formatMonthYear,
  formatWeekdayMonthDay,
} from '@/lib/utils'

describe('createSlug', () => {
  it('converts string to lowercase', () => {
    expect(createSlug('Hello World')).toBe('hello-world')
  })

  it('replaces spaces with hyphens', () => {
    expect(createSlug('hello world test')).toBe('hello-world-test')
  })

  it('replaces non-alphanumeric characters with hyphens', () => {
    expect(createSlug('Test@Route#2024!')).toBe('test-route-2024')
  })

  it('collapses multiple hyphens into one', () => {
    expect(createSlug('hello   world')).toBe('hello-world')
    expect(createSlug('test---route')).toBe('test-route')
  })

  it('removes leading and trailing hyphens', () => {
    expect(createSlug('--test--')).toBe('test')
    expect(createSlug('!!!hello!!!')).toBe('hello')
  })

  it('truncates to 100 characters', () => {
    const longString = 'a'.repeat(150)
    const result = createSlug(longString)
    expect(result).toHaveLength(100)
    expect(result).toBe('a'.repeat(100))
  })

  it('handles empty string', () => {
    expect(createSlug('')).toBe('')
  })

  it('handles string with only special characters', () => {
    expect(createSlug('!@#$%')).toBe('')
  })

  it('preserves numbers', () => {
    expect(createSlug('Route 200 km')).toBe('route-200-km')
  })

  it('handles real-world event names', () => {
    expect(createSlug('Spring 200 - Waterloo')).toBe('spring-200-waterloo')
    expect(createSlug("New Year's 25km 2026-01-01")).toBe('new-year-s-25km-2026-01-01')
  })
})

describe('formatEventType', () => {
  it('formats brevet to Brevet', () => {
    expect(formatEventType('brevet')).toBe('Brevet')
  })

  it('formats populaire to Populaire', () => {
    expect(formatEventType('populaire')).toBe('Populaire')
  })

  it('formats fleche to Fleche', () => {
    expect(formatEventType('fleche')).toBe('Fleche')
  })

  it('formats permanent to Permanent', () => {
    expect(formatEventType('permanent')).toBe('Permanent')
  })

  it('returns Brevet for unknown types', () => {
    expect(formatEventType('unknown')).toBe('Brevet')
    expect(formatEventType('')).toBe('Brevet')
    expect(formatEventType('randonnee')).toBe('Brevet')
  })

  it('is case-sensitive (only lowercase matches)', () => {
    expect(formatEventType('BREVET')).toBe('Brevet') // fallback
    expect(formatEventType('Brevet')).toBe('Brevet') // fallback
  })
})

describe('parseLocalDate', () => {
  it('parses date string as local midnight', () => {
    const date = parseLocalDate('2025-06-15')
    expect(date.getFullYear()).toBe(2025)
    expect(date.getMonth()).toBe(5) // June is 5 (0-indexed)
    expect(date.getDate()).toBe(15)
    expect(date.getHours()).toBe(0)
    expect(date.getMinutes()).toBe(0)
    expect(date.getSeconds()).toBe(0)
  })

  it('handles January dates', () => {
    const date = parseLocalDate('2026-01-01')
    expect(date.getFullYear()).toBe(2026)
    expect(date.getMonth()).toBe(0) // January is 0
    expect(date.getDate()).toBe(1)
  })

  it('handles December dates', () => {
    const date = parseLocalDate('2025-12-31')
    expect(date.getFullYear()).toBe(2025)
    expect(date.getMonth()).toBe(11) // December is 11
    expect(date.getDate()).toBe(31)
  })

  it('handles leap year dates', () => {
    const date = parseLocalDate('2024-02-29')
    expect(date.getFullYear()).toBe(2024)
    expect(date.getMonth()).toBe(1) // February is 1
    expect(date.getDate()).toBe(29)
  })
})

describe('formatFinishTime', () => {
  it('returns empty string for null input', () => {
    expect(formatFinishTime(null)).toBe('')
  })

  it('formats simple time HH:MM:SS to HH:MM', () => {
    expect(formatFinishTime('10:30:00')).toBe('10:30')
    expect(formatFinishTime('08:15:00')).toBe('8:15')
    expect(formatFinishTime('23:59:00')).toBe('23:59')
  })

  it('formats time without seconds', () => {
    expect(formatFinishTime('10:30')).toBe('10:30')
  })

  it('formats time over 24 hours', () => {
    expect(formatFinishTime('105:30:00')).toBe('105:30')
    expect(formatFinishTime('48:00:00')).toBe('48:00')
  })

  it('handles PostgreSQL interval with days', () => {
    expect(formatFinishTime('4 days 09:30:00')).toBe('105:30')
    expect(formatFinishTime('2 days 00:00:00')).toBe('48:00')
  })

  it('handles single day interval', () => {
    expect(formatFinishTime('1 day 02:15:00')).toBe('26:15')
    expect(formatFinishTime('1 day 00:00:00')).toBe('24:00')
  })

  it('handles zero days explicitly', () => {
    expect(formatFinishTime('0 days 12:30:00')).toBe('12:30')
  })

  it('returns original string if pattern does not match', () => {
    expect(formatFinishTime('invalid')).toBe('invalid')
    expect(formatFinishTime('abc')).toBe('abc')
  })

  it('handles midnight times', () => {
    expect(formatFinishTime('00:00:00')).toBe('0:00')
  })

  it('handles real-world brevet finish times', () => {
    // 200km in 9h30m
    expect(formatFinishTime('09:30:00')).toBe('9:30')
    // 400km in 22h15m
    expect(formatFinishTime('22:15:00')).toBe('22:15')
    // 600km in 35h45m (1 day 11:45)
    expect(formatFinishTime('1 day 11:45:00')).toBe('35:45')
    // 1200km in 85h00m (3 days 13:00)
    expect(formatFinishTime('3 days 13:00:00')).toBe('85:00')
  })
})

describe('formatFinishTimeHm', () => {
  it('returns empty string for null input', () => {
    expect(formatFinishTimeHm(null)).toBe('')
  })

  it('formats HH:MM:SS to "Xh MM"', () => {
    expect(formatFinishTimeHm('10:30:00')).toBe('10h 30')
    expect(formatFinishTimeHm('08:45:00')).toBe('8h 45')
    expect(formatFinishTimeHm('07:17:00')).toBe('7h 17')
  })

  it('preserves two-digit minutes', () => {
    expect(formatFinishTimeHm('10:05:00')).toBe('10h 05')
    expect(formatFinishTimeHm('01:00:00')).toBe('1h 00')
  })

  it('handles PostgreSQL interval with days', () => {
    expect(formatFinishTimeHm('1 day 11:45:00')).toBe('35h 45')
    expect(formatFinishTimeHm('3 days 13:00:00')).toBe('85h 00')
  })

  it('returns original string if pattern does not match', () => {
    expect(formatFinishTimeHm('invalid')).toBe('invalid')
  })
})

describe('parseFinishTimeToMinutes', () => {
  it('returns null for null input', () => {
    expect(parseFinishTimeToMinutes(null)).toBe(null)
  })

  it('parses simple time HH:MM:SS to total minutes', () => {
    expect(parseFinishTimeToMinutes('10:30:00')).toBe(630) // 10 * 60 + 30
    expect(parseFinishTimeToMinutes('08:15:00')).toBe(495) // 8 * 60 + 15
    expect(parseFinishTimeToMinutes('23:59:00')).toBe(1439) // 23 * 60 + 59
  })

  it('parses time without seconds', () => {
    expect(parseFinishTimeToMinutes('10:30')).toBe(630)
  })

  it('parses time over 24 hours', () => {
    expect(parseFinishTimeToMinutes('105:30:00')).toBe(6330) // 105 * 60 + 30
    expect(parseFinishTimeToMinutes('48:00:00')).toBe(2880) // 48 * 60
  })

  it('handles PostgreSQL interval with days', () => {
    expect(parseFinishTimeToMinutes('4 days 09:30:00')).toBe(6330) // (4*24 + 9) * 60 + 30
    expect(parseFinishTimeToMinutes('2 days 00:00:00')).toBe(2880) // 2 * 24 * 60
  })

  it('handles single day interval', () => {
    expect(parseFinishTimeToMinutes('1 day 02:15:00')).toBe(1575) // (24 + 2) * 60 + 15
    expect(parseFinishTimeToMinutes('1 day 00:00:00')).toBe(1440) // 24 * 60
  })

  it('handles zero days explicitly', () => {
    expect(parseFinishTimeToMinutes('0 days 12:30:00')).toBe(750) // 12 * 60 + 30
  })

  it('returns null if pattern does not match', () => {
    expect(parseFinishTimeToMinutes('invalid')).toBe(null)
    expect(parseFinishTimeToMinutes('abc')).toBe(null)
  })

  it('handles midnight times', () => {
    expect(parseFinishTimeToMinutes('00:00:00')).toBe(0)
  })

  it('handles real-world brevet finish times for comparison', () => {
    // Compare two 200km finishes: 9:30 vs 10:15
    const fastTime = parseFinishTimeToMinutes('09:30:00')
    const slowTime = parseFinishTimeToMinutes('10:15:00')
    expect(fastTime).toBeLessThan(slowTime!)

    // Compare 600km finishes: 35:45 vs 38:00
    const fast600 = parseFinishTimeToMinutes('1 day 11:45:00') // 35:45
    const slow600 = parseFinishTimeToMinutes('1 day 14:00:00') // 38:00
    expect(fast600).toBeLessThan(slow600!)
  })
})

describe('buildParticipantMailtoUrl', () => {
  it('builds mailto URL with BCC and subject', () => {
    const url = buildParticipantMailtoUrl(
      ['alice@example.com', 'bob@example.com'],
      'Spring 200',
      '2026-04-15'
    )
    expect(url).toContain('mailto:?bcc=')
    expect(url).toContain('alice@example.com')
    expect(url).toContain('bob@example.com')
    expect(url).toContain('&subject=')
    expect(url).toContain('Spring%20200')
    expect(url).toContain('April')
    expect(url).toContain('2026')
  })

  it('returns null when no emails provided', () => {
    expect(buildParticipantMailtoUrl([], 'Spring 200', '2026-04-15')).toBeNull()
  })

  it('filters out empty strings', () => {
    const url = buildParticipantMailtoUrl(['', 'alice@example.com', ''], 'Spring 200', '2026-04-15')
    expect(url).not.toBeNull()
    expect(url).toContain('alice@example.com')
    // BCC should only have one email, not empty strings
    const bccPart = url!.split('bcc=')[1].split('&')[0]
    expect(bccPart).toBe('alice@example.com')
  })

  it('returns null when all emails are empty strings', () => {
    expect(buildParticipantMailtoUrl(['', ''], 'Spring 200', '2026-04-15')).toBeNull()
  })

  it('encodes special characters in event name', () => {
    const url = buildParticipantMailtoUrl(
      ['rider@example.com'],
      "New Year's 200 & Beyond",
      '2026-01-01'
    )
    expect(url).not.toBeNull()
    // Subject should be URL-encoded
    expect(url).toContain('subject=')
    const subject = url!.split('subject=')[1]
    expect(decodeURIComponent(subject)).toContain("New Year's 200 & Beyond")
  })

  it('handles single email', () => {
    const url = buildParticipantMailtoUrl(['solo@example.com'], 'Fall 300', '2026-10-05')
    expect(url).toBe(
      `mailto:?bcc=solo@example.com&subject=${encodeURIComponent('Fall 300 - October 5, 2026')}`
    )
  })

  it('joins multiple emails with commas in BCC', () => {
    const url = buildParticipantMailtoUrl(
      ['a@example.com', 'b@example.com', 'c@example.com'],
      'Test Event',
      '2026-06-01'
    )
    const bccPart = url!.split('bcc=')[1].split('&')[0]
    expect(bccPart).toBe('a@example.com,b@example.com,c@example.com')
  })
})

describe('buildRiderInfoText', () => {
  const event = { name: 'Spring 200', date: '2026-04-15', distanceKm: 200, eventType: 'brevet' }

  it('includes a Phone line for a rider with a phone number', () => {
    const text = buildRiderInfoText(
      [
        {
          firstName: 'Alice',
          lastName: 'Adams',
          email: 'alice@example.com',
          phone: '(416) 555-0123',
          emergencyContactName: 'Bob Adams',
          emergencyContactPhone: '416-555-9999',
        },
      ],
      event.name,
      event.date,
      event.distanceKm,
      event.eventType
    )

    expect(text).toContain('Alice Adams')
    expect(text).toContain('alice@example.com')
    expect(text).toContain('Phone: (416) 555-0123')
    expect(text).toContain('Emergency Contact: Bob Adams 416-555-9999')
    // Header line
    expect(text).toContain('Spring 200')
    expect(text).toContain('200km brevet')
    expect(text).toContain('Riders (1)')
  })

  it('omits the Phone line when the rider has no phone number', () => {
    const text = buildRiderInfoText(
      [
        {
          firstName: 'Carol',
          lastName: 'Carr',
          email: 'carol@example.com',
          phone: null,
          emergencyContactName: null,
          emergencyContactPhone: null,
        },
      ],
      event.name,
      event.date,
      event.distanceKm,
      event.eventType
    )

    expect(text).toContain('Carol Carr')
    expect(text).not.toContain('Phone:')
    expect(text).not.toContain('Emergency Contact:')
  })

  it('orders email, phone, then emergency contact for each rider', () => {
    const text = buildRiderInfoText(
      [
        {
          firstName: 'Dana',
          lastName: 'Dale',
          email: 'dana@example.com',
          phone: '5551234567',
          emergencyContactName: 'Eve',
          emergencyContactPhone: '5559876543',
        },
      ],
      event.name,
      event.date,
      event.distanceKm,
      event.eventType
    )

    const emailIdx = text.indexOf('dana@example.com')
    const phoneIdx = text.indexOf('Phone: 5551234567')
    const iceIdx = text.indexOf('Emergency Contact:')
    expect(emailIdx).toBeLessThan(phoneIdx)
    expect(phoneIdx).toBeLessThan(iceIdx)
  })
})

describe('monthName', () => {
  it('returns the long month name by default', () => {
    expect(monthName(new Date(2025, 0, 1))).toBe('January')
    expect(monthName(new Date(2025, 8, 1))).toBe('September')
  })

  it('returns the short month name when requested', () => {
    expect(monthName(new Date(2025, 0, 1), 'short')).toBe('Jan')
    expect(monthName(new Date(2025, 8, 1), 'short')).toBe('Sep')
  })
})

describe('weekdayName', () => {
  it('returns the long weekday name by default', () => {
    // 2025-06-15 is a Sunday
    expect(weekdayName(new Date(2025, 5, 15))).toBe('Sunday')
    // 2025-06-17 is a Tuesday
    expect(weekdayName(new Date(2025, 5, 17))).toBe('Tuesday')
  })

  it('returns the short weekday name when requested', () => {
    expect(weekdayName(new Date(2025, 5, 15), 'short')).toBe('Sun')
    expect(weekdayName(new Date(2025, 5, 17), 'short')).toBe('Tue')
  })
})

describe('formatLongDate', () => {
  it('formats a YYYY-MM-DD string as "Month D, YYYY"', () => {
    expect(formatLongDate('2025-04-15')).toBe('April 15, 2025')
    expect(formatLongDate('2026-01-01')).toBe('January 1, 2026')
    expect(formatLongDate('2025-12-31')).toBe('December 31, 2025')
  })

  it('falls back to the raw string for a malformed date', () => {
    expect(formatLongDate('not-a-date')).toBe('not-a-date')
    expect(formatLongDate('')).toBe('')
  })

  it('falls back to the raw string for an out-of-range month', () => {
    expect(formatLongDate('2025-13-01')).toBe('2025-13-01')
    expect(formatLongDate('2025-00-01')).toBe('2025-00-01')
  })
})

describe('formatMonthYear', () => {
  it('formats a Date as "Month YYYY"', () => {
    expect(formatMonthYear(new Date(2025, 3, 15))).toBe('April 2025')
    expect(formatMonthYear(new Date(2026, 0, 1))).toBe('January 2026')
  })
})

describe('formatWeekdayMonthDay', () => {
  it('formats a Date as "Weekday, Month D"', () => {
    // 2025-04-15 is a Tuesday
    expect(formatWeekdayMonthDay(new Date(2025, 3, 15))).toBe('Tuesday, April 15')
  })
})

describe('Intl-free date helpers vs toLocaleDateString oracle', () => {
  it('matches toLocaleDateString output for every date from 2000-01-01 through 2030-12-31', () => {
    // Node ships full ICU, so Intl is a trustworthy oracle here. Build each
    // formatter once: constructing one per date per shape is what pushed this
    // test past vitest's 5s timeout on CI.
    const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options)
    const oracles: Array<[string, (d: Date, s: string) => string, Intl.DateTimeFormat]> = [
      [
        'formatLongDate',
        (_, s) => formatLongDate(s),
        fmt({ month: 'long', day: 'numeric', year: 'numeric' }),
      ],
      ['formatMonthYear', (d) => formatMonthYear(d), fmt({ month: 'long', year: 'numeric' })],
      [
        'formatWeekdayMonthDay',
        (d) => formatWeekdayMonthDay(d),
        fmt({ weekday: 'long', month: 'long', day: 'numeric' }),
      ],
      ['monthName short', (d) => monthName(d, 'short'), fmt({ month: 'short' })],
      ['monthName long', (d) => monthName(d, 'long'), fmt({ month: 'long' })],
      ['weekdayName short', (d) => weekdayName(d, 'short'), fmt({ weekday: 'short' })],
      ['weekdayName long', (d) => weekdayName(d, 'long'), fmt({ weekday: 'long' })],
    ]

    const start = new Date(2000, 0, 1)
    const end = new Date(2030, 11, 31)
    const mismatches: string[] = []
    let count = 0

    for (let d = new Date(start); d.getTime() <= end.getTime(); d.setDate(d.getDate() + 1)) {
      count++
      const year = d.getFullYear()
      const month = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      const dateString = `${year}-${month}-${day}`

      for (const [name, ours, oracle] of oracles) {
        const expected = oracle.format(d)
        const actual = ours(d, dateString)
        if (actual !== expected) mismatches.push(`${name} ${dateString}: ${actual} !== ${expected}`)
      }
    }

    expect(count).toBe(11323)
    expect(mismatches).toEqual([])
  })
})

describe('isFinishedResultTime', () => {
  it.each(['9:30', '13:30', '105:45', ''])('treats %j as a finish', (time) => {
    expect(isFinishedResultTime(time)).toBe(true)
  })

  it.each(['DNF', 'DNS', 'OTL', 'DQ', 'PENDING'])('treats %s as not a finish', (time) => {
    expect(isFinishedResultTime(time)).toBe(false)
  })

  it('agrees with formatStatus for every status the database allows', () => {
    for (const status of ['pending', 'dnf', 'dns', 'otl', 'dq']) {
      expect(isFinishedResultTime(formatStatus(status) ?? '')).toBe(false)
    }
    expect(isFinishedResultTime(formatStatus('finished') ?? '12:00')).toBe(true)
  })
})

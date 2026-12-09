import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  buildYearInReviewEmail,
  formatTotals,
  selectRecipients,
  type SeasonRider,
} from '@/lib/year-in-review/email'
import { yearInReviewPath } from '@/lib/year-in-review/link'

const SECRET = 'a'.repeat(32) + 'secret-for-tests'
const original = process.env.YEAR_IN_REVIEW_SECRET

beforeEach(() => {
  process.env.YEAR_IN_REVIEW_SECRET = SECRET
})
afterEach(() => {
  if (original === undefined) delete process.env.YEAR_IN_REVIEW_SECRET
  else process.env.YEAR_IN_REVIEW_SECRET = original
})

function rider(slug: string, email: string | null, over: Partial<SeasonRider> = {}): SeasonRider {
  return {
    slug,
    firstName: slug.split('-')[0],
    name: slug.replace('-', ' '),
    email,
    rideCount: 3,
    totalKm: 600,
    ...over,
  }
}

describe('selectRecipients', () => {
  it('skips riders with no email, a blank email or an invalid one, with a reason', () => {
    const { recipients, skipped } = selectRecipients([
      rider('a-null', null),
      rider('b-blank', '   '),
      rider('c-bad', 'not-an-email'),
      rider('d-ok', 'd@example.com'),
    ])
    expect(recipients.map((r) => r.email)).toEqual(['d@example.com'])
    expect(skipped.map((s) => [s.rider.slug, s.reason])).toEqual([
      ['a-null', 'no email on file'],
      ['b-blank', 'blank email'],
      ['c-bad', 'invalid email "not-an-email"'],
    ])
  })

  it('groups riders sharing an address, ignoring case and spaces', () => {
    const { recipients } = selectRecipients([
      rider('zed-one', ' Family@Example.com '),
      rider('amy-two', 'family@example.COM'),
    ])
    expect(recipients).toHaveLength(1)
    expect(recipients[0].email).toBe('family@example.com')
    expect(recipients[0].riders.map((r) => r.slug)).toEqual(['amy-two', 'zed-one'])
  })

  it('orders recipients by address', () => {
    const { recipients } = selectRecipients([
      rider('x-one', 'zoe@example.com'),
      rider('y-two', 'bob@example.com'),
      rider('z-three', 'Carl@example.com'),
    ])
    expect(recipients.map((r) => r.email)).toEqual([
      'bob@example.com',
      'carl@example.com',
      'zoe@example.com',
    ])
  })
})

describe('formatTotals', () => {
  it('uses singular for one ride and a thousands separator', () => {
    expect(formatTotals(1, 200)).toBe('1 ride, 200 km')
    expect(formatTotals(18, 6006)).toBe('18 rides, 6,006 km')
  })
})

describe('buildYearInReviewEmail', () => {
  const base = 'https://www.example.test/'

  it('writes one rider email with totals and the signed link', () => {
    const r = rider('fred-chagnon', 'f@example.com', { rideCount: 18, totalKm: 6006 })
    const { subject, text, html } = buildYearInReviewEmail({
      year: 2026,
      baseUrl: base,
      riders: [r],
    })
    const url = `https://www.example.test${yearInReviewPath('fred-chagnon', 2026)}`
    expect(subject).toBe('Your 2026 season in review')
    expect(text).toContain('Hi fred,')
    expect(text).toContain('18 rides, 6,006 km')
    expect(text).toContain(url)
    expect(html).toContain(url)
    expect(text).toContain('Anyone with this link can see the page')
    expect(text).toContain('Randonneurs Ontario')
  })

  it('uses the singular for one ride', () => {
    const r = rider('amy-two', 'a@example.com', { rideCount: 1, totalKm: 200 })
    const { text } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r] })
    expect(text).toContain('1 ride, 200 km')
    expect(text).not.toContain('1 rides')
  })

  it('escapes names in the html', () => {
    const r = rider('pat-obrien', 'p@example.com', {
      firstName: "O'Brien <x>",
      name: "Pat O'Brien <x>",
    })
    const { html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r] })
    expect(html).toContain('Hi O&#039;Brien &lt;x&gt;,')
    expect(html).not.toContain('<x>')
  })

  it('lists every rider for a shared address with a neutral greeting', () => {
    const a = rider('amy-two', 'f@example.com', { name: 'Amy Two', rideCount: 5, totalKm: 1000 })
    const b = rider('zed-one', 'f@example.com', { name: 'Zed One', rideCount: 1, totalKm: 200 })
    const { text, html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [a, b] })
    expect(text).toContain('Hello,')
    expect(text).toContain('Amy Two: 5 rides, 1,000 km')
    expect(text).toContain('Zed One: 1 ride, 200 km')
    for (const slug of ['amy-two', 'zed-one']) {
      expect(text).toContain(yearInReviewPath(slug, 2026))
      expect(html).toContain(yearInReviewPath(slug, 2026))
    }
  })

  it('has no em dashes or exclamation marks', () => {
    const r = rider('amy-two', 'a@example.com')
    const { text, html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r, r] })
    for (const s of [text, html.replace('<!DOCTYPE html>', '')]) {
      expect(s).not.toContain('—')
      expect(s).not.toContain('!')
    }
  })
})

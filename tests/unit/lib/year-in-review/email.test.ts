import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  buildYearInReviewEmail,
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

describe('buildYearInReviewEmail', () => {
  const base = 'https://www.example.test/'

  it('writes one rider email with the club wording and the signed link', () => {
    const r = rider('fred-chagnon', 'f@example.com', { rideCount: 18, totalKm: 6006 })
    const { subject, text, html } = buildYearInReviewEmail({
      year: 2026,
      baseUrl: base,
      riders: [r],
    })
    const url = `https://www.example.test${yearInReviewPath('fred-chagnon', 2026)}`
    expect(subject).toBe('Your 2026 Randonneurs Ontario season in review')
    expect(text.startsWith('Hi fred,\n\n2026 was one for the record books')).toBe(true)
    expect(text).toContain(`Explore your 2026 Year in Review:\n${url}`)
    expect(text).toContain('a printable report')
    expect(text).toContain('a shareable image')
    expect(text).toContain('Your link is unique to you. Anyone with the link can view your page')
    expect(text).toContain("Here's to more adventures on the road in 2027!")
    expect(text.endsWith('Randonneurs Ontario\nhttps://www.randonneursontario.ca')).toBe(true)
    // The html says the same things, with the link text in place of the bare address.
    expect(html).toContain(`<a href="${url}"`)
    expect(html).toContain('<strong>Explore your 2026 Year in Review</strong>')
    expect(html).toContain('Here&#039;s to more adventures on the road in 2027!')
    expect(html).toContain('a shareable image')
  })

  it('names the season after the one reviewed in the sign-off', () => {
    const r = rider('amy-two', 'a@example.com')
    const { text } = buildYearInReviewEmail({ year: 2027, baseUrl: base, riders: [r] })
    expect(text).toContain('on the road in 2028!')
  })

  it('escapes names in the html', () => {
    const r = rider('pat-obrien', 'p@example.com', {
      firstName: "O'Brien <x>",
      name: "Pat O'Brien <x>",
    })
    const { html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r, r] })
    expect(html).toContain('Pat O&#039;Brien &lt;x&gt;: 2026 Year in Review')
    expect(html).not.toContain('<x>')
    const single = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r] })
    expect(single.html).toContain('Hi O&#039;Brien &lt;x&gt;,')
  })

  it('lists a link for every rider at a shared address, with a neutral greeting', () => {
    const a = rider('amy-two', 'f@example.com', { name: 'Amy Two' })
    const b = rider('zed-one', 'f@example.com', { name: 'Zed One' })
    const { text, html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [a, b] })
    expect(text.startsWith('Hello,')).toBe(true)
    expect(text).toContain('This address is on file for more than one rider')
    expect(text).toContain('Each link is unique to its rider.')
    expect(text).not.toContain('Your link is unique to you')
    for (const [slug, name] of [
      ['amy-two', 'Amy Two'],
      ['zed-one', 'Zed One'],
    ]) {
      const path = yearInReviewPath(slug, 2026)
      expect(text).toContain(`${name}:\nhttps://www.example.test${path}`)
      expect(html).toContain(path.replace(/&/g, '&amp;'))
      expect(html).toContain(`${name}: 2026 Year in Review`)
    }
  })

  it('has no em dashes', () => {
    const r = rider('amy-two', 'a@example.com')
    const { text, html } = buildYearInReviewEmail({ year: 2026, baseUrl: base, riders: [r, r] })
    for (const s of [text, html]) expect(s).not.toContain('—')
  })
})

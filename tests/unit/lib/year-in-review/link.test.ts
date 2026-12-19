import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { signYearInReview, verifyYearInReview, yearInReviewPath } from '@/lib/year-in-review/link'

const SECRET = 'a'.repeat(32) + 'secret-for-tests'
const original = process.env.YEAR_IN_REVIEW_SECRET

beforeEach(() => {
  process.env.YEAR_IN_REVIEW_SECRET = SECRET
})
afterEach(() => {
  if (original === undefined) delete process.env.YEAR_IN_REVIEW_SECRET
  else process.env.YEAR_IN_REVIEW_SECRET = original
})

describe('signYearInReview / verifyYearInReview', () => {
  it('round trips', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(true)
  })

  it('is deterministic', () => {
    expect(signYearInReview('fred-chagnon', 2026)).toBe(signYearInReview('fred-chagnon', 2026))
  })

  it('is base64url of 128 bits (22 characters, no padding or unsafe characters)', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('differs by slug and by year', () => {
    const base = signYearInReview('fred-chagnon', 2026)
    expect(signYearInReview('tiago-varella-cid', 2026)).not.toBe(base)
    expect(signYearInReview('fred-chagnon', 2025)).not.toBe(base)
  })

  it('rejects a key made for another slug', () => {
    const key = signYearInReview('tiago-varella-cid', 2026)
    expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(false)
  })

  it('rejects a key made for another year', () => {
    const key = signYearInReview('fred-chagnon', 2025)
    expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(false)
  })

  it('rejects a tampered key', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    const flipped = (key[0] === 'A' ? 'B' : 'A') + key.slice(1)
    expect(verifyYearInReview('fred-chagnon', 2026, flipped)).toBe(false)
  })

  it('rejects truncated and extended keys', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    expect(verifyYearInReview('fred-chagnon', 2026, key.slice(0, -1))).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, key.slice(0, 8))).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, key + 'A')).toBe(false)
  })

  it('rejects a missing, empty or malformed key', () => {
    expect(verifyYearInReview('fred-chagnon', 2026, undefined)).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, null)).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, '')).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, '!!!!!!!!!!!!!!!!!!!!!!')).toBe(false)
    expect(verifyYearInReview('fred-chagnon', 2026, 'é'.repeat(22))).toBe(false)
  })

  it('rejects a non-canonical spelling of a valid key', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    // The last character carries 2 bits of data and 4 spare bits.
    const idx = alphabet.indexOf(key[21])
    const alt = alphabet[idx ^ 1]
    expect(verifyYearInReview('fred-chagnon', 2026, key.slice(0, 21) + alt)).toBe(false)
  })

  it('rejects a key signed with a different secret', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    process.env.YEAR_IN_REVIEW_SECRET = 'b'.repeat(40)
    expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(false)
  })

  it('cannot be confused by a slug that contains the separator', () => {
    const key = signYearInReview('a', 2026)
    expect(verifyYearInReview('2026:a', 2026, key)).toBe(false)
  })

  describe('without a usable secret', () => {
    it('signing throws a clear error when the secret is unset', () => {
      delete process.env.YEAR_IN_REVIEW_SECRET
      expect(() => signYearInReview('fred-chagnon', 2026)).toThrow(/YEAR_IN_REVIEW_SECRET/)
    })

    it('signing throws when the secret is under 32 characters', () => {
      process.env.YEAR_IN_REVIEW_SECRET = 'short'
      expect(() => signYearInReview('fred-chagnon', 2026)).toThrow(/32 characters/)
    })

    it('verifying fails closed, even for a key signed earlier', () => {
      const key = signYearInReview('fred-chagnon', 2026)
      delete process.env.YEAR_IN_REVIEW_SECRET
      expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(false)
      process.env.YEAR_IN_REVIEW_SECRET = 'x'.repeat(31)
      expect(verifyYearInReview('fred-chagnon', 2026, key)).toBe(false)
    })
  })
})

describe('yearInReviewPath', () => {
  it('builds the page path with the key', () => {
    const key = signYearInReview('fred-chagnon', 2026)
    expect(yearInReviewPath('fred-chagnon', 2026)).toBe(
      `/year-in-review/2026/fred-chagnon?k=${key}`
    )
  })
})

/**
 * Signed links for the year in review page. The page is private to the rider
 * it is about; whoever holds the link sees it, so sharing the link is how a
 * rider shares the page. The key is an HMAC of the slug and year under
 * YEAR_IN_REVIEW_SECRET, so it cannot be moved to another rider or season.
 *
 * Fails closed: with no usable secret, signing throws and verifying is false.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const MIN_SECRET_LENGTH = 32
/** 128 bits. */
const KEY_BYTES = 16
const KEY_PATTERN = /^[A-Za-z0-9_-]+$/

function getSecret(): string | null {
  const secret = process.env.YEAR_IN_REVIEW_SECRET
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null
}

function mac(secret: string, slug: string, year: number): Buffer {
  return createHmac('sha256', secret).update(`v1:${year}:${slug}`).digest().subarray(0, KEY_BYTES)
}

/** The `k` value for a rider's page. Throws when YEAR_IN_REVIEW_SECRET is unset or too short. */
export function signYearInReview(slug: string, year: number): string {
  const secret = getSecret()
  if (!secret) {
    throw new Error(
      `YEAR_IN_REVIEW_SECRET is not set or is shorter than ${MIN_SECRET_LENGTH} characters`
    )
  }
  return mac(secret, slug, year).toString('base64url')
}

/** True only for the key that `signYearInReview` gives for this slug and year. */
export function verifyYearInReview(
  slug: string,
  year: number,
  key: string | undefined | null
): boolean {
  const secret = getSecret()
  if (!secret || !key || !KEY_PATTERN.test(key)) return false
  const given = Buffer.from(key, 'base64url')
  const expected = mac(secret, slug, year)
  // Reject non-canonical encodings: several strings can decode to the same bytes.
  if (given.toString('base64url') !== key) return false
  if (given.length !== expected.length) return false
  return timingSafeEqual(given, expected)
}

/** Path and query of a rider's page, e.g. `/year-in-review/2026/fred-chagnon?k=...`. */
export function yearInReviewPath(slug: string, year: number): string {
  return `/year-in-review/${year}/${slug}?k=${signYearInReview(slug, year)}`
}

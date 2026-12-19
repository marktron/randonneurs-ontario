/**
 * Print the signed year in review link for a rider and season.
 *
 * Needs YEAR_IN_REVIEW_SECRET (32+ characters) in the env files.
 *
 * Usage:
 *   npx tsx scripts/year-in-review-link.ts fred-chagnon 2026
 *   npx tsx scripts/year-in-review-link.ts fred-chagnon 2026 --base=https://www.randonneursontario.ca
 *   npx tsx scripts/year-in-review-link.ts fred-chagnon 2026 --env-file=.env.production.local
 */
import './load-env'
import { yearInReviewPath } from '../lib/year-in-review/link'

const args = process.argv.slice(2)
const positional = args.filter((a) => !a.startsWith('--'))
const [slug, yearArg] = positional
const baseArg = args.find((a) => a.startsWith('--base='))
const base = (baseArg ? baseArg.slice('--base='.length) : 'http://localhost:3000').replace(
  /\/+$/,
  ''
)
const year = Number(yearArg)

if (!slug || !Number.isInteger(year)) {
  console.error('Usage: npx tsx scripts/year-in-review-link.ts <rider-slug> <year> [--base=URL]')
  process.exit(1)
}

try {
  console.log(`${base}${yearInReviewPath(slug, year)}`)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
}

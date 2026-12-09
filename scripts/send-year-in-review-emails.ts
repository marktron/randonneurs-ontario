/**
 * Email each rider a signed link to their year in review page.
 *
 * Dry run by default: prints what would happen and one sample email, sends
 * nothing. Add --send to send.
 *
 * Usage:
 *   npx tsx scripts/send-year-in-review-emails.ts 2026 --env-file=.env.production.local --base=https://www.randonneursontario.ca
 *   ... --only=<slug> --to=<your address> --send     (test send, not logged)
 *   ... --send                                        (real send)
 *
 * Options:
 *   --base=<url>      site origin for the links (default NEXT_PUBLIC_SITE_URL, else
 *                     http://localhost:3000); --send refuses localhost without --allow-local
 *   --env-file=<path> load only this env file
 *   --only=<slug>     one rider only
 *   --to=<address>    send every email to this address instead (subject unchanged)
 *   --limit=<n>       first n recipients only
 *   --log=<path>      sent log (default year-in-review-sent-<year>.log)
 *   --resend          ignore the sent log
 *   --allow-local     allow --send with a localhost base
 *
 * Needs YEAR_IN_REVIEW_SECRET, and for --send the SES settings.
 */
// MUST be first: loads env (honoring --env-file) before any module that reads
// env at import time, e.g. lib/email/ses.ts which freezes the From address.
import './load-env'

import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/supabase'
import { fromEmail, isEmailConfigured, sendEmail } from '../lib/email/ses'
import {
  buildYearInReviewEmail,
  loadSeasonRiders,
  selectRecipients,
  type Recipient,
} from '../lib/year-in-review/email'
import { yearInReviewPath } from '../lib/year-in-review/link'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const SEND_INTERVAL_MS = 250
/** Replies go to the Toronto VP, who sends these. */
const REPLY_TO = 'vp-toronto@randonneursontario.ca'

function die(message: string): never {
  console.error(message)
  process.exit(1)
}

const year = Number(args.find((a) => !a.startsWith('--')))
if (!Number.isInteger(year) || year < 1980) {
  die('Usage: npx tsx scripts/send-year-in-review-emails.ts <year> [--send] [--base=URL] ...')
}

const send = flag('send')
const base = (opt('base') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  ''
)
const only = opt('only')
const redirectTo = opt('to')
const limitArg = opt('limit')
const limit = limitArg === undefined ? undefined : Number(limitArg)
const logPath = resolve(process.cwd(), opt('log') ?? `year-in-review-sent-${year}.log`)
const resend = flag('resend')
const isLocalBase = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(base)

if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) die('--limit must be 1 or more')
if (send && isLocalBase && !flag('allow-local')) {
  die(`Refusing to --send with a local base (${base}). Pass --base=<site URL>, or --allow-local.`)
}
// A redirected send to the whole list would put ~200 emails in one inbox.
if (send && redirectTo && !only && limit === undefined) {
  die('--to needs --only=<slug> or --limit=<n>, so a test send stays small.')
}
// With the dev override set, every email would go to the override address and
// still be logged as sent to the rider, so a later real run would skip them.
if (send && !redirectTo && process.env.SES_OVERRIDE_RECIPIENT) {
  die(
    'SES_OVERRIDE_RECIPIENT is set. Refusing a real --send. Use --env-file=<production env file>, or --to for a test.'
  )
}
if (!process.env.YEAR_IN_REVIEW_SECRET) die('YEAR_IN_REVIEW_SECRET is not set in the environment.')

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !supabaseKey) {
  die('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment')
}
const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

/** Addresses already sent for this year, from the log. */
function readSent(): Set<string> {
  const sent = new Set<string>()
  if (!existsSync(logPath)) return sent
  for (const line of readFileSync(logPath, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const entry = JSON.parse(line)
      if (entry.year === year && typeof entry.email === 'string') sent.add(entry.email)
    } catch {
      // ignore a damaged line
    }
  }
  return sent
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main() {
  console.log(`Year in review emails for ${year} [${send ? 'SEND' : 'DRY RUN'}]`)
  console.log(`Database:   ${supabaseUrl}`)
  console.log(`Base URL:   ${base}`)
  console.log(`From:       ${fromEmail}`)
  console.log(`Reply-To:   ${REPLY_TO}`)
  const override = process.env.SES_OVERRIDE_RECIPIENT
  if (override) {
    console.log(`WARNING:    SES_OVERRIDE_RECIPIENT is set. Every send goes to ${override}.`)
  }
  if (redirectTo) {
    console.log(`Test mode:  every email goes to ${redirectTo} (subject unchanged, not logged)`)
  }

  let riders = await loadSeasonRiders(supabase, year)
  if (only) riders = riders.filter((r) => r.slug === only)
  const { recipients: all, skipped } = selectRecipients(riders)
  const alreadySent = resend || redirectTo ? new Set<string>() : readSent()
  const pending = all.filter((r) => !alreadySent.has(r.email))
  const recipients: Recipient[] = limit ? pending.slice(0, limit) : pending

  console.log(
    `\nRiders with a finished ${year} ride: ${riders.length}. Recipients: ${all.length}. ` +
      `Already sent (log): ${all.length - pending.length}. To send now: ${recipients.length}.`
  )
  if (skipped.length) {
    console.log(`\nSkipped riders (${skipped.length}):`)
    for (const s of skipped) console.log(`  ${s.rider.slug}: ${s.reason}`)
  }
  if (recipients.length === 0) {
    console.log('\nNothing to send.')
    return
  }

  const sample = recipients.find((r) => r.riders.length > 1) ?? recipients[0]
  const preview = buildYearInReviewEmail({ year, baseUrl: base, riders: recipients[0].riders })
  console.log(`\n--- sample email to ${recipients[0].email} ---`)
  console.log(`Subject: ${preview.subject}\n`)
  console.log(preview.text)
  console.log('---')
  if (sample !== recipients[0]) {
    const s = buildYearInReviewEmail({ year, baseUrl: base, riders: sample.riders })
    console.log(`\n--- sample shared-address email to ${sample.email} ---\n${s.text}\n---`)
  }

  if (!send) {
    console.log('\nDRY RUN: nothing sent. Add --send to send.')
    return
  }

  if (!isEmailConfigured()) {
    die('AWS SES is not configured (no AWS_ACCESS_KEY_ID). Use --env-file=<production env file>.')
  }

  // The page 404s when the secret is not deployed, so check one link first.
  const first = recipients[0].riders[0]
  const checkUrl = `${base}${yearInReviewPath(first.slug, year)}`
  const check = await fetch(checkUrl, { redirect: 'manual' }).catch((e: unknown) => e)
  if (check instanceof Error || (check as Response).status !== 200) {
    const why = check instanceof Error ? check.message : `HTTP ${(check as Response).status}`
    die(
      `Preflight failed for ${first.slug} (${why}). Is YEAR_IN_REVIEW_SECRET deployed and the base URL right? Nothing sent.`
    )
  }
  console.log(`\nPreflight OK: ${first.slug} returned 200.`)

  const sent: string[] = []
  const failed: { email: string; error: string }[] = []
  for (const [i, recipient] of recipients.entries()) {
    if (i > 0) await sleep(SEND_INTERVAL_MS)
    const { subject, text, html } = buildYearInReviewEmail({
      year,
      baseUrl: base,
      riders: recipient.riders,
    })
    try {
      await sendEmail({
        to: redirectTo ?? recipient.email,
        from: fromEmail,
        replyTo: REPLY_TO,
        subject,
        text,
        html,
      })
      sent.push(recipient.email)
      if (!redirectTo) {
        appendFileSync(
          logPath,
          JSON.stringify({
            year,
            email: recipient.email,
            slugs: recipient.riders.map((r) => r.slug),
            sentAt: new Date().toISOString(),
          }) + '\n'
        )
      }
      console.log(`sent ${i + 1}/${recipients.length} ${recipient.email}`)
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      failed.push({ email: recipient.email, error })
      console.error(`FAILED ${recipient.email}: ${error}`)
    }
  }

  console.log(
    `\nSummary: sent ${sent.length}, skipped (already sent) ${all.length - pending.length}, failed ${failed.length}.`
  )
  if (redirectTo) console.log(`All sends went to ${redirectTo} and were not logged.`)
  for (const f of failed) console.log(`  failed: ${f.email}: ${f.error}`)
  if (failed.length) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

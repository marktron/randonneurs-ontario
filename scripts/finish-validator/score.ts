/**
 * Score the finish validator against organizers' rulings.
 *
 * Reads a dataset directory (docs/finish-validator-scoring.md), runs the
 * validator over every ride and prints TOTALS ONLY: the confusion table, the
 * three pass marks, exception counts by code, agreement with digital check-ins
 * and with the organizer's finish time, and time per ride. No network, no
 * database.
 *
 * Usage:
 *   npx tsx scripts/finish-validator/score.ts --data <dir>
 *   npx tsx scripts/finish-validator/score.ts --data <dir> --options overrides.json
 *   npx tsx scripts/finish-validator/score.ts --data <dir> --details
 *
 * --details also writes a per-ride CSV and each ride's full verdict to
 * <dir>/out/. It is refused on held-out rides unless --i-am-mark is passed, so
 * held-out detail cannot leak by accident.
 *
 * Exit code: 0 when no refused ride was validated, 1 when one was, 2 on a usage error.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readDataset, readTrackBytes } from '../../lib/finish-validator/dataset'
import {
  formatTotals,
  runRide,
  scoreRides,
  type RideOutcome,
} from '../../lib/finish-validator/scoring'
import { DEFAULT_OPTIONS, VALIDATOR_VERSION } from '../../lib/finish-validator/validate'
import type { ValidatorOptions } from '../../lib/finish-validator/types'
import { argFlag, argValue, fail } from './args'

const dataDir = argValue('data')
if (!dataDir)
  fail(
    'Usage: npx tsx scripts/finish-validator/score.ts --data <dir> [--options <file>] [--details]'
  )
const details = argFlag('details')
const iAmMark = argFlag('i-am-mark')
const optionsFile = argValue('options')

function loadOptions(path: string | undefined): Partial<ValidatorOptions> {
  if (!path) return {}
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in DEFAULT_OPTIONS)) fail(`${path}: "${key}" is not a validator option`)
    if (typeof value !== typeof DEFAULT_OPTIONS[key as keyof ValidatorOptions]) {
      fail(`${path}: "${key}" must be a ${typeof DEFAULT_OPTIONS[key as keyof ValidatorOptions]}`)
    }
    out[key] = value
  }
  return out as Partial<ValidatorOptions>
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function main(): number {
  const dataset = readDataset(dataDir!)
  const heldout =
    dataset.meta.split === 'heldout' || dataset.rides.some((r) => r.split === 'heldout')
  if (details && heldout && !iAmMark) {
    fail(
      'Refused: --details writes per-ride results, and this directory holds held-out rides.\n' +
        'Held-out detail must not reach the people or agents working on the validator.\n' +
        'Run without --details and send the totals block only. (Mark, on his own machine: add --i-am-mark.)'
    )
  }
  const options = loadOptions(optionsFile)
  const overrides = Object.entries(options)
    .filter(([k, v]) => DEFAULT_OPTIONS[k as keyof ValidatorOptions] !== v)
    .map(([k, v]) => `${k}=${v}`)

  const outDir = join(dataset.dir, 'out')
  if (details) mkdirSync(join(outDir, 'verdicts'), { recursive: true })
  const csv: string[] = [
    [
      'rideId',
      'organizer',
      'refusedKind',
      'rulingStatus',
      'rulingBasis',
      'validator',
      'falseValidation',
      'blockers',
      'notes',
      'elapsedMin',
      'organizerFinishTime',
      'elapsedDiffMin',
      'worstCheckinDiffMin',
      'seconds',
      'reason',
    ].join(','),
  ]

  const outcomes: RideOutcome[] = []
  for (const ride of dataset.rides) {
    const run = runRide(ride, readTrackBytes(dataset.dir, ride), options)
    const o = run.outcome
    outcomes.push(o)
    if (!details) continue
    const codes = (severity: 'blocker' | 'note') =>
      o.exceptions
        .filter((e) => e.severity === severity)
        .map((e) => e.code)
        .join(' ')
    csv.push(
      [
        o.rideId,
        o.organizer,
        o.refusedKind ?? '',
        ride.ruling.status,
        ride.ruling.basis,
        o.outcome,
        o.organizer === 'refused' && o.outcome === 'validated' ? 'YES' : '',
        codes('blocker'),
        codes('note'),
        run.result?.elapsedMin != null ? run.result.elapsedMin.toFixed(1) : '',
        ride.ruling.finishTime ?? '',
        o.elapsedDiffMin != null ? o.elapsedDiffMin.toFixed(1) : '',
        o.checkinDiffsMin.length ? Math.max(...o.checkinDiffsMin).toFixed(1) : '',
        o.seconds != null ? o.seconds.toFixed(3) : '',
        run.reason ?? run.result?.summary ?? '',
      ]
        .map(csvCell)
        .join(',')
    )
    writeFileSync(
      join(outDir, 'verdicts', `${o.rideId}.json`),
      JSON.stringify(
        {
          rideId: o.rideId,
          ruling: ride.ruling,
          organizer: o.organizer,
          reason: run.reason,
          result: run.result,
        },
        null,
        2
      ) + '\n'
    )
  }

  const totals = scoreRides(outcomes)
  console.log(
    formatTotals(totals, {
      kind: dataset.meta.kind,
      split: dataset.meta.split,
      season: dataset.meta.season,
      validatorVersion: VALIDATOR_VERSION,
      optionOverrides: overrides,
    })
  )
  if (details) {
    writeFileSync(join(outDir, 'rides.csv'), csv.join('\n') + '\n')
    // To stderr: the totals block on stdout stays exactly what gets sent back.
    console.error(
      `Per-ride detail written to ${outDir} (rides.csv, verdicts/). Private: do not share.`
    )
  }
  return totals.falseValidations > 0 ? 1 : 0
}

process.exit(main())

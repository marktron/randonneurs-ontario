# Scoring the finish validator

For Mark. How to measure the finish validator against real 2026 rides without the people and agents building it ever seeing the rides it is scored on.

The validator itself is described in `docs/finish-validator.md`.

## The idea

1. You export the season's results that have a track and a ruling. The export writes two folders: a small **dev** share and a **held-out** share.
2. You hand over the dev share. The held-out share never leaves your machine.
3. You run the scorer on the held-out share and send back the **totals block** it prints. Nothing else.

Invented rides are for finding bugs. Only this score counts.

## What to run

Everything runs from the repository root. Nothing writes to the database: the export only reads.

### 1. Export

```bash
npx tsx scripts/finish-validator/export-dataset.ts \
  --env-file=.env.production.local \
  --season 2026 \
  --out ../fv-data
```

`.env.production.local` needs `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `RWGPS_API_KEY` + `RWGPS_AUTH_TOKEN` (so each route is the full RideWithGPS track, as in production). The first line printed is the database URL: check it is the one you meant.

Put `--out` outside the repository so nothing can be committed by accident.

For a quick trial first:

```bash
npx tsx scripts/finish-validator/export-dataset.ts \
  --env-file=.env.production.local --out ../fv-trial --limit 20
```

Options:

| Option                | Default                 | What it does                                                         |
| --------------------- | ----------------------- | -------------------------------------------------------------------- |
| `--season`            | `2026`                  | Season to export.                                                    |
| `--out`               | required                | Folder to write.                                                     |
| `--dev-share`         | `0.15`                  | Share of rides that go to dev.                                       |
| `--salt`              | `<out>/export-salt.txt` | Salt for ride ids and the split. Created at random on the first run. |
| `--limit`             | none                    | Only the first _n_ results.                                          |
| `--no-strip-metadata` | metadata is stripped    | Keep names and descriptions inside GPX copies.                       |
| `--force`             | off                     | Overwrite an export already in `--out`.                              |

The export prints counts only: by status, by scoring class, by track source, by split, the routes that could not be built and the tracks that could not be fetched, each with its distinct reasons. It never prints a row.

It writes:

```text
../fv-data/dev/        hand this over
../fv-data/heldout/    keep
../fv-data/export-salt.txt   keep, with the held-out share
```

### 2. Hand over the dev share

Send the `dev` folder (zip it) by a private channel. It is still private rider data: see [Privacy](#privacy).

Also send the export's printed summary. It has counts only.

### 3. Score the held-out share

```bash
npx tsx scripts/finish-validator/score.ts --data ../fv-data/heldout
```

Send back **the whole block it prints, verbatim**, from the first `====` line to the last. That block holds counts, rates and exception codes: no ride ids, no times of day, no places.

The exit code is `1` when a refused ride was validated, `0` otherwise.

To try other limits (the option names are those of `ValidatorOptions` in `lib/finish-validator/types.ts`):

```bash
echo '{ "corridorM": 200, "maxGapKm": 2 }' > ../fv-data/options.json
npx tsx scripts/finish-validator/score.ts --data ../fv-data/heldout --options ../fv-data/options.json
```

The block names the options that differ from the defaults, so a score always says what it was run with.

### 4. Looking at single rides (pass mark 2)

"Every exception has a reason the organizer agrees is true" cannot be scored by a machine. The block lists how many rides carry each exception code. To judge them, write the per-ride detail and sample it yourself:

```bash
npx tsx scripts/finish-validator/score.ts --data ../fv-data/heldout --details --i-am-mark
```

This writes `../fv-data/heldout/out/rides.csv` (one line per ride: ruling, verdict, exception codes, times) and `out/verdicts/<rideId>.json` (the full verdict with every reason in words). **Keep these.** Report back only a count, for example "sampled 30 exceptions, 29 true, 1 wrong: `control_missed` on a control whose coordinates are wrong".

Without `--i-am-mark`, `--details` refuses to run on held-out rides. On the dev share it runs freely:

```bash
npx tsx scripts/finish-validator/score.ts --data ../fv-data/dev --details
```

### Dry run with invented rides

To see the whole pipeline work before touching production:

```bash
npx tsx scripts/finish-validator/make-synthetic-dataset.ts --out /tmp/fv-synthetic
npx tsx scripts/finish-validator/score.ts --data /tmp/fv-synthetic/dev
```

The block says `SYNTHETIC DATA: not a score`, twice. It is not a score.

## What the block says

- **The table.** Organizer's ruling (approved, refused) against the validator's verdict: `validated`, `review` (needs a person, with reasons), `unreadable` (the file could not be used), `unavailable` (no file could be had, or the ride's route could not be built).
- **Pass mark 1: zero false validations.** No refused ride is validated. `FAIL` on one. If the set has no refused ride the line still says `PASS`, with a warning that nothing was tested.
- **Pass mark 2.** Not machine-scored. Counts of rides by exception code, so you know what to sample, and how many of them fell on rides you approved.
- **Pass mark 3: 8 in 10 approved rides clear with no human.** `validated ÷ all approved rides in the set` decides `PASS` or `FAIL`. A second line gives the rate over approved rides that had a usable track and route, to show how much of the shortfall is missing evidence (private Strava links, routes with no RideWithGPS line) rather than the validator's judgement.
- **Check-ins.** Where a rider also used the digital card, each check-in is compared with the stay the track shows at that control: 0 when the check-in falls between arrival and departure, otherwise minutes to the nearer end. Median and worst.
- **Elapsed time.** Validator's elapsed time against your `finish_time` on approved rides: how many within 2, 5 and 10 minutes, and the worst.
- **Time per ride.** Median and worst seconds to read the file and validate it.

## The status mapping

`results.status` is one of `pending`, `finished`, `dnf`, `dns`, `otl`, `dq`. A rider's own link can only set `finished`, `dnf` or `dns`. Only an organizer can set `otl` or `dq`.

| Final status | Scoring class                          | Why                                                                          |
| ------------ | -------------------------------------- | ---------------------------------------------------------------------------- |
| `finished`   | **approved**, once the ruling is final | The organizer accepted the ride.                                             |
| `otl`, `dq`  | **refused**                            | Only an organizer sets these.                                                |
| `dnf`        | **refused**, once the ruling is final  | Not a finish. Validating it would be a false validation whoever recorded it. |
| `dns`        | left out (not a claim)                 | Nobody says a ride happened.                                                 |
| `pending`    | not exported                           | No ruling.                                                                   |

A ruling is **final** when either:

- an organizer wrote the row: `organizer_edited_at` is set, **or** the row was never submitted by the rider nor pre-filled by the digital card (an organizer typed it), **or** the audit log shows an admin update after the rider's submission; or
- the event's results were sent to ACP (`events.status = 'submitted'`): the organizer let the rider's entry stand.

A `finished` or `dnf` row with neither is the rider's word only. It is exported but left out of the score, and counted on the "no final ruling" line.

Each ride records which of these it rests on (`ruling.basis`), and the export summary counts them.

Things the data cannot say, which you should know when reading a score:

- **What the rider first claimed.** An organizer's edit overwrites `status` and `finish_time`. A `dnf` an organizer wrote may have been claimed as a finish, or reported as a DNF and only annotated. Both count as refused; the block splits refused rides into "by an organizer" and "dnf reported by the rider" so you can see how many are of the unambiguous kind.
- **`organizer_edited_at` is new** (migration of 2026-12-23, no backfill). For almost all of 2026 it is empty, so most approvals rest on "event submitted to ACP" and most organizer edits are found through the audit log.
- **The rider's typed time.** `finish_time` holds the organizer's time once they edit it. The validator is given the typed time (to compare, never to trust) only for rows no organizer has written.
- **Pre-rides** are checked against the rider's approved pre-ride start, as the app does.

## How the dev share is chosen

- Each ride gets a number between 0 and 1 from a hash of its result id and the salt. Under `--dev-share` (0.15) it is dev, otherwise held out. Same salt, same split: exporting again later moves no ride, and new results fall on one side or the other on their own.
- The split is stratified by scoring class. If a class (say, refused) has two rides or more and the hash put none in dev, the one with the lowest number moves to dev, so the dev share has an example of it. A class with a single ride is left where the hash put it.
- The export says so when no refused ride exists, when dev has none, or when held-out has none.
- The salt is in `export-salt.txt`. Keep it. Without it nobody can work out which result a ride id is, and you cannot reproduce the split.

## Privacy

- **The held-out share stays on your machine.** Only the totals block leaves it.
- **The dev share is still private.** A track is where a person was, minute by minute, often starting from their home. Do not commit it, publish it, or paste any of it into an issue. Delete it when the work is done.
- Ride ids are a salted hash of the result id. No names, emails, rider ids, result ids or event ids are written. Events are described only by type, distance, direction, start offset and start time; the route line and control names are written, because the validator needs them.
- Links are recorded by provider only (`strava_activity`, `ridewithgps_trip`, ...). The URL is never written, in either share. A track fetched from a link is saved as a bare GPX of positions and times.
- GPX and TCX files are copied with identifying elements removed, by default: `<metadata>`, `<author>`, `<name>`, `<desc>`, `<cmt>` and `<link>` in GPX; `<Author>`, `<Notes>` and `<UnitId>` (the device serial) in TCX. Positions and times are untouched. **FIT files are copied as they are**: they are binary and can carry the device's serial number and the rider's profile (weight, age). Files in UTF-16 are also copied as they are.
- The organizer's `note` on a result is written as it is, in both shares. If your notes name riders, tell us and we will drop the field.
- `score.ts` prints no per-ride line unless `--details` is given, and refuses `--details` on held-out rides without `--i-am-mark`.

## The dataset format

A dataset is a directory. `formatVersion` is 1.

```text
meta.json
rides.jsonl
routes/<routeRef>.json
tracks/<rideId>.<gpx|tcx|fit|bin>
out/                      written by score.ts --details
```

### meta.json

```json
{
  "formatVersion": 1,
  "kind": "real",
  "split": "heldout",
  "season": 2026,
  "createdAt": "2026-12-27T15:04:05.000Z",
  "devShare": 0.15,
  "rides": 512,
  "note": "..."
}
```

`kind` is `real` or `synthetic`. `split` is `dev` or `heldout`; every ride in the directory has the same.

### rides.jsonl

One JSON object per line, one line per ride. Types: `DatasetRideRecord` in `lib/finish-validator/dataset.ts`.

| Field                     | Type               | Meaning                                                                                                          |
| ------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `rideId`                  | string, 16 hex     | `sha256("ride:" + salt + ":" + results.id)`, first 16 characters.                                                |
| `split`                   | `dev` \| `heldout` |                                                                                                                  |
| `event.type`              | string             | `events.event_type`.                                                                                             |
| `event.nominalKm`         | number             | The distance the time limit is taken from.                                                                       |
| `event.routeKm`           | number \| null     | Length of the route line.                                                                                        |
| `event.startAt`           | number \| null     | Official start, epoch ms (the rider's pre-ride start for a pre-ride).                                            |
| `event.direction`         | string             | `events.direction`.                                                                                              |
| `event.startOffsetKm`     | number \| null     | `events.start_offset_km`.                                                                                        |
| `event.preRide`           | `true`, or absent  | The rider rode an approved pre-ride.                                                                             |
| `spec`                    | object \| null     | The `RideSpec` the validator is given, with `route` replaced by `routeRef`. Null when it could not be built.     |
| `specError`               | string, or absent  | Why `spec` is null, in the words an organizer would be shown.                                                    |
| `routeSource`             | string \| null     | `rwgps` (full track), `stored_geometry` (simplified line) or `synthetic`.                                        |
| `controlsSource`          | string, or absent  | `event_controls`, `rwgps` or `none`.                                                                             |
| `track.file`              | string \| null     | Path under `tracks/`, relative to the directory.                                                                 |
| `track.link`              | string \| null     | Provider of the submitted link. Never the URL.                                                                   |
| `track.unavailableReason` | string, or absent  | Why there is no file.                                                                                            |
| `submittedElapsedMin`     | number \| null     | Minutes the rider typed, when no organizer has written the row since.                                            |
| `ruling.status`           | string             | `results.status`.                                                                                                |
| `ruling.finishTime`       | string \| null     | `results.finish_time`, elapsed `HH:MM`.                                                                          |
| `ruling.organizerEdited`  | boolean            | An organizer wrote the row.                                                                                      |
| `ruling.eventSubmitted`   | boolean            | The event's results went to ACP.                                                                                 |
| `ruling.riderSubmitted`   | boolean            | The rider sent the result through their link.                                                                    |
| `ruling.basis`            | string             | `organizer_stamp`, `organizer_entered`, `audit_log`, `event_submitted` or `none`.                                |
| `ruling.note`             | string, or absent  | `results.note`.                                                                                                  |
| `checkins`                | array, or absent   | Digital check-ins: `{ controlIndex, at, method }`. `controlIndex` points into `spec.controls`; `at` is epoch ms. |

`spec` holds `startAt`, `nominalKm`, `routeKm`, `controls` (`name`, `km`, `lat`, `lng`, `radiusM`; no database id; in ride order: reversed and alternate-start rides are already turned round), `routePrecisionM`, `submittedElapsedMin` and `routeRef`.

When a result has both an uploaded file and a link, the file is used; the link is fetched only if the file cannot be downloaded.

### routes/&lt;routeRef&gt;.json

```json
{
  "points": [
    [44.1, -79.6, 0],
    [44.1004, -79.6002, 0.047]
  ]
}
```

Each point is `[lat, lng, km from the ride's start]`. `routeRef` is the first 16 characters of the SHA-256 of the file's text, so rides on the same route in the same direction share one file.

### tracks/

The file as the rider submitted it (metadata stripped as described above), or the GPX written from a fetched link. `.bin` means the format could not be recognised; the validator will report it unreadable, as it would in the app.

## Code

| File                                                                 | What                                                             |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `lib/finish-validator/dataset.ts`                                    | Format types, reader and writer, ride ids, the split, stripping. |
| `lib/finish-validator/scoring.ts`                                    | Status mapping, confusion table, pass marks, the totals block.   |
| `scripts/finish-validator/export-dataset.ts`                         | The production export.                                           |
| `scripts/finish-validator/score.ts`                                  | The scorer.                                                      |
| `scripts/finish-validator/make-synthetic-dataset.ts`                 | The dry-run dataset.                                             |
| `tests/unit/lib/finish-validator/dataset.test.ts`, `scoring.test.ts` | Tests.                                                           |

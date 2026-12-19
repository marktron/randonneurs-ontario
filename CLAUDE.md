# Development Rules

## Safety

- Always ask before resetting the local Supabase database, because a reset wipes whatever local data is in it.

## Before building

- Before changing queries or constraints, check the existing CHECK constraints, triggers, enums and schema definitions. Query the schema if unsure.
- Look at how similar features are already built and follow that pattern unless there's a reason to diverge.
- For work that spans DB, server actions, UI and email, look for edge cases in the data first: NULLs, default values, and records that share a parent.

## Verification

- Before the first code change of a session, run `npm run test:run && npm run typecheck`, so later failures can be told apart from existing ones.
- For bug fixes, write a failing test that reproduces the issue, confirm it fails, then fix it.
- Before calling work complete, run `npm run typecheck` and `npm run lint`. Before committing, run the full suite with `npm run test:run`.
- Docs-only changes can skip all of these.
- New features need test coverage and an update in `docs/`.

## Frontend and UI

- Follow `docs/style_guide.md`.
- Check whether the app is already running at `http://localhost:3000/` before starting a dev server.
- For UI changes, capture Playwright screenshots of the affected pages and look at them. Two exceptions, where tests are enough: `app/admin/` (login may be unavailable) and pages that need seeded DB state, such as `/results/submit/[token]` and `/registration/manage/[token]`. If you skip the screenshot, say so and why in the completion summary.

## Testing Pitfalls

These rules exist because each was violated and shipped silently (see `docs/TESTING.md` → "Avoiding Test Rot"):

- **No suite may be excluded from CI.** If `vitest.config.mts` excludes a path from the default run (e.g. `tests/integration-real`), `.github/workflows/ci.yml` must run it in a dedicated job. An excluded suite that gates nowhere will rot unnoticed.
- **Run the real-DB suite when behavior changes.** Changes to registration, memberships, rate limiting, slug generation, or anything touching the DB schema/triggers/RLS require `npm run test:integration-real` locally. The mock-based suite cannot catch this drift — it ignores tables, columns, and filters.
- **Never hardcode absolute dates in fixtures.** Compute them relative to today (e.g. an `isoDaysFromNow(n)` helper). Fixed future dates silently expire and turn "upcoming" into "past."
- **Real-DB tests must be idempotent and order-independent.** Clean up by _every_ shared natural key, not just `id` (e.g. also by `email` — duplicates break lookups). Reset module-level/in-memory state (rate limiters, caches) between tests. Confirm by running the suite twice.
- **A test must fail when the behavior it names breaks.** Assert the specific outcome; avoid assertions that pass for incidental reasons (a perpetually-skipped branch, a count that matches by coincidence).
- **Bulk inserts must give every row the same keys, explicitly.** supabase-js normalizes a mixed-key `.insert([...])` to the union of columns and sends missing keys as NULL, silently bypassing column defaults (raw PostgREST rejects this with PGRST102). A bare `{...}` row next to one that sets `status` lands with `status: NULL`, not the default.
- **Run local Supabase with the pinned CLI** (`npx supabase ...`, pinned in devDependencies to match the `setup-cli` version in CI). CLI 2.106.0 dropped the service_role bootstrap grants on reset, and every real-DB test failed with `42501 permission denied`; 2.116.0 is verified fixed (versions between were not tested). Bump the devDependency and the CI pin together.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

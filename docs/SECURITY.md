# Security

This document describes the security measures in place and guidelines for maintaining them.

## Authentication & Authorization

- **Admin authentication** uses Supabase Auth with email/password
- **Middleware** (`proxy.ts`) protects all `/admin/*` routes by verifying:
  1. User is authenticated (has valid session)
  2. User exists in the `admins` table
- **Server actions** use `requireAdmin()` to verify admin access before mutations

### Admin roles

There are three roles in the `admins` table: `super_admin`, `admin`, and
`chapter_admin`. The role name records a person's _primary_ affiliation; it is
**not** a data-access boundary.

- **All three roles have full read/write access to every chapter's data.** This
  is intentional. Chapter admins routinely help run and administer events for
  other chapters, so `chapter_admin` is deliberately **not** chapter-scoped for
  writes. `requireAdmin()` (`lib/auth/get-admin.ts`) grants access to anyone with
  a row in the `admins` table, and admin writes go through the service-role
  client (`getSupabaseAdmin()`), which bypasses RLS by design.
- **`super_admin` is the only elevated role.** It gates user management and other
  org-wide operations via `isSuperAdmin()` / `isFullAdmin()` (`lib/auth/roles.ts`).

> **Note for auditors:** a `chapter_admin` being able to mutate another chapter's
> events, routes, results, news, or pages is **expected behaviour, not a
> vulnerability**. Do not "fix" this by adding chapter-scoping to the write
> actions. The `is_chapter_admin()` RLS helper in the migrations exists for
> possible future read-scoping and is not an enforcement gap. The real access
> boundary is: authenticated + present in the `admins` table (any role) vs.
> everyone else.

## Row Level Security (RLS)

All Supabase tables have RLS policies. The three-client pattern ensures proper access:

| Client                         | Use Case     | RLS                         |
| ------------------------------ | ------------ | --------------------------- |
| `getSupabase()`                | Public reads | Enforced                    |
| `createSupabaseServerClient()` | Auth checks  | Enforced                    |
| `getSupabaseAdmin()`           | Admin writes | Bypassed (server-side only) |

**Never import `getSupabaseAdmin()` in client components.**

### Hidden riders

The `riders_select_public` RLS policy also enforces the **hidden rider** feature:
a rider flagged `hidden` is invisible to `anon` (base table, public views, and
PostgREST embeds) while remaining visible to the service role used by admin and
the My Rides lookup. SECURITY DEFINER record/award RPCs bypass RLS and are
filtered explicitly. See [hidden-riders.md](hidden-riders.md).

## Security Headers

The following headers are set on all responses via `next.config.ts`:

- `X-Frame-Options: DENY` - prevents clickjacking
- `X-Content-Type-Options: nosniff` - prevents MIME-type sniffing
- `Referrer-Policy: strict-origin-when-cross-origin` - limits referrer leakage
- `Permissions-Policy` - disables camera, microphone, geolocation

## Anti-Spam on Public Forms

Event registration (`/register/[slug]`, `/register/permanent`) is publicly accessible. The honeypot guard returns a silent `{ success: true }` so bots can't infer that it tripped:

- **Honeypot field** — `HoneypotField` renders a hidden `ro_check` input in each registration form. The field name avoids tokens password managers recognize (`url`, `website`, `homepage`, `email`, `name`) and carries `data-1p-ignore`, `data-lpignore`, `data-bwignore`, and `data-form-type="other"` so 1Password, LastPass, and Bitwarden skip it. Real users can't see or tab to it; bots that fill every field trip the guard. Checked at the top of `registerForEvent`, `registerForPermanent`, and `completeRegistrationWithRider`.

Rate limiting by email applies as a second layer: `isRegistrationRateLimited` in `lib/actions/registration/validation.ts` allows 10 attempts per email per 15 minutes and is called by `registerForEvent`, `registerForPermanent`, and `completeRegistrationWithRider` right after contact validation. Free-text fields are capped server-side too (team name 100 characters, permanent-ride start location 200).

`initBotId` (in `instrumentation-client.ts`) still runs client-side on `POST /register/*` so signals stream into the Vercel BotID dashboard for observability. The server-side `checkBotId()` check was removed: in basic mode (the only mode available on the Hobby plan) it produced false positives on confirmed real users, silently dropping their registrations. Deep analysis would likely fix that but is Pro/Enterprise-only — revisit if the honeypot stops being sufficient.

When the honeypot fires, `logSilentDrop()` emits a Sentry `warning` tagged `guard: 'honeypot'` and `action: 'registerForEvent' | 'registerForPermanent' | 'completeRegistrationWithRider'`, with `eventId`/`routeId` and a truncated SHA-256 of the email (`emailHash`) in `extra`. This lets real-user reports ("the success screen showed but no row was created") be correlated to a guard without leaking PII or signalling anything back to the client.

## Input Validation

- **Email templates** escape all user-supplied values with `escapeHtml()` to prevent HTML injection
- **Server actions** validate required fields and data formats before database operations
- **File uploads** validate file type (allowlist) and file size (max 5MB images, 10MB rider submissions)
- **Slug validation** uses regex to ensure only `[a-z0-9-]` characters

## Redirect Safety

The admin login page validates redirect URLs to prevent open redirect attacks. Only paths starting with `/admin` are allowed as redirect targets.

## Secrets Management

- `SUPABASE_SERVICE_ROLE_KEY` is server-side only (no `NEXT_PUBLIC_` prefix)
- `CRON_SECRET` authenticates the cron endpoints via Bearer token. pg_cron sends the same value from a Supabase Vault secret (`app_cron_secret`), so the two must match
- `.env*` files are in `.gitignore`
- Sentry `dataCollection` is pinned to the pre-v11 no-PII baseline (user info, cookies, bodies, query params and identifying headers are not sent)

## Email Security

- All emails are sent from a verified sender address (`fromEmail`)
- Admin emails use `replyTo` rather than spoofing the `from` address
- Email logs do not contain user email addresses

## Capability Token Protection

`registrations.management_token` and `results.submission_token` are capability tokens used for unauthenticated rider self-service flows (`/registration/manage/[token]` and `/results/submit/[token]`). These columns are hidden from the anonymous PostgREST role:

| Table           | Mechanism                                                                | Hidden Column                           |
| --------------- | ------------------------------------------------------------------------ | --------------------------------------- |
| `registrations` | `public_registrations` view (excludes the token, `notes` and `rider_id`) | `management_token`, `notes`, `rider_id` |
| `results`       | Column-level `GRANT` (excludes the token)                                | `submission_token`                      |

All server actions that need the tokens use `getSupabaseAdmin()` (service role), which bypasses grants. Public queries use `public_registrations` (view) and the column-restricted `results` table.

The view carries no rider identity, so a registration cannot be joined to a rider by the anon role. Registrant names come only from the `get_registered_riders` RPC, which masks name and slug in SQL unless the rider shared their registration and is not hidden. Do not add `rider_id` back to the view or embed `riders(...)` through it. Covered by `tests/integration-real/registration/public-registrations-privacy.test.ts`.

Regression tests in `tests/integration-real/token-column-security.test.ts` verify that the anonymous client cannot read either token column.

### Rider email change tokens

`rider_email_change_requests.token` is a third capability token: it lets the holder move a rider's email to the address recorded on the request. It is sent only to the address the rider already has on file. The table has RLS enabled with a single admin-only SELECT policy, and `anon` has no grants on it. See "Rider match claims" in `docs/registration-forms.md`.

## Storage Bucket Policies

The app uses two Supabase Storage buckets with distinct access policies:

| Bucket              | Public Read | Anonymous Insert | Notes                                                                   |
| ------------------- | ----------- | ---------------- | ----------------------------------------------------------------------- |
| `images`            | Yes         | No               | Admin uploads via service-role client                                   |
| `rider-submissions` | Yes         | No               | Rider uploads via service-role client in `lib/actions/rider-results.ts` |

Both buckets restrict write access to the service-role client (`getSupabaseAdmin()`), which bypasses RLS. Anonymous/public INSERT policies are not used — application-level token validation (submission tokens for riders, admin auth for images) gates access before the service-role upload occurs.

Regression tests verify these policies against the local DB:

- `tests/integration-real/rider-submissions-bucket-policy.test.ts` — anonymous uploads to `rider-submissions` are rejected.
- `tests/integration-real/images-bucket-policy.test.ts` — both anonymous and freshly-signed-up authenticated users are rejected from the `images` bucket and `images` metadata table.

## Guidelines for Contributors

1. Always use `requireAdmin()` at the start of admin server actions
2. Never log PII (emails, names) to console or Sentry
3. Use parameterized queries via the Supabase client (never string concatenation)
4. Escape user input when building HTML strings (use `escapeHtml()`)
5. Validate redirect URLs - only allow relative paths to known routes
6. Keep `SUPABASE_SERVICE_ROLE_KEY` server-side only

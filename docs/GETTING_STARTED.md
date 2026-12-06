# Getting Started Guide

This guide will walk you through setting up your development environment for the Randonneurs Ontario website.

## Prerequisites

Before you begin, make sure you have the following installed:

| Requirement | Version | How to Check       | Install Link                                     |
| ----------- | ------- | ------------------ | ------------------------------------------------ |
| Node.js     | 24.x    | `node --version`   | [nodejs.org](https://nodejs.org)                 |
| npm         | 11+     | `npm --version`    | Comes with Node.js                               |
| Docker      | Latest  | `docker --version` | [docker.com](https://www.docker.com/get-started) |
| Git         | Latest  | `git --version`    | [git-scm.com](https://git-scm.com)               |

Docker is required because the local Supabase instance runs in containers.

## Step 1: Clone the Repository

```bash
git clone <repository-url>
cd randonneurs-ontario
```

## Step 2: Install Dependencies

```bash
nvm use
npm install
```

This installs all the project dependencies defined in `package.json`.

Use Node 24.x. `.nvmrc` selects Node 24; run `nvm install` if it is not
installed. The repository's `.npmrc` requires releases to be at least seven
days old.

After a Playwright version bump, run `npx playwright install chromium webkit`
so the local browser cache matches the new version.

### Dependency compatibility (reviewed September 12, 2026)

`npm outdated` still reports these newer majors, which are intentionally deferred:

| Package                | Compatible version | Reason                                                                                                                                                                         |
| ---------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `eslint`               | 9.x                | `eslint-plugin-react` and `eslint-plugin-jsx-a11y` do not support ESLint 10 in their peer ranges.                                                                              |
| `typescript`           | 6.x                | `typescript-eslint` requires TypeScript below 6.1.                                                                                                                             |
| `@vitejs/plugin-react` | 5.2.x              | Installing 6.1.1 fails peer resolution: its optional Babel integration selects a Babel 8 transform plugin alongside the existing Babel 7 tooling. Version 5.2 supports Vite 8. |
| `@types/node`          | 24.x               | Keep declarations aligned with the Node 24 runtime instead of exposing Node 26 APIs.                                                                                           |

Recheck these peer requirements before upgrading; do not use `--force` or
`--legacy-peer-deps` to bypass them. The upgrade includes the
[DayPicker v10 class-name migration](https://daypicker.dev/upgrading) and the
[Vitest 5 matcher integration changes](https://vitest.dev/guide/migration/).

`npm audit` also reports a moderate advisory through ExcelJS's `uuid` dependency.
ExcelJS 4.4.0 is already its latest release; npm's proposed fix downgrades ExcelJS
to 3.4.0, so it is not applied as part of this upgrade.

## Step 3: Set Up Environment Variables

Copy the example environment file:

```bash
cp .env.local.example .env.local
```

For local development, the environment variables will be populated after starting Supabase (Step 4).

### Required Environment Variables

| Variable                        | Description                                                                                       | Where to Get It                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase API URL                                                                                  | `npx supabase status` after starting                    |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anonymous key                                                                              | `npx supabase status` after starting                    |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server-side admin key                                                                             | `npx supabase status` after starting                    |
| `AWS_ACCESS_KEY_ID`             | AWS IAM access key for SES (optional for dev)                                                     | [AWS IAM Console](https://console.aws.amazon.com/iam)   |
| `AWS_SECRET_ACCESS_KEY`         | AWS IAM secret key for SES (optional for dev)                                                     | [AWS IAM Console](https://console.aws.amazon.com/iam)   |
| `AWS_REGION`                    | AWS region for SES (default: `us-east-1`)                                                         | Set in `.env.local`                                     |
| `SES_FROM_EMAIL`                | Verified sender address for SES                                                                   | Set in `.env.local`                                     |
| `SES_CONFIGURATION_SET`         | SES configuration set for monitoring (optional)                                                   | Set in `.env.local`                                     |
| `SES_OVERRIDE_RECIPIENT`        | Redirect all emails to this address (dev only)                                                    | Set in `.env.local`                                     |
| `NEXT_PUBLIC_CURRENT_SEASON`    | Current riding season year                                                                        | Set to current year (e.g., `2027`)                      |
| `CRON_SECRET`                   | Secret for authenticating cron jobs (production only)                                             | Generate a random string (e.g., `openssl rand -hex 32`) |
| `REVALIDATE_SECRET`             | Secret for on-demand cache revalidation (production)                                              | Generate a random string (e.g., `openssl rand -hex 32`) |
| `YEAR_IN_REVIEW_SECRET`         | Signs year in review links (32+ characters; unset = links cannot be made or opened)               | Generate a random string (e.g., `openssl rand -hex 32`) |
| `SLACK_AWARDS_WEBHOOK_URL`      | Slack Workflow Builder webhook trigger URL for award announcements (optional; unset = cron no-op) | Slack workspace admin (workflow webhook trigger)        |
| `SLACK_AWARDS_WEBHOOK_TOKEN`    | Shared secret the Slack workflow checks (optional; unset = cron no-op)                            | Slack workspace admin (set in the workflow)             |

## Step 4: Start Local Supabase

Start the local Supabase instance (this runs PostgreSQL and other services in Docker):

```bash
npx supabase start
```

**First time?** This will download Docker images and may take a few minutes.

After starting, you'll see output like this:

```
Started supabase local development setup.

         API URL: http://127.0.0.1:54321
     GraphQL URL: http://127.0.0.1:54321/graphql/v1
  S3 Storage URL: http://127.0.0.1:54321/storage/v1/s3
          DB URL: postgresql://postgres:...@127.0.0.1:54322/postgres
      Studio URL: http://127.0.0.1:54323
    Inbucket URL: http://127.0.0.1:54324
      JWT secret: super-secret-jwt-token-with-at-least-32-characters-long
        anon key: eyJhbGc...
service_role key: eyJhbGc...
```

**Copy the values** to your `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...(anon key from above)
SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...(service_role key from above)
NEXT_PUBLIC_CURRENT_SEASON=2027
```

## Step 5: Initialize the Database

Apply all migrations and load seed data:

```bash
npx supabase db reset
```

This will:

1. Apply all SQL migrations from `supabase/migrations/`
2. Load seed data from `supabase/seed.sql`

Optionally, load membership data and rider PII (email, ccn_id, etc.):

```bash
psql -h localhost -p 54322 -U postgres -d postgres -f supabase/seed-memberships.sql
```

This file is gitignored and generated by `./scripts/generate-seed.sh`. See `docs/database-setup.md` for details.

## Step 6: Start the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

You should see the Randonneurs Ontario homepage!

## Step 7: Create an Admin User (Optional)

To access the admin dashboard at `/admin`, you need an admin user:

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key> \
ADMIN_EMAIL=admin@example.com \
ADMIN_PASSWORD=password123 \
ADMIN_NAME="Test Admin" \
npx tsx scripts/create-admin.ts
```

Now you can log in at `/admin/login` with those credentials.

## Useful URLs During Development

| URL                                                 | Description                      |
| --------------------------------------------------- | -------------------------------- |
| [localhost:3000](http://localhost:3000)             | Main website                     |
| [localhost:3000/admin](http://localhost:3000/admin) | Admin dashboard                  |
| [localhost:54323](http://127.0.0.1:54323)           | Supabase Studio (database admin) |
| [localhost:54324](http://127.0.0.1:54324)           | Inbucket (local email testing)   |

## Dev-Only Data Attributes

In development mode, UI elements that render database entities include `data-dev-*` attributes to help you find the corresponding database records.

When inspecting an element in browser DevTools, you'll see:

- `data-dev-table`: The database table name (e.g., "awards")
- `data-dev-id`: The record's primary key

This makes it easy to find records in Supabase Studio when debugging. These attributes are stripped in production builds.

Currently supported: Award badges, ride results (on rider pages), events (on calendar and results pages)

## Common Commands Reference

### Development

```bash
npm run dev          # Start development server
npm run build        # Production build
npm run lint         # Run ESLint
```

### Database

```bash
npx supabase start   # Start local Supabase
npx supabase stop    # Stop local Supabase
npx supabase db reset     # Reset database (re-apply migrations + seed)
npx supabase migration new <name>   # Create new migration
npx supabase status  # Show local URLs and keys
```

### UI Components

```bash
npx shadcn@latest add <component>   # Add new shadcn/ui component
```

## Project Structure Quick Reference

Here's where to find things:

| I want to...                  | Look in...                    |
| ----------------------------- | ----------------------------- |
| Add a new page                | `app/` directory              |
| Create a new component        | `components/`                 |
| Add a database query          | `lib/data/`                   |
| Add a form submission handler | `lib/actions/`                |
| Modify database schema        | `supabase/migrations/`        |
| Add an email template         | `lib/email/templates.ts`      |
| Update chapter info           | `lib/chapter-config.ts`       |
| Add a UI primitive            | `components/ui/` (use shadcn) |

## Troubleshooting

### "Docker is not running"

Start Docker Desktop before running `npx supabase start`.

### "Port 54321 already in use"

Another Supabase instance may be running. Stop it:

```bash
npx supabase stop
npx supabase start
```

### "Missing environment variables"

Make sure:

1. `.env.local` exists
2. You copied values from `npx supabase status`
3. You restarted the dev server after changing `.env.local`

### Database is empty

Run `npx supabase db reset` to apply migrations and seed data.

### Can't log in to admin

1. Make sure you created an admin user (Step 7)
2. Check Supabase Studio (localhost:54323) to verify the user exists in `auth.users`

### Type errors in Supabase queries

Regenerate types after schema changes:

```bash
npx supabase gen types typescript --local > types/supabase.ts
```

## Next Steps

Once you're set up:

1. Read the [Architecture Overview](./ARCHITECTURE.md) to understand the codebase
2. Read the [Data Layer Guide](./DATA_LAYER.md) to understand data fetching
3. Check the [Style Guide](./style_guide.md) for UI conventions
4. Browse the codebase - start with `app/page.tsx` (homepage)

## Getting Help

- Check existing documentation in the `docs/` folder
- Look at similar code patterns in the codebase
- Ask in the team chat

Welcome to the team!

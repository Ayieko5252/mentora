# Releasing Mentora safely: staging and production

Plain-English guide. "Production" is the live site real learners use.
"Staging" is a private copy where you try changes first.

## What production is today
- **Host:** Netlify. The React app is served from `client/dist`; the API runs as one
  Netlify Function (`server/functions/api.mjs`). Netlify builds every push to `main`.
- **URL:** not written in this repo. It is the "Production URL" at the top of your
  Netlify site overview.
- **Database:** Postgres. The API uses `DATABASE_URL`, or Netlify DB's
  `NETLIFY_DATABASE_URL` when `DATABASE_URL` is not set (`server/src/lib/db-url-setup.js`).
- **Payments:** Stripe, when `STRIPE_SECRET_KEY` is set.

## What staging will be
- A `develop` branch on GitHub, deployed by Netlify as a **branch deploy** at
  `develop--<your-site-name>.netlify.app`.
- Its **own database** (a Neon branch or a second Netlify DB) and its **own secrets**
  (Stripe *test* keys, a different `JWT_SECRET`), so testing never touches real
  learners, purchases or money.

## Before merging this change (required, or the live site breaks)
This change adds safety checks that refuse to run with unsafe settings. In Netlify:
**Site configuration > Environment variables**, check these on the **Production** context:
1. `JWT_SECRET` must be a random value of **at least 32 characters**
   (make one with `openssl rand -hex 32`). Without it the API refuses to start and
   every `/api` call fails. Changing it signs everyone out once; that is expected.
2. `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` must be set. Without them,
   purchases now fail with "Payments are not configured" instead of being given
   away for free. (`ALLOW_MOCK_PAYMENTS=true` turns free mock purchases back on;
   never set it on production.)
3. In the production database, look for users whose email ends in `@mentora.dev`.
   Those are demo accounts whose passwords were published in this public repo.
   Delete them, or at least change their passwords, before anything else.
4. Do **not** set `NODE_ENV=production` in `netlify.toml` or with the "Builds" scope:
   the build would skip the Prisma tool and fail. It is not needed; the API detects
   production on Netlify by itself.

How the API decides it is production: `NODE_ENV=production`, or Netlify
`CONTEXT=production`, or running on Netlify/Lambda in any context other than
`deploy-preview`, `branch-deploy` or `dev`. If Netlify does not pass `CONTEXT` to the
function, staging is also treated as production, which is the safe default: give
staging a strong `JWT_SECRET` and either Stripe test keys or `ALLOW_MOCK_PAYMENTS=true`.

## One-time setup (owner, in dashboards)
1. **GitHub:** create the `develop` branch from `main` (Branches > New branch).
   Then Settings > Branches > Add rule for `main` (and `develop`): "Require a pull
   request before merging" and "Require status checks to pass": pick the `checks`
   jobs (Server, Client, Secret scan). Dependabot needs `develop` to exist.
2. **Netlify branch deploy:** Site configuration > Build & deploy > Continuous
   deployment > Branches and deploy contexts > Configure. Production branch stays
   `main`. Branch deploys: "Let me add individual branches" > `develop`.
3. **Staging database:** in Neon (or the Netlify DB panel), create a branch of the
   production database named `staging`, or a new empty database. Copy its
   connection string.
4. **Environment variables per context** (Netlify > Environment variables > edit each
   > "Different value for each deploy context"). Remove any "same value for all
   deploy contexts" for these, or previews will use the live database:

   | Variable | Production | Branch deploys (develop) and Deploy Previews |
   |---|---|---|
   | `DATABASE_URL` | production DB | staging DB |
   | `JWT_SECRET` | 32+ random chars | a different 32+ random chars |
   | `STRIPE_SECRET_KEY` | live key `sk_live_...` | test key `sk_test_...` |
   | `STRIPE_WEBHOOK_SECRET` | live webhook secret | test webhook secret |
   | `CLIENT_ORIGIN` | production URL | `https://develop--<site>.netlify.app` |
   | `ALLOW_MOCK_PAYMENTS` | (not set) | `true` only if you have no test keys |

   Scope them to "Functions" (and "Builds" is harmless). In Stripe test mode, add a
   webhook to `https://develop--<site>.netlify.app/api/purchases/webhook`.
5. **Schema history (recommended, once):** there is no `server/prisma/migrations`
   folder yet. With help, run `prisma migrate diff --from-empty
   --to-schema-datamodel prisma/schema.prisma --script` into
   `prisma/migrations/0_init/migration.sql`, then mark it applied on each existing
   database with `prisma migrate resolve --applied 0_init` (Prisma's "baselining"
   guide). After that, schema changes go through `prisma migrate deploy`.

## Everyday flow
1. Make a branch from `develop` (e.g. `feature/quiz-timer`) and ask AI to build there.
2. Open a pull request into `develop`. The `checks` workflow runs; Netlify adds a
   Deploy Preview link on the PR (it uses the staging settings above).
3. Merge into `develop`. Test the real flow on `develop--<site>.netlify.app`:
   sign up, log in, buy with a Stripe test card (4242 4242 4242 4242), open a course,
   take a quiz, download a PDF.
4. When staging is good, open a pull request from `develop` into `main`. Read the
   list of changes, then merge. Netlify publishes production.
5. Database changes: apply to staging first (`DATABASE_URL=<staging>
   npx prisma migrate deploy`), test, back up production, then apply to production
   **before** merging the code that needs it.

## Seeding is destructive
`npm run seed` deletes all users, purchases and content before seeding. It now
refuses to run against any non-local database (or `NODE_ENV=production`, or
Netlify) unless `ALLOW_SEED=true`, never wipes existing data without
`ALLOW_SEED=true`, and only creates the demo accounts on a local database (or with
an explicit `SEED_DEMO_USERS=true`, which you must never use on production).
`npm run reseed:recipes` and `npm run seed:reset` have the same guard. Never run any
of them with the production `DATABASE_URL` in your `.env`. `npm test`
(`scripts/smoke.mjs`) also writes test data: run it only locally or on staging.

## Back up before every release that touches data
- **Neon / Netlify DB:** check your plan's point-in-time restore window (Neon
  console > Project > Settings > Storage / History retention). That is your main
  safety net.
- **Your own copy** (needs Postgres tools installed):
  `pg_dump "<production DATABASE_URL>" -Fc -f mentora-YYYY-MM-DD.dump`.
  Keep it somewhere private; it contains learners' emails and password hashes.

## Rolling back
- **Code:** Netlify > Deploys > open the last good deploy > "Publish deploy".
  This is instant. Netlify then stops auto-publishing; once `main` is fixed, click
  "Start auto publishing" (Deploys page). Also revert the bad merge on GitHub so
  `main` matches what is live.
- **Data:** Neon console > Branches > production > "Restore" to a time just before
  the release (or restore your `pg_dump` with `pg_restore --clean -d "<url>" file.dump`).
  This loses anything written after that time, so note new sign-ups/purchases first.
- **Schema:** Prisma has no automatic "down" migrations. Undo a schema change with
  a new migration, or by restoring the database as above.

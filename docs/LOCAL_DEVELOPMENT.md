# Local development — Helm حلم (`helm-platform`)

Full local MVP path uses **free** tooling only. Paid APIs stay mocked until Helmy Shehab approves them.

## Prerequisites

| Tool | Version (pinned / target) | Notes |
|------|---------------------------|-------|
| Node.js | **22.x** Active LTS | Required |
| pnpm | **10.33.4** | Via `packageManager` field |
| Docker Engine | 24+ | For Postgres / Supabase local |
| Supabase CLI | **2.x** latest stable | Preferred Auth/DB/Storage stack |
| Flutter SDK | **stable** (3.24+) | For `helm_mobile` |
| Git | 2.x | Required |

Optional: Android Studio / Xcode emulators; Mailhog (Compose profile `notify`).

## Quick start

```bash
cp .env.example .env
pnpm install
pnpm codegen

# Option A — Supabase local (recommended)
supabase start
supabase db reset          # migrations + seed.sql (includes catalog-media Storage bucket)

# Option B — plain Postgres fallback (CI-compatible)
docker compose -f docker/docker-compose.yml up -d postgres
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  MIGRATION_MODE=plain-postgres SEED=true ./scripts/apply-migrations.sh
# Explicitly SKIPs supabase/migrations/SUPABASE_ONLY entries when Storage is absent.
# Default MIGRATION_MODE=supabase fails closed without storage.buckets/objects.

# API (AUTH_PROVIDER=mock by default — backend unit tests only)
pnpm --filter @helm/helm-backend dev
# Public:  http://127.0.0.1:8080/v1/health | /v1/ready | /v1/meta
# Authed:  http://127.0.0.1:8080/v1/me  (Bearer mock JWT from tests / MockAuthAdapter)

# Web / admin
pnpm --filter helm-web dev             # :3000
pnpm --filter helm-admin dev           # :3001

## helm-admin auth (Step 6.4)

Admin UI login uses **Supabase email/password + SSR cookies**. It does **not** use `AUTH_PROVIDER=mock`.

1. After `supabase db reset`, create Auth users pinned to seed account UUIDs:

```bash
DEMO_STAFF_PASSWORD='choose-a-local-only-password' \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=... \
node scripts/seed-local-staff-auth.mjs
```

2. Run the API with JWT verification against local Supabase:

```bash
AUTH_PROVIDER=supabase_jwt \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_ANON_KEY=... \
SUPABASE_JWT_SECRET=... \
pnpm --filter @helm/helm-backend dev
```

3. Open `http://127.0.0.1:3001/login` and sign in as `demo.operator@helm.local` / `demo.admin@helm.local` / `demo.super@helm.local` using `DEMO_STAFF_PASSWORD`.

Staff authorization still comes from `identity.user_roles` via `GET /v1/me` (`rolesSource=database`). Customer demo Auth users must not enter the staff shell.

# Mobile
cd apps/helm_mobile && flutter pub get && flutter run
```

## Provider defaults (Gate 3)

| Env var | Local default | Meaning |
|---------|---------------|---------|
| `AI_PROVIDER` | `mock` | Deterministic offline AI |
| `PAYMENT_PROVIDER` | `mock` | No real charges |
| `FLIGHT_PROVIDER` | `mock` | Static demo quotes |
| `NOTIFY_PROVIDER` | `console` | Logs only |

## Generated clients (Gate 1)

Edit `packages/openapi/openapi.yaml` only, then:

```bash
pnpm codegen
```

Never hand-edit `packages/api-client-ts/src/generated` or `packages/api-client-dart/lib/src/generated`.

## Database artifacts (Gate 2)

| Artifact | Path |
|----------|------|
| Config | `supabase/config.toml` |
| Migrations / RLS | `supabase/migrations/*.sql` |
| Seed | `supabase/seed.sql` |

Apply with `supabase db reset` (full Storage) or:

```bash
# Plain Postgres / CI
MIGRATION_MODE=plain-postgres SEED=true ./scripts/apply-migrations.sh

# Supabase DB URL (Storage required; fail closed)
MIGRATION_MODE=supabase SEED=true ./scripts/apply-migrations.sh
```

Opt-in real Storage REST check (not run in CI by default):

```bash
RUN_STORAGE_INTEGRATION=1 STORAGE_PROVIDER=supabase \
  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  pnpm --filter @helm/helm-backend exec node --import tsx --test \
  test/catalog-media-storage.integration.test.ts
```

## Staging checks

### Traveler signup and email confirmation

The Flutter web signup request sends the app's deployment directory as its email return URL. In the hosted **staging** Supabase project's **Authentication → URL Configuration**, include the exact redirect URL `https://helmyshehab.github.io/HelmAPP/`, including the trailing slash. Use the staging traveler URL as the Site URL when staging is dedicated to that preview. Supabase uses its Site URL if the requested redirect is absent from the allowlist.

Keep email confirmation enabled. Use an approved QA inbox that can receive the staging confirmation email. When using Supabase's built-in SMTP service, check that the mailbox is eligible for delivery. Verify a fresh guest starts Build, submits signup, receives the email, and can return to the original Helm browser tab to resume the pending journey. Keep confirmation links and credentials out of shared test logs.


For the private destination cover rollout, deploy the backend that issues signed destination cover URLs first. Verify both existing covers still load through the catalog, then apply `20261128130000_private_destination_cover_storage.sql` to staging. This switches the existing bucket to private in place. Recheck the catalog and confirm the old unsigned URLs no longer work. Use the updated Admin for staff previews.

- In Traveler staging, submit a test Ubud draft and Istanbul draft. Review each request in Admin, then refresh Trips as the traveler and check the updated status.
- On a dedicated test place, upload, replace, and remove a cover in Admin. Refresh Explore after each change, and check a hotel and activity in Build. Use a draft test record to confirm staff can preview the cover before publication.
- Signed covers expire after five minutes. Reopen the catalog to fetch a fresh URL when checking an expired link.

## Trip Mode redesign pending release verification

The Trip Mode UI redesign on `feature/trip-mode-ui` is ready for review. These items remain pending before merging to `main`:

- Native iOS and Android camera, permissions, cancellation, and private-file persistence.
- Physical-device keyboard and composer behavior.
- Fully local authenticated end-to-end testing.
- Mixed local/staging environment configuration.
- Full application regression before merging to `main`.

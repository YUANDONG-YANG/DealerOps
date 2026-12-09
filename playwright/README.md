# DealerOps E2E tests

Browser end-to-end tests for the React frontend and .NET gateway, written with Playwright.

## Prerequisites

1. MySQL, the .NET SDK and Node.js as for `start-local.sh`, plus an `ai-service` for AI-dependent
   cases: the shared one on 8082 (started by `start-local.sh`), or a private one (see
   [Private AI service](#private-ai-service)).
2. Install dependencies once:

```bash
cd playwright
npm install
npx playwright install chromium
```

## Private test stack

Tests never run against the shared development stack (web 5174, gateway 8080, core 8081,
database `dealer_core`). `scripts/e2e-stack.sh` builds core and gateway from the working tree and
runs them with the React dev server on their own ports and database:

| Part | Address |
| --- | --- |
| Web | `http://localhost:5175` |
| Gateway | `http://127.0.0.1:18080` |
| Core | `http://127.0.0.1:18081` |
| Database | `dealer_core_e2e` (created on first start; schema by `EnsureCreated`) |

The script refuses to start if it would use the shared ports or database. The default
`dealer_core_e2e` database is recreated on each stack start so runs begin with clean data. A
custom `E2E_DB_NAME` is preserved unless `E2E_RESET_DB=1` is set. Logs are in `.stack/logs/`.
Override with `E2E_CORE_PORT`, `E2E_GATEWAY_PORT`, `E2E_WEB_PORT`, `E2E_DB_NAME`.
The test client derives its default URLs from `E2E_WEB_PORT` and `E2E_GATEWAY_PORT`.
Explicit `E2E_WEB_URL` and `E2E_GATEWAY_URL` values take precedence; keep them aligned with
the stack when running locally. Test configuration rejects local targets on shared development
ports (5174, 8080, 8081, 8082), even when remote seeding is enabled.

### Private AI service

The stack calls the shared `ai-service` on 8082 unless `E2E_AI_URL` is set. When the shared one is
not running, or should not be touched, build and run a private copy on its own port and point the
stack at it. Its `appsettings.json` pins the port in `Kestrel:Endpoints:Http:Url`, so override that
key rather than `AI_PORT`:

```bash
dotnet build ../backend/dotnet/DealerOps.AiService/DealerOps.AiService.csproj -o <out-dir>
(cd <out-dir> && ASPNETCORE_ENVIRONMENT=Development INTERNAL_TOKEN=dealer-internal \
  Kestrel__Endpoints__Http__Url=http://127.0.0.1:18082 dotnet DealerOps.AiService.dll) &
E2E_AI_URL=http://127.0.0.1:18082 scripts/e2e-stack.sh restart
```

The AI provider key comes from the service's own Development configuration; never put it on the
command line or in this repository.

## Running

| Command | Purpose |
| --- | --- |
| `npm test` | Rebuild and (re)start the private stack, then run the full suite |
| `npm run test:only -- tests/crm.spec.ts` | Run specs against the already running stack |
| `npm run test:roles` | Start the private stack and walk every page as the admin and the dealer user (desktop and phone) |
| `npm run test:role-migration` | Run the one-shot dealership role migration against legacy data (own database, no browser) |
| `npm run stack:start` / `npm run stack:stop` | Start or stop the private stack |
| `npm run test:ui` | Interactive UI mode with time-travel debugging |
| `npm run report` | Open the last HTML report |
| `npm run codegen` | Record a new flow in the browser and generate code |
| `npm run autofix` | Run the suite and let Claude Code fix failures (see below) |

The suite runs in three projects after `setup`. `chromium` runs the specs in parallel. After it,
`platform` runs the `*.platform.spec.ts` files, which change platform-wide settings such as the ad
compliance rules, and `serial` runs the tests tagged `@serial`, which need a real AI verdict that the
AI provider's rate limit can skip under parallel load. Both run on one worker. Run one of them alone
with `--project=<name> --no-deps`.

Failed tests keep a trace, screenshot and video under `test-results/`.
Open a trace with `npx playwright show-trace <path>/trace.zip`.

## Layout

| Path | Contents |
| --- | --- |
| `tests/global.setup.ts` | Seeds dealerships and staff (runs first) |
| `tests/api/` | Gateway API acceptance tests: tenancy, dealership roles, vehicles (including source Other), vehicle details and payments, sale HST and returns, shared inventory and its photos, cover photos, customers (status, export, ID documents), ads and admin ad rules, admin dealerships, assistant, leads, work orders, reports, buyer site, vehicle share, community, catalog/photos, contract |
| `tests/ui/` | Browser tests per page: DMS (list, form, source Other, detail, sell, payments and bill of sale, sale and return, other dealerships, vehicle view, row photos, share), CRM (list, status, view, export, ID documents), ads, admin, assistant, leads, dashboard and sales report, buyer site and disclaimer, community, team roles, team/profile, register/landing, cross-cutting |
| `tests/*.spec.ts` | Login, route guards and navigation smoke tests |
| `tests-migration/` | The dealership role migration test; outside `tests/` so the browser suite never picks it up |

Test titles start with the requirement IDs they cover (for example `AT-12 / AD-R07`), taken from
`requirements/DealerOps-Requirements.md` and `requirements/analysis/06-Pages-and-Acceptance.md`.
A failing test whose assertion matches the requirement points to an application defect; do not
weaken it to make the suite pass.

AI-dependent cases skip when the gateway reports the AI service as down; every new AI-dependent
case must call `aiAvailable(request)` and skip the same way, so a run without AI shows skips, not
failures. When several suites run
at the same time, give each run its own `--output` directory so they do not clear each other's
`test-results/`.

## Role migration test

`npm run test:role-migration` covers the one-shot dealership role migration
(`requirements/iteration-2/CR-Role-Hierarchy-2026-11-03.md` §4, runbook
`deploy/ROLE-MIGRATION-2026-11-03.md`). It uses `playwright-migration.config.ts`,
`tests-migration/role-migration.spec.ts` and `scripts/role-migration.sh`, and needs no browser,
gateway, Vite or seed, so it is not part of `npm test`.

The patch only runs inside `dealer-core`'s startup, once per database, behind a marker row in
`schema_patch`. The browser suite cannot exercise it: `e2e-stack.sh` recreates `dealer_core_e2e`
on every start, so `EnsureCreated` builds an empty schema and the patch runs over zero rows, and
the seed is loaded only after core is already up. The migration test therefore drives its own
core:

1. `scripts/role-migration.sh prepare` recreates its database (`dealer_core_role_migration`,
   override with `ROLE_MIGRATION_DB_NAME`), builds core into `.stack/role-migration/build`, starts
   it once on port `18581` (`ROLE_MIGRATION_CORE_PORT`) so `EnsureCreated` builds the schema,
   stops it, deletes the patch marker — the runbook's own revert step, §5.2 — and loads
   `scripts/role-migration-fixture.sql` (mixed-case `staff`/`manager`, an all-staff dealership,
   a dealership with several managers, one that already has an owner, an inactive-only one, one
   with no members, and sold vehicles with and without a `VEHICLE`/`SELL` audit row).
2. The first `run` starts core against those rows, so the patch migrates them.
3. The second `run` starts core again; the marker is claimed, so nothing may change.

The script refuses `dealer_core` and `dealer_core_e2e` and the shared and browser-stack ports, and
it never starts or stops either of those stacks, so it is safe to run while they are up.
Assertions read MySQL directly, because the point is the stored rows, not an API projection.
Logs are in `.stack/role-migration/logs/`.

## Test data

`tests/global.setup.ts` runs first and idempotently creates two dealerships (`E2E Motors` with
`e2e.staff` and `e2e.staff2`, `E2E Rival Autos` with `e2e.rival`) through the admin API. Each
dealership gets one owner, listed first in `support/env.ts`, because the platform admin binds the
first owner directly and only files a join request after that; the seed approves those requests as
the owner. The seeded tiers are `e2e.staff` = OWNER, `lafe` = MANAGER, `e2e.staff2` = SALES and
`e2e.rival` = OWNER of the rival dealership. Specs that need their own hierarchy use
`createDealership`, `bindOwner` and `addMember` from `support/api.ts`. Specs
that change accounts create their own throwaway dealership and staff instead. Specs sign in by calling the login API and
injecting the token into `sessionStorage`, so only `auth.spec.ts` exercises the login form.

The same setup also seeds the team's standard dealer-user account (`lafe`, see
`E2E_DEALER_USER`) into `E2E Motors`, so `npm run test:roles` signs in with the same two accounts
developers use on the shared development stack: the platform admin and that dealer user.

Seeding only runs against `localhost` unless `E2E_ALLOW_REMOTE_SEED=1` is set. All of it lands in
`dealer_core_e2e`, so the development database stays clean.

## Configuration

All values are read from environment variables with local defaults (`support/env.ts`):

| Variable | Default |
| --- | --- |
| `E2E_WEB_URL` | `http://localhost:5175` |
| `E2E_GATEWAY_URL` | `http://127.0.0.1:18080` |
| `E2E_ADMIN_USER` / `E2E_ADMIN_PASSWORD` | local admin from `start-local.sh` |
| `E2E_STAFF_USER` / `E2E_STAFF_PASSWORD` | seeded staff account |
| `E2E_DEALER_USER` / `E2E_DEALER_PASSWORD` | standard dealer-user account for `test:roles` (local default in `support/env.ts`) |
| `E2E_DEALER_NAME` | `E2E Motors` |

Never commit real credentials; pass them through the environment.

## Writing tests

- Import `test` and `expect` from `support/fixtures.ts`, not from `@playwright/test`.
- Use the `adminPage` or `staffPage` fixture for a signed-in page.
- Every test automatically fails on uncaught page errors, app console errors and 5xx
  responses. Errors logged by third-party widgets (such as Google sign-in) are ignored.
- Prefer `getByRole`, `getByLabel` and `getByPlaceholder` over CSS selectors.
- Use unique values (for example `Date.now()`) for fields that must be unique.
- Do not use fixed sleeps; rely on auto-waiting assertions.

## Automatic fixing

`npm run autofix` runs the suite up to `MAX_ROUNDS` times (default 3). After each failing
run it calls `claude -p` with the failure log and artifacts and asks for the smallest fix in
application source. Guard rails:

- The agent may not edit `playwright/` or configuration files; the script also verifies tracked
  and non-ignored untracked files after each round, including deletions and restored changes,
  by comparing file fingerprints and stops with exit code 3 on a violation. Ignored local files
  are not covered by this fingerprint check.
- It never commits, pushes or resets. Review the diff yourself before committing.
- When backend source changes, the script rebuilds and restarts the private stack before the
  next round; the shared development stack is never restarted.
- Each round's analysis is saved in `.autofix/claude-round-<n>.md`.

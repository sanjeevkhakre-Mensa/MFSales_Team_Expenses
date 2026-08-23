# MYFITNESS - SALES TEAM Expense Management System

A database-backed expense management application for MyFitness's field sales teams —
submission → validation → maker-checker approval → deduction → finalization →
disbursement, replacing the manual Excel-based TA/DA claim process.

Excel is used only for: an optional bulk import path (Admin → Bulk Import, also how
expenses older than the direct-entry window get processed — see below), and export/backup
documents generated **from** the database, never the other way around.

See `CHANGELOG.md` for what's changed recently.

## Architecture

```
frontend/   Plain HTML/CSS/JS pages (no build step, no framework) served by Express
backend/
  src/routes/      HTTP layer, one file per resource — backend-enforced RBAC on every route
  src/services/    Workflow engine, audit, notifications, settings, claim numbering, exports
  src/rules/       Business-rule engines: policy/TADA, distance, validation, deductions
  src/middleware/  JWT auth + role guard, error handler
  src/utils/       Shared helpers (Prisma client, access-control checks, cycle-window rule)
  scripts/         backup-data.js / restore-data.js — see "Backup & Restore" below
  prisma/          schema.prisma (single source of truth), migrations, seed.js
```

- **Database**: PostgreSQL via Prisma ORM. `backend/prisma/schema.prisma` is the source of
  truth for every table.
- **Auth**: bcrypt password hashing + JWT. Every route re-checks the caller's role, and for
  SM(=ASM)/RSM/NSM specifically, that they are the employee's *actual* assigned reviewer —
  never trusts the frontend for authorization (the frontend hides controls the user
  couldn't use anyway, purely for UX; the backend is the only real gate).
- **Maker-Checker Approval Matrix**: the number of approval levels depends on the *maker's
  own designation*, not a fixed pipeline —
  - SO / ASE / BDE (as maker) → ASM → RSM → Central Team (3 levels)
  - ASM (as maker) → RSM → Central Team (2 levels)
  - RSM (as maker) → NSM → Central Team (2 levels)
  - NSM (as maker) → Central Team only (1 level)

  The chain is computed once at submission and snapshotted onto the claim
  (`ExpenseClaim.reviewChain`), so a later designation change never alters an
  already-in-progress claim's rules. Central Team is the sole final authority — there is
  no reject/send-back step; a checker only ever Approves, optionally preceded by a
  Deduction. (`backend/src/services/workflowService.js`)
- **Designation vs. review role** — two separate concepts. A **Designation**
  (SO/ASE/BDE/ASM/RSM/NSM) is the level an employee holds for their *own* travel claims. A
  **review role** (SM=ASM/RSM/NSM/CENTRAL_TEAM/HRBP_PAYROLL/MANAGEMENT/ADMIN) is a
  `UserRole` grant that lets a login *approve other people's* claims. The same person often
  holds both (an RSM-designation employee usually also holds the RSM review role for their
  own reportees) but they're independent — e.g. Central Team is a pool role with no 1:1
  assignment, and many real employees hold two review roles at once (both ASM and RSM for
  different teams), which is exactly why the frontend action-panel visibility check
  verifies the *specific* assignment (`employee.smId`/`rsmId`/`nsmId`), not just role
  membership.
- **Direct-entry date window**: a Sales User can only punch expenses for the current month
  and the 2 months before it (`backend/src/utils/cycleWindow.js`, enforced on both claim
  creation and submission; Admin is exempt). Older expenses: download the template
  (`GET /import/expense-claims/template`, any authenticated user; pre-filled with the
  requester's own details), fill it in, send it to Admin, who bulk-imports it as a DRAFT
  claim via Admin → Bulk Import (`backend/src/services/excelImportService.js`).
- **Distance**: pluggable provider (`DISTANCE_PROVIDER=google|mapbox|none`). With no key
  configured it reports "not verified" rather than inventing a number. When
  `GOOGLE_MAPS_API_KEY` is set, New Expense's From/To City fields upgrade to live Google
  Places search.
- **Policy engine**: rates live in `PolicyRate` (Policy Master), versioned by
  `PolicyVersion` with effective-date windows — historical claims keep the policy that was
  active on the travel date even after rates change later.

## Setup

Requires Node.js 18+ and a PostgreSQL 13+ instance (this project currently runs against a
local **embedded-postgres** instance for dev — no admin rights or separate install needed;
see below).

```bash
cd backend
cp .env.example .env      # then edit DATABASE_URL, JWT_SECRET, etc.
npm install
npx prisma migrate deploy # or `npx prisma migrate dev` in development
node prisma/seed.js       # only on a genuinely fresh database — see warning below
npm run dev               # serves API + frontend on http://localhost:4000, auto-restarts on src/ changes
```

Open `http://localhost:4000/login.html`.

**Do not re-run `node prisma/seed.js` against a database that already has real data** — it
was written for bootstrapping a brand-new environment, not merging into one already in use.
Take a backup first (see below) if you're ever unsure.

### Local embedded Postgres

This environment doesn't run a system-installed Postgres; instead a small standalone
script (`start.js`, using the `embedded-postgres` npm package) manages a local, persistent
Postgres instance on port `55432` — data lives in a `pgdata/` folder next to that script,
completely separate from this project's own folder. If the expense app can't reach its
database, this is very likely stopped (see Troubleshooting). Because this bundled
distribution only ships `postgres.exe`/`pg_ctl.exe`/`initdb.exe` (no `pg_dump`/`psql`), the
backup/restore tooling below uses Prisma directly instead of standard Postgres dump tools.

### Seeded / current accounts (password `Passw0rd!123` unless reset)

| Email | Role |
|---|---|
| `admin@fmcg.local` | Admin |
| `central.team@fmcg.local` | Central Team (sole final approval authority) |
| `hrbp@fmcg.local` | HRBP / Payroll |
| `management@fmcg.local` | Management |
| `<employeeCode>@fmcg.local`, e.g. `mb1928@fmcg.local` | Sales User — one per real employee |

Real employees get their ASM/RSM/NSM review roles from real reporting-line data — see
Admin → User Management → "Bulk Onboard New Users" to create logins for anyone who doesn't
have one yet (never guesses a role; derives it from who actually reports to them).

## Backup & Restore

Two independent layers — **code** (git) and **data** (the scripts below). Both matter: git
alone won't save you from a bad data migration, and a data backup alone won't save you from
a bad code change.

### Code — git

Every meaningful change should be a commit; every verified-working milestone should be a
tag. To restore code to a known-good point:

```bash
git log --oneline                 # find the commit/tag you want
git tag                           # list named stable points, e.g. stable_release, v1
git checkout <tag-or-commit>      # inspect it without touching your current work
# or, to actually roll the working tree back (make sure current work is committed/stashed first):
git reset --hard <tag-or-commit>
```

`git status` before any of the above — if you have uncommitted changes you care about,
commit or `git stash` them first. Never `git reset --hard`/`git clean -f` without checking.

### Data — backup-data.js / restore-data.js

```bash
cd backend
node scripts/backup-data.js [label]     # writes ../backups/<timestamp>[_label]/data.json
```

Run this before any risky change (a schema migration, a bulk data edit, before letting an
admin script touch real records). It's read-only against the database — always safe to run.

To restore a backup (**destructive** — wipes every table it covers before reinserting; the
whole operation is wrapped in a single transaction, so a failure partway through rolls back
to the untouched original state rather than leaving the database half-restored):

```bash
node scripts/restore-data.js ../backups/2026-08-23T.../data.json --yes
```

Omitting `--yes` prints what would be wiped and exits without changing anything — use that
first to sanity-check you have the right file.

**What this backs up**: every row in every table (employees, claims, items, deductions,
audit log, etc.) as one human-readable JSON file. **What it does not back up**: uploaded
document files (`backend/storage/documents/`) or generated export files
(`backend/storage/exports/`) — back those up with a plain file copy if you need them, and
the actual Postgres data files (`pgdata/`, see above) if you'd rather restore at the
filesystem level (stop postgres first, copy the whole `pgdata/` folder, treat that copy as
your backup — restoring means replacing `pgdata/` with the backup copy while postgres is
stopped, then starting it again).

`backups/` is git-ignored on purpose — it's real employee/claim data and must never be
committed. Copy it somewhere private (an encrypted drive, not email/chat) if you want an
off-machine copy.

### Suggested rhythm

- Before any major change: `node scripts/backup-data.js pre-<what-youre-about-to-do>`.
- After verifying a change actually works end-to-end: commit it, and tag it
  (`git tag stable_release -f` or a version like `git tag v7`) so there's always a named,
  known-good point to fall back to.
- If something breaks: **diagnose the actual root cause first** (check `server.log`,
  reproduce it, understand why) rather than immediately restoring — restoring hides the
  symptom but not the cause, and you'll likely hit it again. Once you understand it, decide
  whether a targeted fix or a restore is the faster safe path.

## What's implemented

- Full claim lifecycle: Draft → Submit → System Validation → (chain per maker's
  designation, see above) → Finalized → Ready for Disbursement → Paid.
- Automatic validation engine (re-runnable on demand by Central Team): employee/hierarchy
  checks, city-tier mapping, local-vs-outstation checks, distance variance, minimum-TC
  check, policy-rate calculation, duplicate detection, document presence, and the local
  TA-DA monthly-cap check as an automatic, ledgered SYSTEM deduction.
- Deduction ledger: every deduction (system or human) is an immutable, stage-tagged row;
  nothing is ever overwritten. Reconciliation (`original − deductions == payable`) is
  enforced before a claim can be finalized.
- Full audit trail (who/when/what/why, `AuditLog` — never updated or deleted) plus a
  per-claim timeline view. Admin-only claim reset preserves this trail permanently even
  after the claim itself is deleted.
- Exception Center, role-scoped dashboards with KPIs (compact K/L/Cr notation) and charts,
  the full report catalogue with Excel export, and a full multi-sheet data-backup export
  (System Settings → "Export Backup").
- Admin masters: Employees (with Level 1/2/3 Approver mapping), Cities, Designations, Policy
  versions/rates, Expense Cycles, Users/roles (incl. bulk onboarding), System Settings.
- Excel bulk import (Admin → Bulk Import) — also the path for backdated expenses (see
  "Direct-entry date window" above).
- Journey Plan: employees plan visits ahead of the month; the validation engine flags a
  mismatch against what was actually claimed.
- Notifications: in-app is the system of record; email (SMTP) and WhatsApp (Meta Business
  Cloud API) are optional side channels that silently no-op until configured.
- Collapsible sidebar (persisted) and collapsible nav sections; dark/light theme toggle.

### Deliberately flagged as "Policy Configuration Required"

Never guessed — configure these in Admin → Policy Master before they're needed:
- RSM and NSM designations have no rate at any tier (never specified in the source policy).
- Tier 3 ASM local rate.
- Exact TC data source, admin/planning-day rules, meal-claim handling — all
  admin-configurable `SystemSetting` values rather than hard-coded assumptions.

## Known gaps / open items

- The GitHub remote (`Sanjeevkhakre/MFSales_Team_Expenses`) is currently **public** — a
  decision on whether to keep it that way or make it private is still pending before the
  first push, since this contains real business logic.
- The `FINAL_APPROVER` role/enum value still exists (one dormant real account holds it) —
  kept for historical-data compatibility rather than a live deployment decision; it plays
  no part in the active approval flow.
- `review-queue.html` and `dashboard.html` haven't yet been checked for the same
  role-vs-specific-assignment gap that was just fixed in `claim-detail.html` (see
  CHANGELOG 2026-08-23) — flagged as a follow-up, not yet verified either way.
- No automated test suite beyond the `tests/` scaffold; verification so far has been
  live manual/scripted end-to-end runs against the real database.
- Teams notification delivery and repeated-route pattern detection are not built (see
  original spec phases).
- `npm audit`'s one flagged (moderate) vuln is in `uuid`'s v3/v5/v6 `buf`-param path,
  transitively pulled in by `exceljs`; this project's own usage calls v4 with no args, so
  it isn't reachable — left as-is rather than a forced breaking upgrade.

## Troubleshooting

**"localhost refused to connect" / can't reach the app at all**
The local Postgres and/or the API server aren't running (very likely after a machine
restart/sleep — neither auto-starts on boot in this setup).
1. Start Postgres: from the folder containing `start.js` (see "Local embedded Postgres"
   above), run `node start.js` and wait for `READY` in its output.
2. Start the API: `cd backend && npm run dev`, wait for
   `MYFITNESS - SALES TEAM Expense Management API listening on port 4000`.
3. Reload the browser.

**The server keeps restarting on its own / requests intermittently fail**
Almost certainly the dev-watch scope — confirm `package.json`'s `dev` script uses
`--watch-path=src` (not a bare `--watch`, which watches the entire tree including
`node_modules`, and will restart on every touch a cloud-sync client makes to those files).

**A page/feature looks stale after I changed CSS or a static HTML/JS file**
Hard-refresh the browser tab (Ctrl+Shift+R). Static files are served with normal HTTP
caching; a plain reload can serve a cached copy from before your change.

**"Policy Configuration Required" / a rate shows as unconfigured**
Working as intended — see "Deliberately flagged" above. Set the rate in Admin → Policy
Master; it is never auto-filled with a guess.

**A workflow action 403s ("You are not the assigned X for this employee")**
Also working as intended — review actions require being the employee's *specific* assigned
ASM/RSM/NSM, not just holding that role somewhere in the org. Check Employee Master →
Level 1/2/3 Approver for that employee, or act as Admin if it's genuinely unassigned.

**Something broke after a change and you're not sure why**
1. Check `backend/server.log` for the actual error first.
2. Don't immediately restore over it — find the root cause, since a restore alone won't
   stop it recurring.
3. If you do need to roll back: code via `git`, data via `scripts/restore-data.js` — see
   "Backup & Restore" above.

## Security pass

- `helmet` for standard security headers. CSP is deliberately left off — every page is a
  plain inline-`<script>` HTML file with no build step, and a default CSP would block the
  app outright.
- CORS is same-origin-only by default (`ALLOWED_ORIGINS` opts in a separately hosted
  frontend/mobile client).
- Server fails to start if `JWT_SECRET` is unset or under 16 characters.
- Minimum 10-character password; admin-issued resets/bulk-onboarding always generate a
  random temporary password server-side, shown exactly once, never accepted from the
  request.
- Every reviewer action re-verifies the caller is the employee's *actual* assigned
  ASM/RSM/NSM (not just role-holder) and blocks self-approval; pool roles (Central Team,
  HRBP, Management, Admin) intentionally have no 1:1 assignment.
- Negative-amount / invalid-date guards on claim line-item input.
- Not yet done: dependency-level penetration testing, rate-limit tuning under real load,
  a CSP retrofit.

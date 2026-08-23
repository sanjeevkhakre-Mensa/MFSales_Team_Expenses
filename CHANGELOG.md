# Changelog

Major, functional changes only — not every file touched. Newest first. See git log for the
full file-by-file history once this repo is committed.

## 2026-08-23

- **Reliability fix**: dev server (`npm run dev`) was watching the entire project tree,
  including `node_modules` — since the project folder lives inside OneDrive, its sync
  client kept touching files there and triggering restarts mid-request (the intermittent
  connection-reset issue seen earlier). Scoped to `--watch-path=src` only.
- **Backup & Restore**: added `backend/scripts/backup-data.js` / `restore-data.js` (full
  logical DB backup/restore via Prisma — see README "Backup & Restore"). Restore is
  transaction-wrapped: an error partway through rolls back instead of leaving the database
  half-restored. Verified round-trip against the real live database inside a deliberately
  rolled-back transaction (zero risk, confirmed working).
- Git repository initialized for the project (previously untracked). **Push to the remote
  (`Sanjeevkhakre/MFSales_Team_Expenses`) is paused pending a decision on repo visibility**
  — it's currently public, and this codebase contains real business logic; recommend
  making it private first.
- Fixed a real access-control bug in `claim-detail.html`: the "Review Actions" panel was
  shown to anyone holding a stage's role (e.g. RSM), not specifically the employee's
  *assigned* RSM — meaning a dual-role person (common in real org data — e.g. both ASM and
  RSM) saw action buttons for claims they had no real authority over. Now mirrors the
  backend's actual assignment check.
- Added a Central Team reviewer login, then removed it again per follow-up instruction
  (keeping the existing `central.team@fmcg.local` as the sole Central Team identity).

## 2026-08-22

- **Maker-Checker Approval Matrix**: replaced the fixed 4-stage pipeline (ASM→RSM→Final
  Approval→Central, same for everyone) with a chain that depends on the *maker's own
  designation* — SO/ASE/BDE → ASM→RSM→Central (3 levels), ASM → RSM→Central (2), RSM →
  NSM→Central (2), NSM → Central (1). Added `NSM` as a real review role (`Employee.nsmId`,
  `RoleName.NSM`), backfilled from real org data (K Rajesh is the real NSM for all 3 real
  RSMs). Chain is snapshotted onto the claim at submission (`ExpenseClaim.reviewChain`) so
  a later designation change never alters an in-progress claim's rules.
- **No more reject/send-back**: per explicit decision, checkers only ever Approve
  (optionally preceded by a Deduction) — `sendBack()`/`rejectClaim()` now always refuse.
- **Final Approver retired** from the active flow entirely (Central Team is the sole final
  authority) once the last claims still on the legacy 4-stage chain were gone. Nav, KPIs,
  stage maps, and the disbursement export's now-always-zero "Final Approval Deduction"
  column were all cleaned up to match.
- Merged the `SR` and `SR_SO` designations into `SO` — verified first that both had zero
  real employees and identical policy rates to `SO` at every tier, so nothing was lost.
- **Bulk onboarding**: Admin → User Management → "Bulk Onboard New Users" creates a login +
  one-time temporary password for every active employee who doesn't have one yet, with
  roles derived from real reporting-line data (never guessed). "Export User List" added
  alongside it (no passwords — those are provably unrecoverable, bcrypt-hashed).
  Level 1/2/3 Approver dropdowns in Employee Master now list only ASE/ASM/RSM/NSM
  employees (previously the full company roster), pulled from a dedicated query rather
  than whatever page of the main table happened to be loaded.
- **Direct-entry date window**: Sales Users can only punch expenses for the current month
  and the 2 before it (enforced server-side on both claim creation and submission, Admin
  exempt). Older expenses use a downloadable Excel template
  (`GET /import/expense-claims/template`, any authenticated user) that an Admin bulk-
  imports via the pre-existing Bulk Import page.
- **Admin data tools**: "Reset / Delete This Expense" on Claim Detail (Admin-only,
  mandatory reason, refuses on `PAID` claims, full dependent-record cleanup incl. physical
  files, permanent audit trail via `AuditLog` even after the claim itself is gone) and
  "Export Backup (All Expense Data)" on System Settings (5-sheet Excel: Claims, Items,
  Deductions, Documents, Workflow Actions — every claim regardless of status).
- Full data reset performed at the user's explicit request ahead of real go-live: all 40
  test/seed claims deleted, claim-number sequences reset to start fresh, and the two
  `DEMO-SM-001`/`DEMO-RSM-001` placeholder accounts removed (their one blocking real-claim
  reference was itself part of the reset).
- **Design pass**: real MyFitness brand blue (`#00aeef`, pulled from myfitness.in's own
  CSS) applied to the sidebar wordmark, active-nav-item icon, and a solid gradient topbar
  banner (with light/dark-safe contrast variants — logo exempt from contrast rules per
  WCAG, everything else uses a contrast-checked darker/lighter variant as appropriate).
  Dashboard KPIs shown in compact Indian notation (K/L/Cr) for large numbers; a stray
  `.card + .card` margin rule was breaking the 3-chart grid's alignment, fixed; bar charts
  now floor nonzero-but-tiny values to a visible minimum height instead of an invisible
  hairline. Collapsible sidebar (click-to-collapse, auto-collapses on navigation, choice
  persisted) and collapsible nav sections (Approvals/Control & Compliance/Administration,
  collapsed by default).

## Earlier (see prior session context / audit findings)

- Initial build through the original spec's Phase 1–8 (claim lifecycle, validation engine,
  deduction ledger, audit trail, admin masters, Excel bulk import, Journey Plan,
  notifications) — see README "What's implemented".
- A 6-agent parallel security/correctness audit found and fixed 10 real bugs: missing
  authorization on document routes, a claims-list scoping bypass, overly-broad ownership
  checks, missing claimId-match checks on item update/delete, missing status guards on
  reject/send-back, a null-assignee bypass in reviewer authorization, an unbounded
  deduction (could exceed the claim amount), a claim-number race condition (now
  transaction-wrapped), and a falsy-zero bug in the local-days-cap check.

/* eslint-disable no-console */
// Restores a backup produced by backup-data.js. DESTRUCTIVE: wipes every table covered by
// the backup before reinserting — so it only ever runs with an explicit --yes flag, and the
// whole wipe+reinsert runs inside ONE transaction, so a failure partway through rolls back
// to the untouched original state instead of leaving the database half-restored.
//
// Usage:  node scripts/restore-data.js <backups/2026-08-23T.../data.json> --yes
const fs = require('fs');
const path = require('path');
const prisma = require('../src/utils/prisma');

const RESTORE_ORDER = [
  'designation', 'city', 'policyVersion', 'policyRate',
  'employee', // pass 1: inserted with smId/rsmId/nsmId stripped; pass 2 (after) sets them back
  'user', 'userRole', 'rolePermission',
  'expenseCycle', 'expenseClaim', 'expenseItem',
  'document', 'validationResult', 'exception', 'deduction', 'workflowAction',
  'auditLog', 'distanceCache', 'journeyPlan', 'systemSetting', 'generatedFile', 'notification',
];
// Deleting must happen in exactly the reverse order, or FK RESTRICT constraints block it.
const DELETE_ORDER = [...RESTORE_ORDER].reverse();

async function main() {
  const file = process.argv[2];
  const confirmed = process.argv.includes('--yes');
  if (!file) {
    console.error('Usage: node scripts/restore-data.js <path-to-data.json> --yes');
    process.exit(1);
  }
  if (!confirmed) {
    console.error('Refusing to run without --yes — this WIPES every table below before reinserting:');
    console.error('  ' + RESTORE_ORDER.join(', '));
    console.error('Re-run as: node scripts/restore-data.js ' + file + ' --yes');
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf-8'));

  // Everything below runs inside one transaction: if any row fails to insert (e.g. the
  // backup predates a schema change and a column no longer matches), the whole thing rolls
  // back and the database is left exactly as it was — never half-wiped.
  await prisma.$transaction(async (tx) => {
    console.log('Wiping existing data...');
    for (const model of DELETE_ORDER) {
      if (!tx[model]) continue;
      await tx[model].deleteMany();
    }

    console.log('Restoring...');
    for (const model of RESTORE_ORDER) {
      const rows = data[model] || [];
      if (!rows.length) { console.log(`${model}: 0 rows (skipped)`); continue; }

      if (model === 'employee') {
        // Pass 1: strip self-referential FKs so insertion order never matters.
        const stripped = rows.map((r) => ({ ...r, smId: null, rsmId: null, nsmId: null }));
        await tx.employee.createMany({ data: stripped });
        // Pass 2: put the real reporting-line values back now every employee row exists.
        for (const r of rows) {
          if (r.smId || r.rsmId || r.nsmId) {
            await tx.employee.update({ where: { id: r.id }, data: { smId: r.smId, rsmId: r.rsmId, nsmId: r.nsmId } });
          }
        }
        console.log(`employee: ${rows.length} rows`);
        continue;
      }

      await tx[model].createMany({ data: rows });
      console.log(`${model}: ${rows.length} rows`);
    }
  }, { timeout: 120000 });

  console.log('\nRestore complete (committed).');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('RESTORE FAILED — transaction rolled back, database is unchanged from before this run:', e);
  process.exit(1);
});

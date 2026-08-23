/* eslint-disable no-console */
// Full logical backup of every table to one timestamped JSON file. This exists because the
// embedded-postgres binaries this project runs on (@embedded-postgres/windows-x64) only
// bundle postgres.exe/pg_ctl.exe/initdb.exe — no pg_dump/psql/pg_restore — so a standard
// pg_dump-based backup isn't available. This script uses Prisma itself instead, which works
// regardless of what's bundled.
//
// Usage:  node scripts/backup-data.js [label]
// Output: ../backups/<timestamp>[_label]/data.json  (+ manifest.json with row counts)
//
// This backs up DATA only. The SCHEMA (source of truth: prisma/schema.prisma) and all CODE
// are backed up by git instead — see README.md "Backup & Restore".
const fs = require('fs');
const path = require('path');
const prisma = require('../src/utils/prisma');

// Order matters only for RESTORE (parents before children); backup itself can run in any
// order. Kept in one place (also imported by restore-data.js) so the two scripts can never
// drift apart from each other.
const MODELS_IN_DEPENDENCY_ORDER = [
  'designation', 'city', 'policyVersion', 'policyRate',
  'employee', // self-referential smId/rsmId/nsmId — restored in two passes, see restore-data.js
  'user', 'userRole', 'rolePermission',
  'expenseCycle', 'expenseClaim', 'expenseItem',
  'document', 'validationResult', 'exception', 'deduction', 'workflowAction',
  'auditLog', 'distanceCache', 'journeyPlan', 'systemSetting', 'generatedFile', 'notification',
];

async function main() {
  const label = process.argv[2] ? `_${process.argv[2].replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(__dirname, '..', '..', 'backups', `${timestamp}${label}`);
  fs.mkdirSync(outDir, { recursive: true });

  const data = {};
  const manifest = { createdAt: new Date().toISOString(), rowCounts: {} };

  for (const model of MODELS_IN_DEPENDENCY_ORDER) {
    const rows = await prisma[model].findMany();
    data[model] = rows;
    manifest.rowCounts[model] = rows.length;
    console.log(`${model}: ${rows.length} rows`);
  }

  fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`\nBackup written to: ${outDir}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('BACKUP FAILED:', e);
  process.exit(1);
});

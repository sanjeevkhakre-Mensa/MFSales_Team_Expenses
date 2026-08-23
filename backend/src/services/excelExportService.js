const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');
const prisma = require('../utils/prisma');

const EXPORT_ROOT = path.resolve(process.env.EXPORT_ROOT || './storage/exports');
fs.mkdirSync(EXPORT_ROOT, { recursive: true });

const DISBURSEMENT_COLUMNS = [
  { header: 'Claim ID', key: 'claimNumber', width: 20 },
  { header: 'Employee ID', key: 'employeeCode', width: 14 },
  { header: 'Employee Name', key: 'employeeName', width: 22 },
  { header: 'Designation', key: 'designation', width: 12 },
  { header: 'ASM', key: 'asm', width: 18 },
  { header: 'RSM', key: 'rsm', width: 18 },
  { header: 'Expense Month', key: 'expenseMonth', width: 16 },
  { header: 'Local Days', key: 'localDays', width: 10 },
  { header: 'Outstation Days', key: 'outstationDays', width: 14 },
  { header: 'System KM', key: 'systemKm', width: 12 },
  { header: 'Claimed KM', key: 'claimedKm', width: 12 },
  { header: 'Variance KM', key: 'varianceKm', width: 12 },
  { header: 'Variance %', key: 'variancePct', width: 10 },
  { header: 'TC Total', key: 'tcTotal', width: 10 },
  { header: 'Original Claim', key: 'originalClaimAmount', width: 15 },
  { header: 'System Eligible', key: 'systemEligibleAmount', width: 15 },
  { header: 'SM Deduction', key: 'smDeduction', width: 13 },
  { header: 'RSM Deduction', key: 'rsmDeduction', width: 13 },
  { header: 'Central Deduction', key: 'centralDeduction', width: 15 },
  { header: 'System Deduction', key: 'systemDeduction', width: 15 },
  { header: 'Total Deduction', key: 'totalDeduction', width: 14 },
  { header: 'Final Payable', key: 'finalPayable', width: 14 },
  { header: 'Status', key: 'status', width: 24 },
  { header: 'Remarks', key: 'remarks', width: 30 },
];

// Final disbursement Excel is generated ONLY from finalized database rows (spec 69/85) —
// never re-derived from an originally-uploaded workbook. This is intentionally the ONLY
// place Excel is produced as an output document; everywhere else in the app is DB-backed.
async function generateDisbursementFile(cycleId, generatedByUserId) {
  const cycle = await prisma.expenseCycle.findUnique({ where: { id: cycleId } });
  if (!cycle) throw new Error('Cycle not found');

  const claims = await prisma.expenseClaim.findMany({
    where: { cycleId, status: { in: ['FINALIZED', 'READY_FOR_DISBURSEMENT', 'PAID'] } },
    include: {
      employee: { include: { designation: true, sm: true, rsm: true } },
      items: true,
      deductions: true,
    },
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MYFITNESS - SALES TEAM Expense Management System';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Disbursement');
  sheet.columns = DISBURSEMENT_COLUMNS;
  sheet.getRow(1).font = { bold: true };

  for (const claim of claims) {
    const localDays = claim.items.filter((i) => i.travelType === 'LOCAL').length;
    const outstationDays = claim.items.filter((i) => i.travelType === 'OUTSTATION').length;
    const systemKm = claim.items.reduce((s, i) => s + Number(i.systemKm || 0), 0);
    const claimedKm = claim.items.reduce((s, i) => s + Number(i.claimedKm || 0), 0);
    const tcTotal = claim.items.reduce((s, i) => s + Number(i.tc || 0), 0);

    const byStage = (stage) => claim.deductions.filter((d) => d.stage === stage).reduce((s, d) => s + Number(d.deductionAmount), 0);

    sheet.addRow({
      claimNumber: claim.claimNumber,
      employeeCode: claim.employee.employeeCode,
      employeeName: claim.employee.name,
      designation: claim.employee.designation.code,
      asm: claim.employee.sm?.name || '',
      rsm: claim.employee.rsm?.name || '',
      expenseMonth: cycle.label,
      localDays,
      outstationDays,
      systemKm: systemKm.toFixed(1),
      claimedKm: claimedKm.toFixed(1),
      varianceKm: (claimedKm - systemKm).toFixed(1),
      variancePct: systemKm > 0 ? (((claimedKm - systemKm) / systemKm) * 100).toFixed(1) : '',
      tcTotal,
      originalClaimAmount: Number(claim.originalClaimAmount),
      systemEligibleAmount: Number(claim.systemEligibleAmount),
      smDeduction: byStage('SM'),
      rsmDeduction: byStage('RSM'),
      centralDeduction: byStage('CENTRAL'),
      systemDeduction: byStage('SYSTEM'),
      totalDeduction: Number(claim.totalDeduction),
      finalPayable: Number(claim.finalPayable),
      status: claim.status,
      remarks: '',
    });
  }

  const fileName = `Sales_Expense_Final_${cycle.label.replace(/\s+/g, '_')}.xlsx`;
  const version = (await prisma.generatedFile.count({ where: { cycleId, fileType: 'DISBURSEMENT' } })) + 1;
  const storagePath = path.join(EXPORT_ROOT, `${Date.now()}_${fileName}`);
  await workbook.xlsx.writeFile(storagePath);

  const record = await prisma.generatedFile.create({
    data: { fileName, fileType: 'DISBURSEMENT', generatedBy: generatedByUserId, cycleId, version, storagePath },
  });

  await prisma.expenseClaim.updateMany({
    where: { cycleId, status: 'FINALIZED' },
    data: { status: 'READY_FOR_DISBURSEMENT' },
  });

  return record;
}

module.exports = { generateDisbursementFile, EXPORT_ROOT };

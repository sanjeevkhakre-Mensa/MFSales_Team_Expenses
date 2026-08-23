const ExcelJS = require('exceljs');
const prisma = require('../utils/prisma');

// Admin-only full data export ("local backup") — every claim regardless of status, with
// item/deduction/document/workflow-action detail, unlike every report in reportRoutes.js
// which is deliberately scoped (one cycle, one status, aggregated, etc). Document rows are
// metadata only (filename, category, uploader) — the actual uploaded files themselves live
// on disk under STORAGE_ROOT and aren't embedded here.
async function generateFullBackup() {
  const claims = await prisma.expenseClaim.findMany({
    include: {
      employee: { include: { designation: true, baseCity: true, sm: true, rsm: true, nsm: true } },
      cycle: true,
      items: { include: { fromCity: true, toCity: true } },
      deductions: { include: { user: { select: { email: true } } } },
      documents: { include: { uploadedBy: { select: { email: true } } } },
      workflowActions: { include: { user: { select: { email: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MYFITNESS - SALES TEAM Expense Management System';
  workbook.created = new Date();

  const claimsSheet = workbook.addWorksheet('Claims');
  claimsSheet.columns = [
    { header: 'Claim Number', key: 'claimNumber', width: 20 },
    { header: 'Employee Code', key: 'employeeCode', width: 14 },
    { header: 'Employee Name', key: 'employeeName', width: 24 },
    { header: 'Designation', key: 'designation', width: 12 },
    { header: 'ASM', key: 'asm', width: 20 },
    { header: 'RSM', key: 'rsm', width: 20 },
    { header: 'NSM', key: 'nsm', width: 20 },
    { header: 'Cycle', key: 'cycle', width: 14 },
    { header: 'Status', key: 'status', width: 22 },
    { header: 'Current Stage', key: 'currentStage', width: 14 },
    { header: 'Original Claim', key: 'originalClaimAmount', width: 14 },
    { header: 'System Eligible', key: 'systemEligibleAmount', width: 14 },
    { header: 'Total Deduction', key: 'totalDeduction', width: 14 },
    { header: 'Final Payable', key: 'finalPayable', width: 14 },
    { header: 'Risk Score', key: 'riskScore', width: 10 },
    { header: 'Late Submission', key: 'isLateSubmission', width: 14 },
    { header: 'Days Late', key: 'daysLate', width: 10 },
    { header: 'Submitted At', key: 'submittedAt', width: 18 },
    { header: 'Created At', key: 'createdAt', width: 18 },
  ];
  claimsSheet.getRow(1).font = { bold: true };
  for (const c of claims) {
    claimsSheet.addRow({
      claimNumber: c.claimNumber,
      employeeCode: c.employee.employeeCode,
      employeeName: c.employee.name,
      designation: c.employee.designation.code,
      asm: c.employee.sm ? c.employee.sm.name : '',
      rsm: c.employee.rsm ? c.employee.rsm.name : '',
      nsm: c.employee.nsm ? c.employee.nsm.name : '',
      cycle: c.cycle.label,
      status: c.status,
      currentStage: c.currentStage,
      originalClaimAmount: Number(c.originalClaimAmount),
      systemEligibleAmount: Number(c.systemEligibleAmount),
      totalDeduction: Number(c.totalDeduction),
      finalPayable: c.finalPayable !== null ? Number(c.finalPayable) : null,
      riskScore: c.riskScore,
      isLateSubmission: c.isLateSubmission,
      daysLate: c.daysLate,
      submittedAt: c.submittedAt,
      createdAt: c.createdAt,
    });
  }

  const itemsSheet = workbook.addWorksheet('Items');
  itemsSheet.columns = [
    { header: 'Claim Number', key: 'claimNumber', width: 20 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Day Type', key: 'dayType', width: 12 },
    { header: 'Travel Type', key: 'travelType', width: 12 },
    { header: 'From City', key: 'fromCity', width: 16 },
    { header: 'To City', key: 'toCity', width: 16 },
    { header: 'Mode', key: 'modeOfTransport', width: 12 },
    { header: 'TC', key: 'tc', width: 8 },
    { header: 'Claimed KM', key: 'claimedKm', width: 12 },
    { header: 'System KM', key: 'systemKm', width: 12 },
    { header: 'Distance Status', key: 'distanceStatus', width: 14 },
    { header: 'Claimed Allowance', key: 'claimedAllowance', width: 14 },
    { header: 'System Allowance', key: 'systemAllowance', width: 14 },
    { header: 'Actuals', key: 'actualsAmount', width: 12 },
    { header: 'Total Daily Claim', key: 'totalDailyClaim', width: 14 },
    { header: 'Business Purpose', key: 'businessPurpose', width: 20 },
  ];
  itemsSheet.getRow(1).font = { bold: true };
  for (const c of claims) {
    for (const i of c.items) {
      itemsSheet.addRow({
        claimNumber: c.claimNumber,
        date: i.date,
        dayType: i.dayType,
        travelType: i.travelType,
        fromCity: i.fromCity ? i.fromCity.name : '',
        toCity: i.toCity ? i.toCity.name : '',
        modeOfTransport: i.modeOfTransport || '',
        tc: i.tc,
        claimedKm: i.claimedKm !== null ? Number(i.claimedKm) : null,
        systemKm: i.systemKm !== null ? Number(i.systemKm) : null,
        distanceStatus: i.distanceStatus || '',
        claimedAllowance: Number(i.claimedAllowance),
        systemAllowance: i.systemAllowance !== null ? Number(i.systemAllowance) : null,
        actualsAmount: Number(i.actualsAmount),
        totalDailyClaim: Number(i.totalDailyClaim),
        businessPurpose: i.businessPurpose || '',
      });
    }
  }

  const deductionsSheet = workbook.addWorksheet('Deductions');
  deductionsSheet.columns = [
    { header: 'Claim Number', key: 'claimNumber', width: 20 },
    { header: 'Stage', key: 'stage', width: 12 },
    { header: 'Category', key: 'category', width: 16 },
    { header: 'By', key: 'user', width: 24 },
    { header: 'Original Amount', key: 'originalAmount', width: 14 },
    { header: 'Deduction Amount', key: 'deductionAmount', width: 14 },
    { header: 'Balance After', key: 'balanceAfter', width: 14 },
    { header: 'Reason', key: 'reason', width: 30 },
    { header: 'When', key: 'createdAt', width: 18 },
  ];
  deductionsSheet.getRow(1).font = { bold: true };
  for (const c of claims) {
    for (const d of c.deductions) {
      deductionsSheet.addRow({
        claimNumber: c.claimNumber,
        stage: d.stage,
        category: d.category,
        user: d.user ? d.user.email : 'SYSTEM',
        originalAmount: Number(d.originalAmount),
        deductionAmount: Number(d.deductionAmount),
        balanceAfter: Number(d.balanceAfter),
        reason: d.reason,
        createdAt: d.createdAt,
      });
    }
  }

  const documentsSheet = workbook.addWorksheet('Documents');
  documentsSheet.columns = [
    { header: 'Claim Number', key: 'claimNumber', width: 20 },
    { header: 'File Name', key: 'fileName', width: 30 },
    { header: 'Category', key: 'category', width: 16 },
    { header: 'Size (KB)', key: 'sizeKb', width: 12 },
    { header: 'Uploaded By', key: 'uploadedBy', width: 24 },
    { header: 'Uploaded At', key: 'uploadedAt', width: 18 },
  ];
  documentsSheet.getRow(1).font = { bold: true };
  for (const c of claims) {
    for (const d of c.documents) {
      documentsSheet.addRow({
        claimNumber: c.claimNumber,
        fileName: d.fileName,
        category: d.category,
        sizeKb: Math.round(d.sizeBytes / 1024),
        uploadedBy: d.uploadedBy ? d.uploadedBy.email : '',
        uploadedAt: d.uploadedAt,
      });
    }
  }

  const workflowSheet = workbook.addWorksheet('Workflow Actions');
  workflowSheet.columns = [
    { header: 'Claim Number', key: 'claimNumber', width: 20 },
    { header: 'Stage', key: 'stage', width: 12 },
    { header: 'Action', key: 'action', width: 12 },
    { header: 'By', key: 'user', width: 24 },
    { header: 'Role', key: 'role', width: 16 },
    { header: 'From Status', key: 'fromStatus', width: 20 },
    { header: 'To Status', key: 'toStatus', width: 20 },
    { header: 'Reason/Remarks', key: 'reason', width: 30 },
    { header: 'When', key: 'createdAt', width: 18 },
  ];
  workflowSheet.getRow(1).font = { bold: true };
  for (const c of claims) {
    for (const w of c.workflowActions) {
      workflowSheet.addRow({
        claimNumber: c.claimNumber,
        stage: w.stage,
        action: w.action,
        user: w.user ? w.user.email : '',
        role: w.role,
        fromStatus: w.fromStatus,
        toStatus: w.toStatus,
        reason: w.reason || w.remarks || '',
        createdAt: w.createdAt,
      });
    }
  }

  return workbook;
}

module.exports = { generateFullBackup };

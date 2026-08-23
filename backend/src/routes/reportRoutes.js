const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendAsExcel } = require('../utils/xlsxResponse');
const backupExportService = require('../services/backupExportService');

const router = express.Router();
router.use(authenticate);
router.use(requireRole('MANAGEMENT', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'ADMIN', 'RSM', 'SM', 'NSM', 'FINAL_APPROVER'));

const GROUP_KEY = {
  employee: (c) => `${c.employee.employeeCode} — ${c.employee.name}`,
  asm: (c) => c.employee.sm?.name || 'Unassigned',
  rsm: (c) => c.employee.rsm?.name || 'Unassigned',
  nsm: (c) => c.employee.nsm?.name || 'Unassigned',
  designation: (c) => c.employee.designation.label,
  city: (c) => c.employee.baseCity.name,
  tier: (c) => c.employee.baseCity.tier,
  cycle: (c) => c.cycle.label,
};

// Generic claims report: Monthly / Employee / ASM / RSM / Designation / City / Tier /
// Local vs Outstation / TADA — every one of these named reports (spec §67) is really the
// same claim+employee+item join sliced a different way, so one parameterized query with
// an optional `groupBy` backs all of them rather than duplicating near-identical routes.
router.get(
  '/claims',
  asyncHandler(async (req, res) => {
    const { cycleId, status, designationId, tier, groupBy, format } = req.query;
    const claims = await prisma.expenseClaim.findMany({
      where: {
        cycleId: cycleId || undefined,
        status: status || undefined,
        employee: { designationId: designationId || undefined, baseCity: tier ? { tier } : undefined },
      },
      include: { employee: { include: { designation: true, baseCity: true, sm: true, rsm: true, nsm: true } }, cycle: true, deductions: true, items: true },
      orderBy: { createdAt: 'desc' },
    });

    const rows = claims.map((c) => ({
      claimNumber: c.claimNumber,
      employeeCode: c.employee.employeeCode,
      employeeName: c.employee.name,
      designation: c.employee.designation.code,
      asm: c.employee.sm?.name || '',
      rsm: c.employee.rsm?.name || '',
      nsm: c.employee.nsm?.name || '',
      baseCity: c.employee.baseCity.name,
      tier: c.employee.baseCity.tier,
      cycle: c.cycle.label,
      status: c.status,
      originalClaimAmount: Number(c.originalClaimAmount),
      systemEligibleAmount: Number(c.systemEligibleAmount),
      totalDeduction: Number(c.totalDeduction),
      finalPayable: c.finalPayable !== null ? Number(c.finalPayable) : null,
      localDays: c.items.filter((i) => i.travelType === 'LOCAL').length,
      outstationDays: c.items.filter((i) => i.travelType === 'OUTSTATION').length,
      localClaimAmount: c.items.filter((i) => i.travelType === 'LOCAL').reduce((s, i) => s + Number(i.totalDailyClaim), 0),
      outstationClaimAmount: c.items.filter((i) => i.travelType === 'OUTSTATION').reduce((s, i) => s + Number(i.totalDailyClaim), 0),
      tadaClaimed: c.items.reduce((s, i) => s + Number(i.claimedAllowance), 0),
      tadaEligible: c.items.reduce((s, i) => s + Number(i.systemAllowance || 0), 0),
      isLateSubmission: c.isLateSubmission,
      daysLate: c.daysLate,
      riskScore: c.riskScore,
    }));

    if (groupBy && GROUP_KEY[groupBy]) {
      const keyFn = (c) => GROUP_KEY[groupBy](c);
      const grouped = new Map();
      claims.forEach((c, idx) => {
        const key = keyFn(c);
        const row = rows[idx];
        if (!grouped.has(key)) {
          grouped.set(key, {
            group: key, claimCount: 0, originalClaimAmount: 0, systemEligibleAmount: 0,
            totalDeduction: 0, finalPayable: 0, localClaimAmount: 0, outstationClaimAmount: 0, tadaClaimed: 0, tadaEligible: 0,
          });
        }
        const g = grouped.get(key);
        g.claimCount += 1;
        g.originalClaimAmount += row.originalClaimAmount;
        g.systemEligibleAmount += row.systemEligibleAmount;
        g.totalDeduction += row.totalDeduction;
        g.finalPayable += row.finalPayable || 0;
        g.localClaimAmount += row.localClaimAmount;
        g.outstationClaimAmount += row.outstationClaimAmount;
        g.tadaClaimed += row.tadaClaimed;
        g.tadaEligible += row.tadaEligible;
      });
      const groupedRows = Array.from(grouped.values());
      if (format === 'xlsx') return sendAsExcel(res, `Claims_By_${groupBy}`, groupedRows);
      return res.json(groupedRows);
    }

    if (format === 'xlsx') return sendAsExcel(res, 'Claims_Report', rows);
    res.json(rows);
  })
);

router.get(
  '/deductions',
  asyncHandler(async (req, res) => {
    const { cycleId, stage, format } = req.query;
    const deductions = await prisma.deduction.findMany({
      where: { stage: stage || undefined, claim: { cycleId: cycleId || undefined } },
      include: { claim: { include: { employee: true } }, user: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const rows = deductions.map((d) => ({
      claimNumber: d.claim.claimNumber,
      employee: d.claim.employee.name,
      stage: d.stage,
      category: d.category,
      user: d.user?.email || 'SYSTEM',
      originalAmount: Number(d.originalAmount),
      deductionAmount: Number(d.deductionAmount),
      balanceAfter: Number(d.balanceAfter),
      reason: d.reason,
      createdAt: d.createdAt,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Deduction_Ledger', rows);
    res.json(rows);
  })
);

router.get(
  '/exceptions',
  asyncHandler(async (req, res) => {
    const { category, severity, format } = req.query;
    const exceptions = await prisma.exception.findMany({
      where: { category: category || undefined, severity: severity || undefined },
      include: { claim: { include: { employee: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const rows = exceptions.map((e) => ({
      claimNumber: e.claim.claimNumber,
      employee: e.claim.employee.name,
      category: e.category,
      severity: e.severity,
      status: e.status,
      description: e.description,
      createdAt: e.createdAt,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Exception_Report', rows);
    res.json(rows);
  })
);

router.get(
  '/late-submissions',
  asyncHandler(async (req, res) => {
    const { cycleId, format } = req.query;
    const claims = await prisma.expenseClaim.findMany({
      where: { isLateSubmission: true, cycleId: cycleId || undefined },
      include: { employee: true, cycle: true },
      orderBy: { daysLate: 'desc' },
    });
    const rows = claims.map((c) => ({
      claimNumber: c.claimNumber,
      employee: c.employee.name,
      cycle: c.cycle.label,
      dueDate: c.submissionDueDate,
      submittedAt: c.submittedAt,
      daysLate: c.daysLate,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Late_Submission_Report', rows);
    res.json(rows);
  })
);

// Pending Report: everything still in flight, grouped implicitly by current stage/status.
router.get(
  '/pending',
  asyncHandler(async (req, res) => {
    const { cycleId, format } = req.query;
    const claims = await prisma.expenseClaim.findMany({
      where: {
        cycleId: cycleId || undefined,
        status: { in: ['SUBMITTED', 'SYSTEM_VALIDATION', 'SM_REVIEW', 'RSM_REVIEW', 'NSM_REVIEW', 'CENTRAL_VALIDATION', 'CORRECTION_REQUIRED'] },
      },
      include: { employee: true, cycle: true },
      orderBy: { submittedAt: 'asc' },
    });
    const rows = claims.map((c) => ({
      claimNumber: c.claimNumber,
      employee: c.employee.name,
      cycle: c.cycle.label,
      status: c.status,
      currentStage: c.currentStage,
      submittedAt: c.submittedAt,
      daysPending: c.submittedAt ? Math.ceil((Date.now() - new Date(c.submittedAt).getTime()) / 86400000) : null,
      originalClaimAmount: Number(c.originalClaimAmount),
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Pending_Report', rows);
    res.json(rows);
  })
);

// Distance Exception Report: every line item whose system-verified KM didn't simply PASS.
router.get(
  '/distance-exceptions',
  asyncHandler(async (req, res) => {
    const { cycleId, format } = req.query;
    const items = await prisma.expenseItem.findMany({
      where: {
        distanceStatus: { in: ['WARNING', 'DEDUCTION_REVIEW', 'CRITICAL', 'NOT_VERIFIED'] },
        claim: { cycleId: cycleId || undefined },
      },
      include: { claim: { include: { employee: true, cycle: true } }, fromCity: true, toCity: true },
      orderBy: { date: 'desc' },
    });
    const rows = items.map((i) => ({
      claimNumber: i.claim.claimNumber,
      employee: i.claim.employee.name,
      cycle: i.claim.cycle.label,
      date: i.date,
      fromCity: i.fromCity?.name || '',
      toCity: i.toCity?.name || '',
      claimedKm: i.claimedKm !== null ? Number(i.claimedKm) : null,
      systemKm: i.systemKm !== null ? Number(i.systemKm) : null,
      variancePct: i.variancePct !== null ? Number(i.variancePct) : null,
      distanceStatus: i.distanceStatus,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Distance_Exception_Report', rows);
    res.json(rows);
  })
);

// Duplicate Claim Report: the subset of exceptions specifically raised by the duplicate
// detector (route/date, document hash) — a focused view over the same Exception table
// the general Exception Report already covers.
router.get(
  '/duplicates',
  asyncHandler(async (req, res) => {
    const { format } = req.query;
    const exceptions = await prisma.exception.findMany({
      where: { category: 'DUPLICATE' },
      include: { claim: { include: { employee: true, cycle: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const rows = exceptions.map((e) => ({
      claimNumber: e.claim.claimNumber,
      employee: e.claim.employee.name,
      cycle: e.claim.cycle.label,
      severity: e.severity,
      status: e.status,
      description: e.description,
      createdAt: e.createdAt,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Duplicate_Claim_Report', rows);
    res.json(rows);
  })
);

// Audit Report: system-wide immutable audit log (not scoped to one claim, unlike the
// per-claim timeline on the claim detail page) with basic filters.
router.get(
  '/audit-log',
  requireRole('CENTRAL_TEAM', 'ADMIN', 'MANAGEMENT'),
  asyncHandler(async (req, res) => {
    const { entityType, action, from, to, format } = req.query;
    const logs = await prisma.auditLog.findMany({
      where: {
        entityType: entityType || undefined,
        action: action ? { contains: action, mode: 'insensitive' } : undefined,
        createdAt: from || to ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined } : undefined,
      },
      include: { user: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const rows = logs.map((l) => ({
      entityType: l.entityType,
      entityId: l.entityId,
      action: l.action,
      user: l.user?.email || 'SYSTEM',
      role: l.role || '',
      reason: l.reason || '',
      createdAt: l.createdAt,
    }));
    if (format === 'xlsx') return sendAsExcel(res, 'Audit_Report', rows);
    res.json(rows);
  })
);

// Full data backup — every claim regardless of status, with item/deduction/document/
// workflow-action detail, for an Admin to keep a local copy outside the system. Unlike
// every report above, this one is intentionally Admin-only: it's a full dump, not a scoped
// business report.
router.get(
  '/backup',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const workbook = await backupExportService.generateFullBackup();
    const fileName = `Expense_Data_Backup_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    await workbook.xlsx.write(res);
    res.end();
  })
);

module.exports = router;

const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const STAFF_ROLES = ['SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN'];

// Builds a Prisma `where` scoped to what the caller's role is allowed to see.
// A Sales User with no staff role is scoped to only their own claims — this endpoint has
// no requireRole gate (every role needs a dashboard), so without this branch a field rep
// could see company-wide totals. SM/RSM/NSM are scoped to their own reporting line; broader
// staff roles (Final Approver/Central/HRBP/Management/Admin) see everything by design.
function scopeFor(user, cycleId) {
  const where = { AND: [] };
  if (cycleId) where.AND.push({ cycleId });

  const isOnlySm = user.roles.includes('SM') && !user.roles.some((r) => ['RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN'].includes(r));
  const isOnlyRsm = user.roles.includes('RSM') && !user.roles.some((r) => ['NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN'].includes(r));
  const isOnlyNsm = user.roles.includes('NSM') && !user.roles.some((r) => ['FINAL_APPROVER', 'CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN'].includes(r));

  if (!user.roles.some((r) => STAFF_ROLES.includes(r))) {
    where.AND.push({ employeeId: user.employeeId });
  } else if (isOnlySm) {
    where.AND.push({ employee: { smId: user.employeeId } });
  } else if (isOnlyRsm) {
    where.AND.push({ employee: { rsmId: user.employeeId } });
  } else if (isOnlyNsm) {
    where.AND.push({ employee: { nsmId: user.employeeId } });
  }
  return where;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { cycleId } = req.query;
    const where = scopeFor(req.user, cycleId);

    const [claims, deductionAgg, statusGroups, exceptionCount, highRiskCount] = await Promise.all([
      prisma.expenseClaim.findMany({ where, select: { originalClaimAmount: true, systemEligibleAmount: true, totalDeduction: true, finalPayable: true, status: true, riskScore: true } }),
      prisma.deduction.aggregate({ where: { claim: where }, _sum: { deductionAmount: true } }),
      prisma.expenseClaim.groupBy({ by: ['status'], where, _count: { _all: true } }),
      prisma.exception.count({ where: { status: { in: ['OPEN', 'REVIEWED'] }, claim: where } }),
      prisma.expenseClaim.count({ where: { ...where, riskScore: { gte: 51 } } }),
    ]);

    const totalClaimed = claims.reduce((s, c) => s + Number(c.originalClaimAmount), 0);
    const totalEligible = claims.reduce((s, c) => s + Number(c.systemEligibleAmount), 0);
    const totalDeduction = Number(deductionAgg._sum.deductionAmount || 0);
    const totalPayable = claims.reduce((s, c) => s + Number(c.finalPayable || 0), 0);

    const statusCounts = Object.fromEntries(statusGroups.map((g) => [g.status, g._count._all]));

    res.json({
      totalClaims: claims.length,
      totalClaimed,
      totalEligible,
      totalDeduction,
      totalPayable,
      pendingSm: statusCounts.SM_REVIEW || 0,
      pendingRsm: statusCounts.RSM_REVIEW || 0,
      pendingNsm: statusCounts.NSM_REVIEW || 0,
      pendingCentral: statusCounts.CENTRAL_VALIDATION || 0,
      approved: (statusCounts.FINALIZED || 0) + (statusCounts.READY_FOR_DISBURSEMENT || 0) + (statusCounts.PAID || 0),
      rejected: statusCounts.REJECTED || 0,
      exceptions: exceptionCount,
      highRisk: highRiskCount,
      statusBreakdown: statusCounts,
    });
  })
);

router.get(
  '/trends',
  asyncHandler(async (req, res) => {
    const claims = await prisma.expenseClaim.findMany({
      where: scopeFor(req.user, null),
      include: { cycle: true, employee: { include: { designation: true } } },
    });

    // Object key order follows first-encounter order in `claims`, which is not chronological
    // (it's whatever order Prisma happened to return rows in) — keep the cycle's year/month
    // alongside each amount so the chart can be sorted by calendar order, not claim order.
    const byMonthEntries = new Map();
    const byDesignation = {};
    const localVsOutstation = { LOCAL: 0, OUTSTATION: 0 };

    for (const c of claims) {
      const key = c.cycle.label;
      const entry = byMonthEntries.get(key) || { amount: 0, year: c.cycle.year, month: c.cycle.month };
      entry.amount += Number(c.originalClaimAmount);
      byMonthEntries.set(key, entry);
      const desig = c.employee.designation?.code || 'UNKNOWN';
      byDesignation[desig] = (byDesignation[desig] || 0) + Number(c.originalClaimAmount);
    }

    const byMonth = {};
    [...byMonthEntries.entries()]
      .sort((a, b) => a[1].year - b[1].year || a[1].month - b[1].month)
      .forEach(([label, entry]) => { byMonth[label] = entry.amount; });

    const items = await prisma.expenseItem.groupBy({
      by: ['travelType'],
      _sum: { totalDailyClaim: true },
      where: { claim: scopeFor(req.user, null) },
    });
    for (const row of items) {
      if (row.travelType === 'LOCAL') localVsOutstation.LOCAL = Number(row._sum.totalDailyClaim || 0);
      if (row.travelType === 'OUTSTATION') localVsOutstation.OUTSTATION = Number(row._sum.totalDailyClaim || 0);
    }

    res.json({ byMonth, byDesignation, localVsOutstation });
  })
);

module.exports = router;

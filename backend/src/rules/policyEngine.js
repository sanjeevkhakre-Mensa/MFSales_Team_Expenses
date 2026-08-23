const prisma = require('../utils/prisma');

const CONFIG_REQUIRED = 'POLICY_CONFIGURATION_REQUIRED';

// Returns the PolicyVersion whose effective window covers `onDate`.
// Historical claims must keep referencing the version active on their travel date even
// after newer policy versions are created (spec section 30) — callers store the returned
// id on the claim at submission time and never re-resolve it later.
async function resolvePolicyVersion(onDate) {
  const version = await prisma.policyVersion.findFirst({
    where: {
      status: 'ACTIVE',
      effectiveFrom: { lte: onDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: onDate } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  return version; // null => no active policy for that date, caller must raise a RED validation
}

// Looks up a single rate. Returns { rate: number|null, configured: boolean, ruleId }.
// A missing row or a null/unconfigured rate is NEVER assumed to be zero — callers must
// surface CONFIG_REQUIRED and block finalization (spec section 22).
async function getRate(policyVersionId, designationId, tier, travelType, visitType) {
  const row = await prisma.policyRate.findUnique({
    where: {
      policyVersionId_designationId_tier_travelType_visitType: {
        policyVersionId,
        designationId,
        tier,
        travelType,
        visitType,
      },
    },
  });

  if (!row || !row.configured || row.rate === null) {
    return { rate: null, configured: false, status: CONFIG_REQUIRED };
  }
  return { rate: Number(row.rate), configured: true, status: 'OK' };
}

// Per-day eligible allowance for one ExpenseItem, given its already-resolved travel type,
// tier snapshot, and the employee's designation. Does not decide TC/documents eligibility —
// that is the validation engine's job. Admin/weekly-off/leave/holiday days are always 0.
async function computeDailyAllowance({ policyVersionId, designationId, dayType, travelType, tier, visitType }) {
  if (dayType !== 'WORK_DAY') {
    return { amount: 0, status: 'OK', rate: 0 };
  }
  if (travelType === 'NONE') {
    return { amount: 0, status: 'OK', rate: 0 };
  }

  const effectiveVisitType = travelType === 'OUTSTATION' ? (visitType === 'OVERNIGHT' ? 'OVERNIGHT' : 'DAY_VISIT') : 'NA';
  const { rate, status } = await getRate(policyVersionId, designationId, tier, travelType, effectiveVisitType);

  if (status !== 'OK') {
    return { amount: null, status: CONFIG_REQUIRED, rate: null };
  }
  return { amount: rate, status: 'OK', rate };
}

// Total calendar/work days in a given year+month.
function totalDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

module.exports = {
  CONFIG_REQUIRED,
  resolvePolicyVersion,
  getRate,
  computeDailyAllowance,
  totalDaysInMonth,
};

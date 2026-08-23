const prisma = require('../utils/prisma');
const policyEngine = require('./policyEngine');
const distanceEngine = require('./distanceEngine');
const { KEYS, getNumberSetting } = require('../services/settingsService');

// Central rule engine. Runs automatically after submission (spec section 18) and is
// re-runnable on demand by the Central Team (section 51) — it never trusts any earlier
// stage's sign-off and always recomputes from the raw claim + item data.
//
// Every check below returns one or more { ruleId, category, severity, message, itemId, passed }
// rows. Nothing here mutates the claim's *claimed* amounts — only systemEligibleAmount,
// item.systemKm/variance/distanceStatus and item.systemAllowance (system eligible) are written.

const SEVERITY_RANK = { GREEN: 0, YELLOW: 1, ORANGE: 2, RED: 3 };

async function runValidation(claimId) {
  const claim = await prisma.expenseClaim.findUnique({
    where: { id: claimId },
    include: {
      employee: { include: { designation: true, baseCity: true, sm: true, rsm: true } },
      cycle: true,
      items: { include: { fromCity: true, toCity: true, documents: true } },
      documents: true,
    },
  });
  if (!claim) throw new Error('Claim not found');

  const results = [];
  const minTC = await getNumberSetting(KEYS.MIN_TC_PER_DAY, 30);
  const tolerance = await getNumberSetting(KEYS.DISTANCE_TOLERANCE_PERCENT, 10);
  const adminPlanningDays = await getNumberSetting(KEYS.ADMIN_PLANNING_DAYS, 2);

  push(results, validateEmployee(claim.employee));

  const policyVersion = claim.policyVersionId
    ? await prisma.policyVersion.findUnique({ where: { id: claim.policyVersionId } })
    : await policyEngine.resolvePolicyVersion(claim.items[0]?.date || claim.createdAt);

  if (!policyVersion) {
    results.push(rule('POLICY-000', 'Policy', 'RED', 'No active policy version found for this claim period.', null));
  }

  let systemEligibleTotal = 0;
  const itemUpdates = [];

  for (const item of claim.items) {
    const itemResults = [];

    // City tier mapping
    const tierIssue = validateCityMapping(item);
    itemResults.push(...tierIssue);

    // Local vs Outstation correctness
    itemResults.push(...validateTravelTypeDeclaration(item, claim.employee));

    // Distance
    let distanceUpdate = {};
    if (item.travelType === 'OUTSTATION' && item.fromCityId && item.toCityId) {
      const dist = await distanceEngine.getDistance(item.fromCityId, item.toCityId);
      if (dist.status === 'NOT_VERIFIED') {
        itemResults.push(rule('DIST-000', 'Distance', 'YELLOW', 'Distance could not be verified against a routing provider.', item.id));
        distanceUpdate = { systemKm: null, varianceKm: null, variancePct: null, distanceStatus: 'NOT_VERIFIED' };
      } else {
        const claimedKm = Number(item.claimedKm || 0);
        const v = distanceEngine.evaluateVariance(claimedKm, dist.distanceKm, tolerance);
        const severityMap = { PASS: 'GREEN', WARNING: 'YELLOW', DEDUCTION_REVIEW: 'ORANGE', CRITICAL: 'RED' };
        itemResults.push(
          rule(
            'DIST-001',
            'Distance',
            severityMap[v.status] || 'YELLOW',
            `Claimed ${claimedKm} km vs system ${dist.distanceKm.toFixed(1)} km (variance ${v.variancePct?.toFixed(1)}%).`,
            item.id
          )
        );
        distanceUpdate = {
          systemKm: dist.distanceKm,
          varianceKm: v.varianceKm,
          variancePct: v.variancePct,
          distanceStatus: v.status,
        };
      }
    }

    // TC minimum
    if (item.dayType === 'WORK_DAY' && item.travelType !== 'NONE') {
      if (item.tc === null || item.tc === undefined) {
        itemResults.push(rule('TC-000', 'TC', 'YELLOW', 'TC (call count) not recorded for this day.', item.id));
      } else if (item.tc < minTC) {
        itemResults.push(rule('TC-001', 'TC', 'ORANGE', `Minimum TC criteria not met (${item.tc} < ${minTC}).`, item.id));
      } else {
        itemResults.push(rule('TC-001', 'TC', 'GREEN', 'Minimum TC criteria met.', item.id));
      }
    }

    // Business purpose required for outstation
    if (item.travelType === 'OUTSTATION' && !item.businessPurpose) {
      itemResults.push(rule('BP-001', 'Financial', 'YELLOW', 'Business purpose missing for outstation travel.', item.id));
    }

    // Self-booked travel requires NSM approval — either a reference number or the actual
    // approval email/document attached (category NSM_APPROVAL, scoped to this day or the
    // claim generally) counts as evidence. Neither present is the ORANGE case.
    if (item.bookingSource === 'SELF_BOOKED') {
      const hasNsmDoc = claim.documents.some((d) => d.category === 'NSM_APPROVAL' && (d.itemId === item.id || d.itemId === null));
      if (!item.nsmApprovalRef && !hasNsmDoc) {
        itemResults.push(rule('TRAVELDESK-001', 'Travel Desk', 'ORANGE', 'Self-booked outstation travel is missing NSM prior approval (no reference number or approval document attached).', item.id));
      }
    }

    // Home-to-office commute is not eligible
    if (item.businessPurpose === 'Home to Office Commute') {
      itemResults.push(rule('COMMUTE-001', 'Financial', 'ORANGE', 'Home-to-office commute is not an eligible expense.', item.id));
    }

    // Admin/leave/holiday/weekly-off days should not carry a claim
    if (item.dayType !== 'WORK_DAY' && Number(item.totalDailyClaim) > 0) {
      itemResults.push(rule('ADMIN-002', 'Financial', 'ORANGE', `${item.dayType} is not eligible for TA/DA but an amount was claimed.`, item.id));
    }

    // Policy calculation (system eligible amount for this day)
    if (policyVersion && item.dayType === 'WORK_DAY' && item.travelType !== 'NONE') {
      const allowance = await policyEngine.computeDailyAllowance({
        policyVersionId: policyVersion.id,
        designationId: claim.employee.designationId,
        dayType: item.dayType,
        travelType: item.travelType,
        tier: item.cityTierSnapshot || claim.employee.baseCity.tier,
        visitType: item.visitType,
      });

      if (allowance.status === policyEngine.CONFIG_REQUIRED) {
        itemResults.push(rule('POLICY-CONFIG-001', 'Policy', 'RED', 'POLICY CONFIGURATION REQUIRED: no rate configured for this designation/tier/travel type combination.', item.id));
      } else {
        const eligibleDaily = allowance.amount + Number(item.actualsAmount || 0);
        systemEligibleTotal += eligibleDaily;
        itemUpdates.push({ id: item.id, systemAllowance: allowance.amount, ...distanceUpdate });

        if (Number(item.totalDailyClaim) > eligibleDaily) {
          itemResults.push(rule('POLICY-002', 'Policy', 'ORANGE', `Claimed amount (${item.totalDailyClaim}) exceeds policy-eligible amount (${eligibleDaily}).`, item.id));
        } else {
          itemResults.push(rule('POLICY-001', 'Policy', 'GREEN', 'Policy rate applied correctly.', item.id));
        }
      }
    } else if (Object.keys(distanceUpdate).length) {
      itemUpdates.push({ id: item.id, ...distanceUpdate });
    }

    results.push(...itemResults);
  }

  // Duplicate detection across the whole claim set (not just this claim)
  const dup = await checkDuplicates(claim);
  results.push(...dup);

  // Documents
  results.push(...checkDocuments(claim));

  // Journey plan deviation (section 42) — informational only, never auto-rejects
  results.push(...(await checkJourneyPlanDeviation(claim)));

  // Admin/Planning day local-claim cap (section 24-26)
  const capResult = await evaluateLocalDaysCap(claim, adminPlanningDays);
  if (capResult) results.push(capResult.validation);

  // Persist item-level system fields
  await Promise.all(
    itemUpdates.map((u) =>
      prisma.expenseItem.update({
        where: { id: u.id },
        data: {
          ...(u.systemAllowance !== undefined ? { systemAllowance: u.systemAllowance } : {}),
          ...(u.systemKm !== undefined ? { systemKm: u.systemKm } : {}),
          ...(u.varianceKm !== undefined ? { varianceKm: u.varianceKm } : {}),
          ...(u.variancePct !== undefined ? { variancePct: u.variancePct } : {}),
          ...(u.distanceStatus !== undefined ? { distanceStatus: u.distanceStatus } : {}),
        },
      })
    )
  );

  // Persist validation results (append-only per run; old ones from a re-run are kept for audit)
  await prisma.validationResult.createMany({
    data: results.map((r) => ({
      claimId: claim.id,
      itemId: r.itemId,
      ruleId: r.ruleId,
      category: r.category,
      severity: r.severity,
      message: r.message,
      passed: r.severity === 'GREEN',
    })),
  });

  // Exceptions: anything ORANGE/RED becomes a tracked exception for the Exception Center
  const exceptionRows = results
    .filter((r) => r.severity === 'ORANGE' || r.severity === 'RED')
    .map((r) => ({
      claimId: claim.id,
      itemId: r.itemId,
      category: mapCategory(r.category),
      severity: r.severity === 'RED' ? 'CRITICAL' : 'HIGH',
      description: r.message,
    }));
  if (exceptionRows.length) {
    await prisma.exception.createMany({ data: exceptionRows });
  }

  const overallSeverity = results.reduce((max, r) => (SEVERITY_RANK[r.severity] > SEVERITY_RANK[max] ? r.severity : max), 'GREEN');

  await prisma.expenseClaim.update({
    where: { id: claim.id },
    data: {
      systemEligibleAmount: systemEligibleTotal,
      policyVersionId: policyVersion ? policyVersion.id : claim.policyVersionId,
    },
  });

  if (capResult?.deduction) {
    await applySystemDeduction(claim.id, capResult.deduction);
  }

  return { results, overallSeverity, systemEligibleAmount: systemEligibleTotal };
}

function validateEmployee(employee) {
  const out = [];
  if (!employee) {
    out.push(rule('EMP-000', 'Employee', 'RED', 'Employee does not exist.', null));
    return out;
  }
  if (employee.status !== 'ACTIVE') {
    out.push(rule('EMP-001', 'Employee', 'RED', `Employee status is ${employee.status}, not ACTIVE.`, null));
  }
  if (!employee.smId) {
    out.push(rule('EMP-002', 'Employee', 'ORANGE', 'No SM assigned in reporting hierarchy.', null));
  }
  if (!employee.rsmId) {
    out.push(rule('EMP-003', 'Employee', 'ORANGE', 'No RSM assigned in reporting hierarchy.', null));
  }
  if (!out.length) out.push(rule('EMP-001', 'Employee', 'GREEN', 'Employee verified against Employee Master.', null));
  return out;
}

function validateCityMapping(item) {
  const out = [];
  if (item.fromCityId && (!item.fromCity || item.fromCity.tier === 'UNMAPPED')) {
    out.push(rule('CITY-001', 'Policy', 'RED', `From-city "${item.fromCity?.name || ''}" is not mapped in City Master.`, item.id));
  }
  if (item.toCityId && (!item.toCity || item.toCity.tier === 'UNMAPPED')) {
    out.push(rule('CITY-001', 'Policy', 'RED', `To-city "${item.toCity?.name || ''}" is not mapped in City Master.`, item.id));
  }
  return out;
}

function validateTravelTypeDeclaration(item, employee) {
  const out = [];
  if (item.dayType !== 'WORK_DAY') return out;
  const declaredLocal = item.travelType === 'LOCAL';
  const isBaseCityTrip = item.toCityId === employee.baseCityId && item.fromCityId === employee.baseCityId;
  if (declaredLocal && !isBaseCityTrip) {
    out.push(rule('TRAVEL-001', 'Policy', 'YELLOW', 'Declared Local but destination city differs from employee base city — please verify travel type.', item.id));
  }
  if (item.travelType === 'OUTSTATION' && isBaseCityTrip) {
    out.push(rule('TRAVEL-002', 'Policy', 'YELLOW', 'Declared Outstation but travel is within base city — please verify travel type.', item.id));
  }
  return out;
}

async function checkDuplicates(claim) {
  const out = [];
  for (const item of claim.items) {
    if (!item.fromCityId || !item.toCityId) continue;
    const dup = await prisma.expenseItem.findFirst({
      where: {
        id: { not: item.id },
        date: item.date,
        fromCityId: item.fromCityId,
        toCityId: item.toCityId,
        claim: { employeeId: claim.employeeId, id: { not: claim.id } },
      },
    });
    if (dup) {
      out.push(rule('DUP-001', 'Duplicate', 'RED', `Possible duplicate: same employee/date/route already claimed on another claim.`, item.id));
    }
  }

  const hashes = claim.documents.map((d) => d.fileHash);
  if (hashes.length) {
    const dupDocs = await prisma.document.findFirst({
      where: { fileHash: { in: hashes }, claimId: { not: claim.id } },
    });
    if (dupDocs) {
      out.push(rule('DUP-002', 'Duplicate', 'RED', 'A supporting document with an identical file hash exists on another claim.', null));
    }
  }
  return out;
}

// Documents are stored against the CLAIM, not any one day (spec §46: "Documents must be
// stored against Claim ID") — the upload UI has no per-day picker, so checking
// item.documents here would always be empty and flag every outstation-actuals day even
// after a bill was uploaded. One claim-wide check, not one per qualifying day.
function checkDocuments(claim) {
  const hasActualsOnOutstation = claim.items.some((i) => i.travelType === 'OUTSTATION' && Number(i.actualsAmount) > 0);
  if (hasActualsOnOutstation && claim.documents.length === 0) {
    return [rule('DOC-001', 'Document', 'ORANGE', 'Actuals claimed for outstation travel but no supporting document has been uploaded for this claim.', null)];
  }
  return [];
}

// Compares each planned day (spec §42) against what was actually claimed on that date.
// Deviation is a WARNING, not a rejection — Central/reviewers decide via the normal
// exception/override mechanism whether the deviation is legitimate (e.g. an urgent
// unplanned retailer escalation) rather than the engine deciding for them.
async function checkJourneyPlanDeviation(claim) {
  const plans = await prisma.journeyPlan.findMany({
    where: { employeeId: claim.employeeId, cycleId: claim.cycleId },
    include: { plannedCity: true },
  });
  if (!plans.length) return [];

  const out = [];
  const itemsByDate = new Map(claim.items.map((i) => [new Date(i.date).toDateString(), i]));

  for (const plan of plans) {
    const actual = itemsByDate.get(new Date(plan.plannedDate).toDateString());
    if (!actual) {
      // A planned visit with no matching claim at all is the "significant deviation ->
      // REVIEW" case (spec §42); a same-day city mismatch below is the lighter WARNING case.
      out.push(rule('JP-002', 'Journey Plan', 'ORANGE', `Planned visit to ${plan.plannedCity.name} on ${plan.plannedDate.toDateString()} was not executed (no matching claim day).`, null));
      continue;
    }
    if (actual.toCityId && actual.toCityId !== plan.plannedCityId) {
      out.push(
        rule(
          'JP-001',
          'Journey Plan',
          'YELLOW',
          `Planned city (${plan.plannedCity.name}) differs from actual travel on ${plan.plannedDate.toDateString()}.`,
          actual.id
        )
      );
    }
  }
  return out;
}

// Local TA-DA is policy-capped at (working days in month - admin/planning days). If the
// employee's actual eligible LOCAL work days exceed that cap, the excess days' allowance
// is not payable and is recorded as a transparent SYSTEM-stage deduction (spec 24-25) —
// never subtracted silently from the original claimed figure.
async function evaluateLocalDaysCap(claim, adminPlanningDays) {
  const year = claim.cycle.year;
  const month = claim.cycle.month;
  const totalDays = policyEngine.totalDaysInMonth(year, month);
  const policyEligibleDays = Math.max(0, totalDays - adminPlanningDays);

  const localWorkItems = claim.items.filter((i) => i.dayType === 'WORK_DAY' && i.travelType === 'LOCAL');
  const actualEligibleDays = localWorkItems.length;
  const eligibleDays = Math.min(policyEligibleDays, actualEligibleDays);
  const excessDays = Math.max(0, actualEligibleDays - eligibleDays);

  if (excessDays === 0) {
    return { validation: rule('LOCAL-CAP-001', 'Financial', 'GREEN', `Local days within policy cap (${actualEligibleDays}/${policyEligibleDays}).`, null) };
  }

  // `|| totalDailyClaim` would wrongly treat a legitimately-configured zero policy rate
  // the same as "not yet computed" and substitute the employee's own unverified claimed
  // amount — only fall back when systemAllowance is genuinely absent (null/undefined).
  const localRateItem = localWorkItems.find((i) => i.systemAllowance !== null && i.systemAllowance !== undefined) || localWorkItems[0];
  const perDayRate = localRateItem
    ? (localRateItem.systemAllowance !== null && localRateItem.systemAllowance !== undefined ? Number(localRateItem.systemAllowance) : Number(localRateItem.totalDailyClaim))
    : 0;
  const deductionAmount = excessDays * perDayRate;

  return {
    validation: rule(
      'LOCAL-CAP-001',
      'Financial',
      'ORANGE',
      `${actualEligibleDays} local field days claimed exceeds policy cap of ${policyEligibleDays} (month days ${totalDays} - admin/planning days ${adminPlanningDays}). ${excessDays} day(s) not payable.`,
      null
    ),
    deduction: deductionAmount > 0 ? { amount: deductionAmount, reason: `${excessDays} local day(s) beyond Admin/Planning-day policy cap`, ruleId: 'LOCAL-CAP-001', category: 'Admin/Planning Days' } : null,
  };
}

async function applySystemDeduction(claimId, { amount, reason, ruleId, category }) {
  const claim = await prisma.expenseClaim.findUnique({ where: { id: claimId } });
  const existing = await prisma.deduction.findFirst({ where: { claimId, ruleId, stage: 'SYSTEM' } });
  if (existing) return; // idempotent across re-validation runs

  const balanceAfter = Number(claim.originalClaimAmount) - Number(claim.totalDeduction) - amount;
  await prisma.$transaction([
    prisma.deduction.create({
      data: {
        claimId,
        stage: 'SYSTEM',
        category,
        ruleId,
        originalAmount: claim.originalClaimAmount,
        deductionAmount: amount,
        balanceAfter,
        reason,
      },
    }),
    prisma.expenseClaim.update({
      where: { id: claimId },
      data: { totalDeduction: { increment: amount } },
    }),
  ]);
}

function mapCategory(cat) {
  const map = {
    Employee: 'EMPLOYEE',
    Policy: 'POLICY',
    Distance: 'DISTANCE',
    Duplicate: 'DUPLICATE',
    Document: 'DOCUMENT',
    TC: 'TC',
    'Journey Plan': 'JOURNEY_PLAN',
    Financial: 'FINANCIAL',
    'Travel Desk': 'TRAVEL_DESK',
  };
  return map[cat] || 'FINANCIAL';
}

function rule(ruleId, category, severity, message, itemId) {
  return { ruleId, category, severity, message, itemId };
}

function push(arr, items) {
  arr.push(...items);
}

module.exports = { runValidation };

const prisma = require('../utils/prisma');
const ApiError = require('../utils/ApiError');
const auditService = require('./auditService');
const notificationService = require('./notificationService');
const validationEngine = require('../rules/validationEngine');
const deductionEngine = require('../rules/deductionEngine');
const { KEYS, getNumberSetting } = require('./settingsService');

const STAGE_STATUS = {
  SM: 'SM_REVIEW',
  RSM: 'RSM_REVIEW',
  NSM: 'NSM_REVIEW',
  CENTRAL: 'CENTRAL_VALIDATION',
};
const STAGE_ROLE = {
  SM: 'SM',
  RSM: 'RSM',
  NSM: 'NSM',
  CENTRAL: 'CENTRAL_TEAM',
};
// Each stage's 1:1 assignment field on Employee. CENTRAL is pool-based (any role-holder may
// act) and deliberately absent here.
const STAGE_ASSIGNEE_FIELD = { SM: 'smId', RSM: 'rsmId', NSM: 'nsmId' };

// Maker-Checker Approval Matrix (spec: R-01/R-02/R-03) — the number and identity of
// checkers depends on the designation of the claim's own maker, not a fixed pipeline.
// "SM" here is the existing ASM role/relation (employee.smId) — see the SM->ASM display
// rename elsewhere; no new role was needed for the ASM checker stage.
const MAKER_CHAIN_BY_DESIGNATION = {
  // SR and SR_SO were merged into SO (identical policy rates, zero real employees ever
  // held them) — no longer valid designation codes, so no entries here for them.
  SO: ['SM', 'RSM', 'CENTRAL'],
  ASE: ['SM', 'RSM', 'CENTRAL'],
  BDE: ['SM', 'RSM', 'CENTRAL'],
  ASM: ['RSM', 'CENTRAL'],
  RSM: ['NSM', 'CENTRAL'],
  NSM: ['CENTRAL'],
};

function resolveReviewChain(designationCode) {
  const chain = MAKER_CHAIN_BY_DESIGNATION[designationCode];
  if (!chain) {
    throw ApiError.badRequest(`No approval chain is configured for designation "${designationCode}". Contact Admin.`);
  }
  return chain;
}

function nextStage(claim, stage) {
  const chain = claim.reviewChain;
  const idx = chain.indexOf(stage);
  return idx >= 0 && idx < chain.length - 1 ? chain[idx + 1] : null;
}

// Confirms the acting user actually holds the role required for `stage`, is not approving
// their own claim, and — for SM/RSM/NSM specifically — is the employee's actual assigned
// SM/RSM/NSM (spec sections 5/6/49: "SM cannot approve unauthorized employees / own expense").
async function assertAuthorizedReviewer(user, claim, stage) {
  const requiredRole = STAGE_ROLE[stage];
  if (!user.roles.includes(requiredRole) && !user.roles.includes('ADMIN')) {
    throw ApiError.forbidden(`This action requires the ${requiredRole} role.`);
  }
  if (user.employeeId && user.employeeId === claim.employeeId) {
    throw ApiError.forbidden('You cannot approve or act on your own expense claim.');
  }
  // Deliberately unconditional on the assignee field being set — an employee with no
  // configured SM/RSM/NSM yet must NOT fall through to "anyone with the role may act",
  // it must require ADMIN, matching the project's never-guess-when-ambiguous rule.
  const assigneeField = STAGE_ASSIGNEE_FIELD[stage];
  if (assigneeField && !user.roles.includes('ADMIN') && user.employeeId !== claim.employee[assigneeField]) {
    throw ApiError.forbidden(`You are not the assigned ${requiredRole} for this employee.`);
  }
}

async function loadClaimOrThrow(claimId) {
  const claim = await prisma.expenseClaim.findUnique({
    where: { id: claimId },
    include: { employee: { include: { designation: true } }, cycle: true },
  });
  if (!claim) throw ApiError.notFound('Claim not found');
  return claim;
}

// SUBMITTED -> SYSTEM_VALIDATION -> SM_REVIEW. Runs the full validation engine immediately
// (spec section 18) and computes late-submission flags against the cycle's deadline.
async function submitClaim(claimId, actingUser) {
  const claim = await loadClaimOrThrow(claimId);
  if (claim.status !== 'DRAFT' && claim.status !== 'CORRECTION_REQUIRED') {
    throw ApiError.conflict(`Claim cannot be submitted from status ${claim.status}.`);
  }

  // Mandatory attachment for any actuals claimed — the authoritative check, since the
  // New Expense form's own "attach before adding" guard only stops a well-behaved
  // browser, not a direct API call. A DOC-001 exception alone (soft, post-submission)
  // isn't "mandatory"; this blocks submission outright.
  const itemsWithActuals = await prisma.expenseItem.count({ where: { claimId, actualsAmount: { gt: 0 } } });
  if (itemsWithActuals > 0) {
    const documentCount = await prisma.document.count({ where: { claimId } });
    if (documentCount === 0) {
      throw ApiError.badRequest('At least one supporting document (bill/receipt) is required — actuals were claimed on one or more days.');
    }
  }

  const originalTotal = await prisma.expenseItem.aggregate({
    where: { claimId },
    _sum: { totalDailyClaim: true },
  });
  const originalClaimAmount = Number(originalTotal._sum.totalDailyClaim || 0);

  const now = new Date();
  const isLate = claim.submissionDueDate ? now > claim.submissionDueDate : false;
  const daysLate = claim.submissionDueDate && isLate ? Math.ceil((now - claim.submissionDueDate) / 86400000) : 0;

  // Snapshot the maker-checker chain now, at the moment the pipeline actually starts, so a
  // later designation change never alters an in-progress claim's rules. Resubmission after
  // CORRECTION_REQUIRED reuses whatever chain was already snapshotted the first time.
  const reviewChain = claim.reviewChain && claim.reviewChain.length ? claim.reviewChain : resolveReviewChain(claim.employee.designation.code);
  const firstStage = reviewChain[0];

  await prisma.expenseClaim.update({
    where: { id: claimId },
    data: {
      status: 'SYSTEM_VALIDATION',
      currentStage: 'SYSTEM',
      reviewChain,
      originalClaimAmount,
      submittedAt: now,
      isLateSubmission: isLate,
      daysLate,
    },
  });

  await auditService.record({
    entityType: 'ExpenseClaim',
    entityId: claimId,
    action: 'SUBMITTED',
    userId: actingUser.id,
    role: actingUser.roles[0],
    newValue: { originalClaimAmount, isLateSubmission: isLate, daysLate },
  });

  const validation = await validationEngine.runValidation(claimId);

  await auditService.record({
    entityType: 'ExpenseClaim',
    entityId: claimId,
    action: 'SYSTEM_VALIDATION_COMPLETED',
    newValue: { overallSeverity: validation.overallSeverity, systemEligibleAmount: validation.systemEligibleAmount },
  });

  const updated = await prisma.expenseClaim.update({
    where: { id: claimId },
    data: { status: STAGE_STATUS[firstStage], currentStage: firstStage },
    include: { employee: true },
  });

  await notifyNextReviewer(updated, firstStage);

  return { claim: updated, validation };
}

// A reviewer records a deduction at their stage without necessarily approving yet. Only
// while the claim is actually sitting at that stage — once it's moved on (or finalized),
// a further deduction would silently break the original-minus-deductions=payable
// invariant the reconciliation gate is supposed to guarantee (spec §70).
async function deductAtStage(claimId, stage, actingUser, { amount, category, reason, remarks, itemId }) {
  const claim = await loadClaimOrThrow(claimId);
  await assertAuthorizedReviewer(actingUser, claim, stage);

  if (claim.status !== STAGE_STATUS[stage]) {
    throw ApiError.conflict(`Claim is at status ${claim.status} — deductions at ${stage} are only allowed while it is at ${STAGE_STATUS[stage]}.`);
  }

  const deduction = await deductionEngine.applyDeduction({
    claimId,
    itemId: itemId || null,
    stage,
    userId: actingUser.id,
    role: STAGE_ROLE[stage],
    category,
    amount,
    reason,
    remarks,
  });

  await auditService.record({
    entityType: 'ExpenseClaim',
    entityId: claimId,
    action: `${stage}_DEDUCTED`,
    userId: actingUser.id,
    role: STAGE_ROLE[stage],
    newValue: { amount, category, reason },
    reason,
  });

  return deduction;
}

// APPROVE at a review stage: snapshot the stage-approved amount, log the workflow action,
// and advance to the next stage. Central's approval additionally runs the reconciliation
// gate and finalizes the claim (spec sections 51/70/82) instead of handing off further.
async function approveStage(claimId, stage, actingUser, { remarks } = {}) {
  const claim = await loadClaimOrThrow(claimId);
  await assertAuthorizedReviewer(actingUser, claim, stage);

  const expectedStatus = STAGE_STATUS[stage];
  if (claim.status !== expectedStatus) {
    throw ApiError.conflict(`Claim is at status ${claim.status}, expected ${expectedStatus} for a ${stage} approval.`);
  }

  const totalDeduction = await deductionEngine.totalDeductionsForClaim(claimId);
  const approvedAmount = Number(claim.originalClaimAmount) - totalDeduction;

  const stageAmountField = {
    SM: 'smApprovedAmount',
    RSM: 'rsmApprovedAmount',
    NSM: 'nsmApprovedAmount',
    CENTRAL: 'centralApprovedAmount',
  }[stage];

  const next = nextStage(claim, stage);

  if (stage === 'CENTRAL') {
    return finalizeClaim(claimId, actingUser, { approvedAmount, totalDeduction, remarks });
  }

  const toStatus = STAGE_STATUS[next];
  const updated = await prisma.expenseClaim.update({
    where: { id: claimId },
    data: {
      [stageAmountField]: approvedAmount,
      status: toStatus,
      currentStage: next,
    },
    include: { employee: true },
  });

  await prisma.workflowAction.create({
    data: {
      claimId,
      stage,
      action: 'APPROVE',
      userId: actingUser.id,
      role: STAGE_ROLE[stage],
      fromStatus: claim.status,
      toStatus,
      remarks,
    },
  });

  await auditService.record({
    entityType: 'ExpenseClaim',
    entityId: claimId,
    action: `${stage}_APPROVED`,
    userId: actingUser.id,
    role: STAGE_ROLE[stage],
    oldValue: { status: claim.status },
    newValue: { status: toStatus, approvedAmount },
  });

  await notifyNextReviewer(updated, next);

  return updated;
}

async function notifyNextReviewer(claim, nextStageName) {
  const assigneeField = STAGE_ASSIGNEE_FIELD[nextStageName];
  const targetEmployeeId = assigneeField ? claim.employee[assigneeField] : null;
  if (!targetEmployeeId) return; // pool-based role (CENTRAL) or unassigned — no 1:1 target

  const user = await prisma.user.findUnique({ where: { employeeId: targetEmployeeId } });
  if (user) {
    await notificationService.notify({
      userId: user.id,
      type: 'CLAIM_ASSIGNED',
      title: 'Claim awaiting your review',
      message: `Claim ${claim.claimNumber} from ${claim.employee.name} has moved to ${nextStageName} review.`,
      claimId: claim.id,
    });
  }
}

// SEND BACK is retired — the maker-checker matrix has no reject/send-back step, only
// Approve (optionally preceded by a Deduction). Kept as a named function (rather than
// deleted outright) purely so the route file has a stable target to call; it always
// refuses.
async function sendBack() {
  throw ApiError.badRequest('Send-back is not available under the current approval workflow — use a deduction instead.');
}

async function resubmitClaim(claimId, actingUser) {
  const claim = await loadClaimOrThrow(claimId);
  if (claim.status !== 'CORRECTION_REQUIRED') {
    throw ApiError.conflict('Only claims in CORRECTION_REQUIRED can be resubmitted.');
  }

  const lastSendBack = await prisma.workflowAction.findFirst({
    where: { claimId, action: 'SEND_BACK' },
    orderBy: { createdAt: 'desc' },
  });
  const returnStage = lastSendBack ? lastSendBack.stage : 'SM';

  await validationEngine.runValidation(claimId); // re-validate corrected data

  const updated = await prisma.expenseClaim.update({
    where: { id: claimId },
    data: { status: STAGE_STATUS[returnStage], currentStage: returnStage },
  });

  await auditService.record({
    entityType: 'ExpenseClaim',
    entityId: claimId,
    action: 'RESUBMITTED',
    userId: actingUser.id,
    role: actingUser.roles[0],
    newValue: { returnedTo: returnStage },
  });

  return updated;
}

// REJECT is retired too, same as sendBack above — the maker-checker matrix has no
// rejection step, only Approve (optionally preceded by a Deduction).
async function rejectClaim() {
  throw ApiError.badRequest('Rejection is not available under the current approval workflow — use a deduction instead.');
}

// Reconciliation MUST pass before FINALIZED is set (spec section 70) — a mismatch blocks
// finalization outright rather than rounding it away.
async function finalizeClaim(claimId, actingUser, { approvedAmount, totalDeduction, remarks }) {
  const recon = await deductionEngine.reconcile(claimId);
  if (!recon.ok) {
    throw ApiError.conflict('CRITICAL FINANCIAL ERROR: original claim minus total deductions does not match final payable.', recon);
  }

  const claim = await prisma.expenseClaim.findUnique({ where: { id: claimId } });

  const updated = await prisma.expenseClaim.update({
    where: { id: claimId },
    data: {
      centralApprovedAmount: approvedAmount,
      finalPayable: recon.expectedPayable,
      status: 'FINALIZED',
      currentStage: 'HRBP',
    },
  });

  await prisma.workflowAction.create({
    data: { claimId, stage: 'CENTRAL', action: 'FINALIZE', userId: actingUser.id, role: 'CENTRAL_TEAM', fromStatus: claim.status, toStatus: 'FINALIZED', remarks },
  });
  await auditService.record({ entityType: 'ExpenseClaim', entityId: claimId, action: 'FINALIZED', userId: actingUser.id, role: 'CENTRAL_TEAM', newValue: recon });

  return updated;
}

module.exports = {
  STAGE_STATUS,
  STAGE_ROLE,
  submitClaim,
  deductAtStage,
  approveStage,
  sendBack,
  resubmitClaim,
  rejectClaim,
  finalizeClaim,
  assertAuthorizedReviewer,
};

const prisma = require('../utils/prisma');
const ApiError = require('../utils/ApiError');

// Every deduction is its own immutable ledger row (spec section 52/53). A later stage can
// add a further deduction but can never edit or delete an earlier one — this function only
// ever INSERTs and increments the running total.
async function applyDeduction({ claimId, itemId = null, stage, userId, role, ruleId = null, category, amount, reason, remarks = null }) {
  if (!reason || !reason.trim()) throw ApiError.badRequest('Deduction reason is mandatory.');
  if (!(amount > 0)) throw ApiError.badRequest('Deduction amount must be greater than zero.');

  const claim = await prisma.expenseClaim.findUnique({ where: { id: claimId } });
  if (!claim) throw ApiError.notFound('Claim not found');

  if (itemId) {
    const item = await prisma.expenseItem.findUnique({ where: { id: itemId } });
    if (!item || item.claimId !== claimId) throw ApiError.badRequest('That expense line does not belong to this claim.');
  }

  // Reject outright rather than let it through: deductions are an immutable, append-only
  // ledger with no reversal mechanism anywhere in this codebase, so a deduction larger
  // than what's left would permanently brick the claim — it could never pass the
  // reconcile() >= 0 gate at finalization, and there would be no way to correct it.
  const remaining = Number(claim.originalClaimAmount) - Number(claim.totalDeduction);
  if (amount > remaining) {
    throw ApiError.badRequest(`This deduction (${amount}) exceeds the ${remaining} still remaining on the claim. Deductions cannot be edited or reversed once recorded, so amounts above the remaining balance are rejected — double-check the amount.`);
  }

  const balanceAfter = Number(claim.originalClaimAmount) - (Number(claim.totalDeduction) + amount);

  const [deduction] = await prisma.$transaction([
    prisma.deduction.create({
      data: {
        claimId,
        itemId,
        stage,
        userId,
        role,
        ruleId,
        category,
        originalAmount: claim.originalClaimAmount,
        deductionAmount: amount,
        balanceAfter,
        reason,
        remarks,
      },
    }),
    prisma.expenseClaim.update({
      where: { id: claimId },
      data: { totalDeduction: { increment: amount } },
    }),
  ]);

  return deduction;
}

async function totalDeductionsForClaim(claimId) {
  const agg = await prisma.deduction.aggregate({ where: { claimId }, _sum: { deductionAmount: true } });
  return Number(agg._sum.deductionAmount || 0);
}

// Financial reconciliation gate (spec section 70). Must pass before a claim can move to
// FINALIZED — never finalize on a mismatch, however small.
async function reconcile(claimId) {
  const claim = await prisma.expenseClaim.findUnique({ where: { id: claimId } });
  const totalDeduction = await totalDeductionsForClaim(claimId);
  const expectedPayable = Number(claim.originalClaimAmount) - totalDeduction;

  return {
    originalClaimAmount: Number(claim.originalClaimAmount),
    totalDeduction,
    expectedPayable,
    matchesStoredTotal: Math.abs(totalDeduction - Number(claim.totalDeduction)) < 0.01,
    ok: expectedPayable >= 0 && Math.abs(totalDeduction - Number(claim.totalDeduction)) < 0.01,
  };
}

module.exports = { applyDeduction, totalDeductionsForClaim, reconcile };

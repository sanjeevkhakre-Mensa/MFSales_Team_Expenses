const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const workflowService = require('../services/workflowService');
const claimNumberService = require('../services/claimNumberService');
const { authenticate, requireRole } = require('../middleware/auth');
const { isPoolReviewer, canViewEmployeeData } = require('../utils/claimAccess');
const { MAX_BACKDATE_MONTHS, isCycleWithinDirectEntryWindow } = require('../utils/cycleWindow');
const fs = require('fs');

const router = express.Router();
router.use(authenticate);

const REVIEWER_ROLES = ['SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN'];

function claimInclude() {
  return {
    employee: { include: { designation: true, baseCity: true, sm: true, rsm: true } },
    cycle: true,
    policyVersion: true,
    items: { include: { fromCity: true, toCity: true, documents: true }, orderBy: { date: 'asc' } },
    documents: true,
    validations: { orderBy: { createdAt: 'desc' } },
    exceptions: { orderBy: { createdAt: 'desc' } },
    deductions: { orderBy: { createdAt: 'asc' }, include: { user: { select: { email: true } } } },
    workflowActions: { orderBy: { createdAt: 'asc' }, include: { user: { select: { email: true } } } },
  };
}

// Basic sanity bounds on user-entered numeric fields — never trust the client to only
// ever send sane values (an employee could otherwise post a negative claimedAllowance to
// try to manipulate a claim's total, or an absurd claimedKm to skew distance variance).
function validateItemInput(b) {
  if (b.date !== undefined && Number.isNaN(new Date(b.date).getTime())) throw ApiError.badRequest('Invalid date.');
  if (b.claimedAllowance !== undefined && Number(b.claimedAllowance) < 0) throw ApiError.badRequest('Claimed allowance cannot be negative.');
  if (b.actualsAmount !== undefined && Number(b.actualsAmount) < 0) throw ApiError.badRequest('Actuals amount cannot be negative.');
  if (b.tc !== undefined && b.tc !== null && Number(b.tc) < 0) throw ApiError.badRequest('TC cannot be negative.');
  if (b.claimedKm !== undefined && b.claimedKm !== null && Number(b.claimedKm) < 0) throw ApiError.badRequest('Claimed KM cannot be negative.');
}

async function assertOwnsClaimOrStaff(req, claim) {
  if (!canViewEmployeeData(req.user, claim.employee)) throw ApiError.forbidden();
}

// Create a DRAFT claim header for the caller's own employee record in a given cycle.
// Claim number is issued now and never changes afterwards (spec section 13).
router.post(
  '/',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { cycleId, employeeId } = req.body;
    const targetEmployeeId = req.user.roles.includes('ADMIN') && employeeId ? employeeId : req.user.employeeId;
    if (!targetEmployeeId) throw ApiError.badRequest('No employee profile linked to this account.');
    if (!cycleId) throw ApiError.badRequest('cycleId is required.');

    const cycle = await prisma.expenseCycle.findUnique({ where: { id: cycleId } });
    if (!cycle) throw ApiError.notFound('Expense cycle not found');
    if (cycle.status === 'CLOSED') throw ApiError.conflict('This expense cycle is closed.');

    // Sales users can only punch directly for the current month and the 2 before it —
    // Admin is exempt since Admin is exactly who processes older claims via bulk import
    // (see GET /import/expense-claims/template and POST /import/expense-claims/commit).
    if (!req.user.roles.includes('ADMIN') && !isCycleWithinDirectEntryWindow(cycle)) {
      throw ApiError.badRequest(
        `Direct entry is only open for the current month and the ${MAX_BACKDATE_MONTHS} before it. ` +
        `For ${cycle.label}, download the older-expenses template and send it to your Admin for bulk upload.`
      );
    }

    const existing = await prisma.expenseClaim.findFirst({ where: { employeeId: targetEmployeeId, cycleId, status: { not: 'CANCELLED' } } });
    if (existing) throw ApiError.conflict('A claim already exists for this employee in this cycle.', { claimId: existing.id });

    // Increment the per-cycle sequence and create the claim in one transaction — if the
    // create fails for any reason, the increment rolls back with it instead of burning
    // that sequence number permanently.
    const created = await prisma.$transaction(async (tx) => {
      const claimNumber = await claimNumberService.nextClaimNumber(cycle, tx);
      return tx.expenseClaim.create({
        data: { claimNumber, employeeId: targetEmployeeId, cycleId, status: 'DRAFT', submissionDueDate: cycle.submissionDeadline, createdBy: req.user.id },
      });
    });

    await auditService.record({ entityType: 'ExpenseClaim', entityId: created.id, action: 'CREATED', userId: req.user.id, role: req.user.roles[0], newValue: created });
    res.status(201).json(created);
  })
);

router.get(
  '/mine',
  requireRole('SALES_USER'),
  asyncHandler(async (req, res) => {
    if (!req.user.employeeId) return res.json([]);
    const claims = await prisma.expenseClaim.findMany({
      where: { employeeId: req.user.employeeId },
      include: { cycle: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(claims);
  })
);

// Reviewer queues: ?stage=SM|RSM|FINAL_APPROVAL|CENTRAL lists claims currently sitting at
// that stage; SM/RSM are further scoped to only the employees who report to them.
router.get(
  '/',
  requireRole(...REVIEWER_ROLES),
  asyncHandler(async (req, res) => {
    const { stage, status, cycleId, employeeId, search, page = '1', pageSize = '25' } = req.query;
    const where = { AND: [] };

    if (status) where.AND.push({ status });
    else if (stage) where.AND.push({ status: workflowService.STAGE_STATUS[stage] });
    if (cycleId) where.AND.push({ cycleId });
    if (employeeId) where.AND.push({ employeeId });
    if (search) {
      where.AND.push({ OR: [{ claimNumber: { contains: search, mode: 'insensitive' } }, { employee: { name: { contains: search, mode: 'insensitive' } } }] });
    }

    // SM/RSM are individually-assigned relationships, never a company-wide view — scope
    // to this reviewer's own reportees regardless of which query params were used (the
    // old version only scoped when the caller happened to pass `stage=SM`/`stage=RSM`
    // literally; `status=SM_REVIEW`, or no filter at all, used to return every claim in
    // the company to any SM/RSM). Pool-based roles (FINAL_APPROVER/CENTRAL_TEAM/
    // HRBP_PAYROLL/MANAGEMENT) and ADMIN are unaffected — they intentionally see
    // everything in their pool, matching how the workflow itself assigns their stage.
    if (!isPoolReviewer(req.user)) {
      const scopeConditions = [];
      if (req.user.roles.includes('SM')) scopeConditions.push({ employee: { smId: req.user.employeeId } });
      if (req.user.roles.includes('RSM')) scopeConditions.push({ employee: { rsmId: req.user.employeeId } });
      if (req.user.roles.includes('NSM')) scopeConditions.push({ employee: { nsmId: req.user.employeeId } });
      where.AND.push(scopeConditions.length > 1 ? { OR: scopeConditions } : (scopeConditions[0] || { id: '__none__' }));
    }

    const take = Math.min(100, Number(pageSize) || 25);
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;

    const [rows, total] = await Promise.all([
      prisma.expenseClaim.findMany({ where, include: { employee: { include: { designation: true } }, cycle: true }, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.expenseClaim.count({ where }),
    ]);
    res.json({ rows, total, page: Number(page), pageSize: take });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id }, include: claimInclude() });
    if (!claim) throw ApiError.notFound('Claim not found');
    await assertOwnsClaimOrStaff(req, claim);
    const timeline = await auditService.timelineForClaim(claim.id);
    res.json({ ...claim, timeline });
  })
);

router.post(
  '/:id/items',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status !== 'DRAFT' && claim.status !== 'CORRECTION_REQUIRED') {
      throw ApiError.conflict('Items can only be added while the claim is a draft or under correction.');
    }
    if (req.user.employeeId !== claim.employeeId && !req.user.roles.includes('ADMIN')) throw ApiError.forbidden();

    const b = req.body;
    validateItemInput(b);
    let cityTierSnapshot = null;
    if (b.toCityId) {
      const toCity = await prisma.city.findUnique({ where: { id: b.toCityId } });
      cityTierSnapshot = toCity?.tier || 'UNMAPPED';
    }
    const claimedAllowance = Number(b.claimedAllowance || 0);
    const actualsAmount = Number(b.actualsAmount || 0);

    const item = await prisma.expenseItem.create({
      data: {
        claimId: claim.id,
        date: new Date(b.date),
        dayType: b.dayType || 'WORK_DAY',
        travelType: b.travelType || 'NONE',
        fromCityId: b.fromCityId || null,
        toCityId: b.toCityId || null,
        cityTierSnapshot,
        modeOfTransport: b.modeOfTransport || null,
        tc: b.tc ?? null,
        claimedKm: b.claimedKm ?? null,
        perDiemEligible: !!b.perDiemEligible,
        claimedAllowance,
        actualsAmount,
        totalDailyClaim: claimedAllowance + actualsAmount,
        businessPurpose: b.businessPurpose || null,
        visitType: b.visitType || 'NA',
        bookingSource: b.bookingSource || 'NA',
        nsmApprovalRef: b.nsmApprovalRef || null,
        remarks: b.remarks || null,
      },
    });
    res.status(201).json(item);
  })
);

router.put(
  '/:id/items/:itemId',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status !== 'DRAFT' && claim.status !== 'CORRECTION_REQUIRED') {
      throw ApiError.conflict('Items can only be edited while the claim is a draft or under correction.');
    }
    if (req.user.employeeId !== claim.employeeId && !req.user.roles.includes('ADMIN')) throw ApiError.forbidden();

    const b = req.body;
    validateItemInput(b);
    let cityTierSnapshot;
    if (b.toCityId) {
      const toCity = await prisma.city.findUnique({ where: { id: b.toCityId } });
      cityTierSnapshot = toCity?.tier || 'UNMAPPED';
    }
    const claimedAllowance = b.claimedAllowance !== undefined ? Number(b.claimedAllowance) : undefined;
    const actualsAmount = b.actualsAmount !== undefined ? Number(b.actualsAmount) : undefined;

    const existing = await prisma.expenseItem.findUnique({ where: { id: req.params.itemId } });
    if (!existing || existing.claimId !== claim.id) throw ApiError.notFound('Item not found on this claim.');
    const finalClaimedAllowance = claimedAllowance ?? Number(existing.claimedAllowance);
    const finalActuals = actualsAmount ?? Number(existing.actualsAmount);

    const item = await prisma.expenseItem.update({
      where: { id: req.params.itemId },
      data: {
        date: b.date ? new Date(b.date) : undefined,
        dayType: b.dayType,
        travelType: b.travelType,
        fromCityId: b.fromCityId,
        toCityId: b.toCityId,
        cityTierSnapshot,
        modeOfTransport: b.modeOfTransport,
        tc: b.tc,
        claimedKm: b.claimedKm,
        perDiemEligible: b.perDiemEligible,
        claimedAllowance,
        actualsAmount,
        totalDailyClaim: finalClaimedAllowance + finalActuals,
        businessPurpose: b.businessPurpose,
        visitType: b.visitType,
        bookingSource: b.bookingSource,
        nsmApprovalRef: b.nsmApprovalRef,
        remarks: b.remarks,
      },
    });
    res.json(item);
  })
);

router.delete(
  '/:id/items/:itemId',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status !== 'DRAFT' && claim.status !== 'CORRECTION_REQUIRED') {
      throw ApiError.conflict('Items can only be removed while the claim is a draft or under correction.');
    }
    if (req.user.employeeId !== claim.employeeId && !req.user.roles.includes('ADMIN')) throw ApiError.forbidden();
    const item = await prisma.expenseItem.findUnique({ where: { id: req.params.itemId } });
    if (!item || item.claimId !== claim.id) throw ApiError.notFound('Item not found on this claim.');
    await prisma.expenseItem.delete({ where: { id: req.params.itemId } });
    res.status(204).send();
  })
);

router.post(
  '/:id/submit',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id }, include: { cycle: true } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (req.user.employeeId !== claim.employeeId && !req.user.roles.includes('ADMIN')) throw ApiError.forbidden();

    // Re-checked at submit time too, not just at creation — a draft started inside the
    // window shouldn't become submittable simply by sitting unsubmitted until it ages out.
    if (!req.user.roles.includes('ADMIN') && !isCycleWithinDirectEntryWindow(claim.cycle)) {
      throw ApiError.badRequest(
        `Direct entry is only open for the current month and the ${MAX_BACKDATE_MONTHS} before it. ` +
        `For ${claim.cycle.label}, download the older-expenses template and send it to your Admin for bulk upload.`
      );
    }

    const itemCount = await prisma.expenseItem.count({ where: { claimId: claim.id } });
    if (itemCount === 0) throw ApiError.badRequest('Cannot submit a claim with no line items.');

    const result = claim.status === 'CORRECTION_REQUIRED' ? await workflowService.resubmitClaim(claim.id, req.user) : await workflowService.submitClaim(claim.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/cancel',
  requireRole('SALES_USER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status !== 'DRAFT') throw ApiError.conflict('Only draft claims can be cancelled.');
    const updated = await prisma.expenseClaim.update({ where: { id: claim.id }, data: { status: 'CANCELLED' } });
    await auditService.record({ entityType: 'ExpenseClaim', entityId: claim.id, action: 'CANCELLED', userId: req.user.id, role: req.user.roles[0] });
    res.json(updated);
  })
);

// Admin-only, permanent reset/delete of a claim — for genuinely bad data (wrong employee,
// duplicate import, test data) rather than the normal correction flow (send-back/deduction),
// which is what should be used whenever the claim itself is legitimate. PAID claims are
// refused outright: money has already left the building by then, and deleting the record
// would destroy the financial trail rather than reflect reality — that has to be reversed
// through a real payroll/accounting process, not by erasing the claim.
router.post(
  '/:id/reset',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { reason } = req.body;
    if (!reason || !reason.trim()) throw ApiError.badRequest('A reason is mandatory to reset a claim.');

    const claim = await prisma.expenseClaim.findUnique({
      where: { id: req.params.id },
      include: { documents: true, employee: { select: { name: true, employeeCode: true } } },
    });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status === 'PAID') {
      throw ApiError.conflict('A PAID claim cannot be reset — it has already been disbursed. Reverse it through payroll/accounting instead.');
    }

    // Audit record BEFORE deletion: AuditLog.entityId is a plain string with no foreign
    // key, so this row survives the claim's own deletion and remains the permanent record
    // of who reset what, when, and why.
    await auditService.record({
      entityType: 'ExpenseClaim',
      entityId: claim.id,
      action: 'RESET_BY_ADMIN',
      userId: req.user.id,
      role: 'ADMIN',
      oldValue: { claimNumber: claim.claimNumber, status: claim.status, employee: claim.employee },
      reason,
    });

    await prisma.$transaction([
      prisma.deduction.deleteMany({ where: { claimId: claim.id } }),
      prisma.validationResult.deleteMany({ where: { claimId: claim.id } }),
      prisma.exception.deleteMany({ where: { claimId: claim.id } }),
      prisma.document.deleteMany({ where: { claimId: claim.id } }),
      prisma.workflowAction.deleteMany({ where: { claimId: claim.id } }),
      prisma.notification.deleteMany({ where: { claimId: claim.id } }),
      prisma.expenseItem.deleteMany({ where: { claimId: claim.id } }),
      prisma.expenseClaim.delete({ where: { id: claim.id } }),
    ]);

    // Best-effort physical file cleanup — never let a missing/already-gone file block the
    // claim reset itself, which is the part that actually matters.
    for (const doc of claim.documents) {
      fs.unlink(doc.filePath, () => {});
    }

    res.json({ ok: true, claimNumber: claim.claimNumber });
  })
);

module.exports = router;

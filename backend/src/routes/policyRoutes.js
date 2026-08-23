const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');
const policyEngine = require('../rules/policyEngine');

const router = express.Router();
router.use(authenticate);

// Resolves the rate a New Expense day would actually get once submitted — same
// policyEngine the validation pass uses, keyed off the item's own date so it respects
// versioning (spec §30) rather than always reading "whatever is active today". Lets the
// form auto-fill Claimed Allowance instead of the employee having to know the rate table.
// Any authenticated user can call this — it's read-only and never touches a real claim.
router.get(
  '/rate',
  asyncHandler(async (req, res) => {
    const { date, designationId, tier, travelType, visitType } = req.query;
    if (!date || !designationId || !tier || !travelType) {
      throw ApiError.badRequest('date, designationId, tier and travelType are required.');
    }
    const version = await policyEngine.resolvePolicyVersion(new Date(date));
    if (!version) {
      return res.json({ rate: null, configured: false, status: 'NO_ACTIVE_POLICY_VERSION' });
    }
    const result = await policyEngine.getRate(version.id, designationId, tier, travelType, visitType || 'NA');
    res.json({ ...result, policyVersionLabel: version.versionLabel });
  })
);

router.get(
  '/versions',
  asyncHandler(async (req, res) => {
    res.json(await prisma.policyVersion.findMany({ orderBy: { effectiveFrom: 'desc' }, include: { _count: { select: { rates: true } } } }));
  })
);

router.post(
  '/versions',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { versionLabel, effectiveFrom, effectiveTo } = req.body;
    if (!versionLabel || !effectiveFrom) throw ApiError.badRequest('versionLabel and effectiveFrom are required.');
    const created = await prisma.policyVersion.create({
      data: { versionLabel, effectiveFrom: new Date(effectiveFrom), effectiveTo: effectiveTo ? new Date(effectiveTo) : null, status: 'DRAFT', createdBy: req.user.id },
    });
    await auditService.record({ entityType: 'PolicyVersion', entityId: created.id, action: 'CREATED', userId: req.user.id, role: 'ADMIN', newValue: created });
    res.status(201).json(created);
  })
);

// Publishing a version closes out the previous ACTIVE one's window so historical claims
// keep resolving to whichever version was active on their travel date (spec section 30).
router.post(
  '/versions/:id/activate',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const version = await prisma.policyVersion.findUnique({ where: { id: req.params.id } });
    if (!version) throw ApiError.notFound('Policy version not found');

    await prisma.$transaction(async (tx) => {
      await tx.policyVersion.updateMany({
        where: { status: 'ACTIVE', id: { not: version.id } },
        data: { status: 'SUPERSEDED', effectiveTo: version.effectiveFrom },
      });
      await tx.policyVersion.update({ where: { id: version.id }, data: { status: 'ACTIVE', approvedBy: req.user.id } });
    });

    await auditService.record({ entityType: 'PolicyVersion', entityId: version.id, action: 'ACTIVATED', userId: req.user.id, role: 'ADMIN' });
    res.json({ ok: true });
  })
);

router.get(
  '/versions/:id/rates',
  asyncHandler(async (req, res) => {
    res.json(await prisma.policyRate.findMany({ where: { policyVersionId: req.params.id }, include: { designation: true } }));
  })
);

// Upsert one rate cell. rate=null explicitly marks POLICY CONFIGURATION REQUIRED rather
// than defaulting to zero (spec sections 22/76) — never guess a missing value here.
router.put(
  '/versions/:id/rates',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { designationId, tier, travelType, visitType, rate } = req.body;
    if (!designationId || !tier || !travelType) throw ApiError.badRequest('designationId, tier, travelType are required.');
    const effectiveVisitType = visitType || 'NA';
    const configured = rate !== null && rate !== undefined && rate !== '';

    const row = await prisma.policyRate.upsert({
      where: {
        policyVersionId_designationId_tier_travelType_visitType: {
          policyVersionId: req.params.id,
          designationId,
          tier,
          travelType,
          visitType: effectiveVisitType,
        },
      },
      update: { rate: configured ? rate : null, configured },
      create: { policyVersionId: req.params.id, designationId, tier, travelType, visitType: effectiveVisitType, rate: configured ? rate : null, configured },
    });

    await auditService.record({ entityType: 'PolicyRate', entityId: row.id, action: 'UPSERTED', userId: req.user.id, role: 'ADMIN', newValue: row });
    res.json(row);
  })
);

module.exports = router;

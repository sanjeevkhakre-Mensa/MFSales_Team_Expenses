const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');
const { KEYS, getNumberSetting } = require('../services/settingsService');

const router = express.Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await prisma.expenseCycle.findMany({ orderBy: [{ year: 'desc' }, { month: 'desc' }] }));
  })
);

router.get(
  '/current',
  asyncHandler(async (req, res) => {
    const cycle = await prisma.expenseCycle.findFirst({ where: { status: { not: 'CLOSED' } }, orderBy: [{ year: 'desc' }, { month: 'desc' }] });
    res.json(cycle);
  })
);

router.post(
  '/',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { year, month } = req.body;
    if (!year || !month) throw ApiError.badRequest('year and month are required.');

    const label = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const submissionDay = await getNumberSetting(KEYS.SUBMISSION_DAY_OF_MONTH, 8);
    const smReviewDay = await getNumberSetting(KEYS.SM_REVIEW_DAY_OF_MONTH, 12);
    const complianceDay = await getNumberSetting(KEYS.COMPLIANCE_DAY_OF_MONTH, 13);
    const payrollDay = await getNumberSetting(KEYS.PAYROLL_DAY_OF_MONTH, 15);

    // Deadlines fall in the month FOLLOWING the expense month (e.g. August expenses are
    // submitted by the 8th of September) — matches spec section 60's "By the 8th" cadence.
    const followingMonth = month === 12 ? 1 : month + 1;
    const followingYear = month === 12 ? year + 1 : year;

    const created = await prisma.expenseCycle.create({
      data: {
        label,
        year,
        month,
        status: 'OPEN',
        submissionDeadline: new Date(Date.UTC(followingYear, followingMonth - 1, submissionDay)),
        smReviewDeadline: new Date(Date.UTC(followingYear, followingMonth - 1, smReviewDay)),
        complianceDeadline: new Date(Date.UTC(followingYear, followingMonth - 1, complianceDay)),
        payrollDeadline: new Date(Date.UTC(followingYear, followingMonth - 1, payrollDay)),
        openedBy: req.user.id,
        openedAt: new Date(),
      },
    });
    await auditService.record({ entityType: 'ExpenseCycle', entityId: created.id, action: 'OPENED', userId: req.user.id, role: 'ADMIN', newValue: created });
    res.status(201).json(created);
  })
);

router.post(
  '/:id/close',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const updated = await prisma.expenseCycle.update({ where: { id: req.params.id }, data: { status: 'CLOSED', closedBy: req.user.id, closedAt: new Date() } });
    await auditService.record({ entityType: 'ExpenseCycle', entityId: updated.id, action: 'CLOSED', userId: req.user.id, role: 'ADMIN' });
    res.json(updated);
  })
);

// Reopening a closed cycle requires Admin + a mandatory reason (spec section 14).
router.post(
  '/:id/reopen',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { reason } = req.body;
    if (!reason || !reason.trim()) throw ApiError.badRequest('A reason is mandatory to reopen a closed cycle.');
    const updated = await prisma.expenseCycle.update({ where: { id: req.params.id }, data: { status: 'OPEN', reopenReason: reason } });
    await auditService.record({ entityType: 'ExpenseCycle', entityId: updated.id, action: 'REOPENED', userId: req.user.id, role: 'ADMIN', reason });
    res.json(updated);
  })
);

router.put(
  '/:id/status',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { status } = req.body;
    const updated = await prisma.expenseCycle.update({ where: { id: req.params.id }, data: { status } });
    await auditService.record({ entityType: 'ExpenseCycle', entityId: updated.id, action: 'STATUS_CHANGED', userId: req.user.id, role: 'ADMIN', newValue: { status } });
    res.json(updated);
  })
);

module.exports = router;

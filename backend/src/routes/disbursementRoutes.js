const express = require('express');
const path = require('path');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const notificationService = require('../services/notificationService');
const excelExportService = require('../services/excelExportService');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get(
  '/',
  requireRole('HRBP_PAYROLL', 'ADMIN', 'CENTRAL_TEAM', 'MANAGEMENT'),
  asyncHandler(async (req, res) => {
    res.json(await prisma.generatedFile.findMany({ where: { fileType: 'DISBURSEMENT' }, orderBy: { generatedAt: 'desc' }, include: { cycle: true } }));
  })
);

router.post(
  '/generate/:cycleId',
  requireRole('HRBP_PAYROLL', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const file = await excelExportService.generateDisbursementFile(req.params.cycleId, req.user.id);
    await auditService.record({ entityType: 'GeneratedFile', entityId: file.id, action: 'DISBURSEMENT_FILE_GENERATED', userId: req.user.id, role: 'HRBP_PAYROLL', newValue: file });
    res.status(201).json(file);
  })
);

router.get(
  '/:id/download',
  requireRole('HRBP_PAYROLL', 'ADMIN', 'CENTRAL_TEAM', 'MANAGEMENT'),
  asyncHandler(async (req, res) => {
    const file = await prisma.generatedFile.findUnique({ where: { id: req.params.id } });
    if (!file) throw ApiError.notFound('File not found');
    res.download(path.resolve(file.storagePath), file.fileName);
  })
);

router.post(
  '/claims/:claimId/mark-paid',
  requireRole('HRBP_PAYROLL', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.claimId }, include: { employee: { include: { user: true } } } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (claim.status !== 'READY_FOR_DISBURSEMENT') throw ApiError.conflict('Claim is not ready for disbursement.');

    const updated = await prisma.expenseClaim.update({ where: { id: claim.id }, data: { status: 'PAID' } });
    await prisma.workflowAction.create({
      data: { claimId: claim.id, stage: 'HRBP', action: 'MARK_PAID', userId: req.user.id, role: 'HRBP_PAYROLL', fromStatus: 'READY_FOR_DISBURSEMENT', toStatus: 'PAID' },
    });
    await auditService.record({ entityType: 'ExpenseClaim', entityId: claim.id, action: 'MARKED_PAID', userId: req.user.id, role: 'HRBP_PAYROLL' });

    if (claim.employee.user) {
      await notificationService.notify({ userId: claim.employee.user.id, type: 'FINALIZED', title: 'Expense paid', message: `Claim ${claim.claimNumber} has been marked as paid.`, claimId: claim.id });
    }
    res.json(updated);
  })
);

module.exports = router;

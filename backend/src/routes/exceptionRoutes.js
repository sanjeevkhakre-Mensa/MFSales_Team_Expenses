const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);
router.use(requireRole('SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { category, severity, status, page = '1', pageSize = '25' } = req.query;
    const where = { AND: [category ? { category } : {}, severity ? { severity } : {}, status ? { status } : { status: { in: ['OPEN', 'REVIEWED'] } }] };
    const take = Math.min(100, Number(pageSize) || 25);
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const [rows, total] = await Promise.all([
      prisma.exception.findMany({ where, include: { claim: { include: { employee: true } } }, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.exception.count({ where }),
    ]);
    res.json({ rows, total, page: Number(page), pageSize: take });
  })
);

router.put(
  '/:id/resolve',
  asyncHandler(async (req, res) => {
    const { resolutionRemarks, status } = req.body;
    if (!resolutionRemarks || !resolutionRemarks.trim()) throw ApiError.badRequest('Resolution remarks are mandatory.');
    const updated = await prisma.exception.update({
      where: { id: req.params.id },
      data: { status: status || 'RESOLVED', resolvedBy: req.user.id, resolvedAt: new Date(), resolutionRemarks },
    });
    await auditService.record({ entityType: 'Exception', entityId: updated.id, action: 'RESOLVED', userId: req.user.id, role: req.user.roles[0], newValue: updated });
    res.json(updated);
  })
);

module.exports = router;

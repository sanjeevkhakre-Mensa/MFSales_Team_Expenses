const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const STAFF_ROLES = ['ADMIN', 'SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT'];

// Open to any authenticated user (not just STAFF_ROLES): designation codes/labels aren't
// sensitive, and a Sales User's own claim form needs this list too (e.g. to preview policy
// rates for their designation) without being able to see other employees' actual records.
router.get(
  '/designations',
  asyncHandler(async (req, res) => {
    res.json(await prisma.designation.findMany({ orderBy: { level: 'asc' } }));
  })
);

// New designations (e.g. RSM, NSM holding their own travel claims, not just reviewing
// others') are admin-managed data, not a code change — every existing rule (policy engine,
// validation, claim submission) already reads designations generically by id/code, so a
// newly created one works everywhere immediately. Its Policy Master rate cells start
// unconfigured until an Admin sets them (never guessed) — see spec §22/§76.
router.post(
  '/designations',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { code, label, level } = req.body;
    if (!code || !label) throw ApiError.badRequest('code and label are required.');
    const created = await prisma.designation.create({
      data: { code: code.trim().toUpperCase(), normalizedCode: code.trim().toUpperCase(), label: label.trim(), level: level ?? 0 },
    });
    await auditService.record({ entityType: 'Designation', entityId: created.id, action: 'CREATED', userId: req.user.id, role: 'ADMIN', newValue: created });
    res.status(201).json(created);
  })
);

router.put(
  '/designations/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const before = await prisma.designation.findUnique({ where: { id: req.params.id } });
    if (!before) throw ApiError.notFound('Designation not found');
    const { label, level, status } = req.body;
    const updated = await prisma.designation.update({ where: { id: req.params.id }, data: { label, level, status } });
    await auditService.record({ entityType: 'Designation', entityId: updated.id, action: 'UPDATED', userId: req.user.id, role: 'ADMIN', oldValue: before, newValue: updated });
    res.json(updated);
  })
);

router.get(
  '/',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const { search, status, designationCode, page = '1', pageSize = '25' } = req.query;
    const where = {
      AND: [
        status ? { status } : {},
        search
          ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { employeeCode: { contains: search, mode: 'insensitive' } }] }
          : {},
        // Used by the approver-picker dropdowns (Level 1/2/3 Approver) to list only
        // employees who actually hold a reviewer-tier designation, regardless of what page
        // or search filter the main Employee Master table happens to be showing.
        designationCode ? { designation: { code: { in: designationCode.split(',').map((c) => c.trim()) } } } : {},
      ],
    };
    const take = Math.min(100, Number(pageSize) || 25);
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;

    const [rows, total] = await Promise.all([
      prisma.employee.findMany({
        where,
        include: { designation: true, baseCity: true, sm: true, rsm: true, nsm: true },
        orderBy: { name: 'asc' },
        skip,
        take,
      }),
      prisma.employee.count({ where }),
    ]);
    res.json({ rows, total, page: Number(page), pageSize: take });
  })
);

router.get(
  '/:id',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const emp = await prisma.employee.findUnique({
      where: { id: req.params.id },
      include: { designation: true, baseCity: true, sm: true, rsm: true },
    });
    if (!emp) throw ApiError.notFound('Employee not found');
    res.json(emp);
  })
);

router.post(
  '/',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { employeeCode, name, phone, designationId, smId, rsmId, nsmId, baseCityId, state, territory, joiningDate } = req.body;
    if (!employeeCode || !name || !designationId || !baseCityId) {
      throw ApiError.badRequest('employeeCode, name, designationId, baseCityId are required.');
    }
    const created = await prisma.employee.create({
      data: { employeeCode, name, phone: phone || null, designationId, smId: smId || null, rsmId: rsmId || null, nsmId: nsmId || null, baseCityId, state, territory, joiningDate: joiningDate ? new Date(joiningDate) : null, createdBy: req.user.id },
    });
    await auditService.record({ entityType: 'Employee', entityId: created.id, action: 'CREATED', userId: req.user.id, role: 'ADMIN', newValue: created });
    res.status(201).json(created);
  })
);

router.put(
  '/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const before = await prisma.employee.findUnique({ where: { id: req.params.id } });
    if (!before) throw ApiError.notFound('Employee not found');
    const { name, phone, designationId, smId, rsmId, nsmId, baseCityId, state, territory, status, joiningDate } = req.body;
    const updated = await prisma.employee.update({
      where: { id: req.params.id },
      data: { name, phone, designationId, smId, rsmId, nsmId, baseCityId, state, territory, status, joiningDate: joiningDate ? new Date(joiningDate) : undefined, updatedBy: req.user.id },
    });
    await auditService.record({ entityType: 'Employee', entityId: updated.id, action: 'UPDATED', userId: req.user.id, role: 'ADMIN', oldValue: before, newValue: updated });
    res.json(updated);
  })
);

// Soft delete only — financial/employee history is never hard-deleted (spec section 11).
router.delete(
  '/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const updated = await prisma.employee.update({ where: { id: req.params.id }, data: { status: 'INACTIVE', effectiveTo: new Date(), updatedBy: req.user.id } });
    await auditService.record({ entityType: 'Employee', entityId: updated.id, action: 'SOFT_DELETED', userId: req.user.id, role: 'ADMIN' });
    res.json(updated);
  })
);

module.exports = router;

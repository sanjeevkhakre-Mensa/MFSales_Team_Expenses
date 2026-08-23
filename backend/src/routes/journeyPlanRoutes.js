const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const STAFF_ROLES = ['ADMIN', 'SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'MANAGEMENT'];

function canViewEmployee(req, employeeId) {
  return req.user.employeeId === employeeId || req.user.roles.some((r) => STAFF_ROLES.includes(r));
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { employeeId, cycleId } = req.query;
    const targetEmployeeId = employeeId || req.user.employeeId;
    if (!targetEmployeeId) throw ApiError.badRequest('employeeId is required.');
    if (!canViewEmployee(req, targetEmployeeId)) throw ApiError.forbidden();

    const plans = await prisma.journeyPlan.findMany({
      where: { employeeId: targetEmployeeId, cycleId: cycleId || undefined },
      include: { plannedCity: true },
      orderBy: { plannedDate: 'asc' },
    });
    res.json(plans);
  })
);

// Employees plan their own upcoming travel; Admin/SM/RSM can plan on behalf of a report.
// This is the PLANNED half of spec §42's "Planned Journey vs Actual Journey" — the
// ACTUAL half is just each submitted ExpenseItem, compared in the validation engine.
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { employeeId, cycleId, plannedDate, plannedCityId, businessPurpose } = req.body;
    const targetEmployeeId = req.user.roles.includes('SALES_USER') ? req.user.employeeId : employeeId || req.user.employeeId;
    if (!targetEmployeeId || !cycleId || !plannedDate || !plannedCityId) {
      throw ApiError.badRequest('employeeId, cycleId, plannedDate and plannedCityId are required.');
    }
    if (!canViewEmployee(req, targetEmployeeId)) throw ApiError.forbidden();

    const created = await prisma.journeyPlan.create({
      data: { employeeId: targetEmployeeId, cycleId, plannedDate: new Date(plannedDate), plannedCityId, businessPurpose, createdBy: req.user.id },
    });
    await auditService.record({ entityType: 'JourneyPlan', entityId: created.id, action: 'CREATED', userId: req.user.id, role: req.user.roles[0], newValue: created });
    res.status(201).json(created);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const plan = await prisma.journeyPlan.findUnique({ where: { id: req.params.id } });
    if (!plan) throw ApiError.notFound('Journey plan entry not found');
    if (!canViewEmployee(req, plan.employeeId)) throw ApiError.forbidden();
    await prisma.journeyPlan.delete({ where: { id: req.params.id } });
    await auditService.record({ entityType: 'JourneyPlan', entityId: plan.id, action: 'DELETED', userId: req.user.id, role: req.user.roles[0] });
    res.status(204).send();
  })
);

module.exports = router;

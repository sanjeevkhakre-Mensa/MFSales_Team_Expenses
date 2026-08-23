const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const workflowService = require('../services/workflowService');
const validationEngine = require('../rules/validationEngine');
const prisma = require('../utils/prisma');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const VALID_STAGES = ['SM', 'RSM', 'NSM', 'CENTRAL'];
function assertStage(stage) {
  if (!VALID_STAGES.includes(stage)) throw ApiError.badRequest(`Invalid stage: ${stage}`);
}

router.post(
  '/:id/:stage/deduct',
  requireRole('SM', 'RSM', 'NSM', 'CENTRAL_TEAM', 'ADMIN'),
  asyncHandler(async (req, res) => {
    assertStage(req.params.stage);
    const { amount, category, reason, remarks, itemId } = req.body;
    const deduction = await workflowService.deductAtStage(req.params.id, req.params.stage, req.user, { amount: Number(amount), category, reason, remarks, itemId });
    res.status(201).json(deduction);
  })
);

router.post(
  '/:id/:stage/approve',
  requireRole('SM', 'RSM', 'NSM', 'CENTRAL_TEAM', 'ADMIN'),
  asyncHandler(async (req, res) => {
    assertStage(req.params.stage);
    const updated = await workflowService.approveStage(req.params.id, req.params.stage, req.user, req.body);
    res.json(updated);
  })
);

router.post(
  '/:id/:stage/send-back',
  requireRole('SM', 'RSM', 'NSM', 'CENTRAL_TEAM', 'ADMIN'),
  asyncHandler(async (req, res) => {
    assertStage(req.params.stage);
    const updated = await workflowService.sendBack(req.params.id, req.params.stage, req.user, req.body);
    res.json(updated);
  })
);

router.post(
  '/:id/:stage/reject',
  requireRole('SM', 'RSM', 'NSM', 'CENTRAL_TEAM', 'ADMIN'),
  asyncHandler(async (req, res) => {
    assertStage(req.params.stage);
    const updated = await workflowService.rejectClaim(req.params.id, req.params.stage, req.user, req.body);
    res.json(updated);
  })
);

// Central Team must be able to re-run the full validation engine independently rather than
// trusting earlier sign-offs (spec sections 8/51) — anyone downstream of SM can trigger it.
router.post(
  '/:id/revalidate',
  requireRole('CENTRAL_TEAM', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) throw ApiError.notFound('Claim not found');
    const result = await validationEngine.runValidation(claim.id);
    res.json(result);
  })
);

module.exports = router;

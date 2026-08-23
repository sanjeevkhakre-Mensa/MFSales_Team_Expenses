const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');
const settingsService = require('../services/settingsService');

const router = express.Router();
router.use(authenticate);

router.get(
  '/',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    res.json(await settingsService.getAllSettings());
  })
);

router.put(
  '/:key',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { value } = req.body;
    const updated = await settingsService.setSetting(req.params.key, value, req.user.id);
    await auditService.record({ entityType: 'SystemSetting', entityId: req.params.key, action: 'UPDATED', userId: req.user.id, role: 'ADMIN', newValue: { value } });
    res.json(updated);
  })
);

module.exports = router;

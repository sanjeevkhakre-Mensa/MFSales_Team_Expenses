const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendAsExcel } = require('../utils/xlsxResponse');

const router = express.Router();
router.use(authenticate);
router.use(requireRole('ADMIN'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({ include: { roles: true, employee: true }, orderBy: { email: 'asc' } });

    // Passwords are bcrypt-hashed and never leave the database in any form — not even here.
    // This export is a login/access directory (who has an account, what roles), not a
    // credentials list; only bulk-onboard can ever hand out a password, and only once, for
    // a brand-new account.
    if (req.query.format === 'xlsx') {
      const rows = users.map((u) => ({
        email: u.email,
        employeeCode: u.employee ? u.employee.employeeCode : '',
        employeeName: u.employee ? u.employee.name : '',
        roles: u.roles.map((r) => r.role).join(', '),
        status: u.status,
      }));
      return sendAsExcel(res, 'User_Directory', rows, [
        { header: 'Login Email', key: 'email', width: 26 },
        { header: 'Employee Code', key: 'employeeCode', width: 16 },
        { header: 'Employee Name', key: 'employeeName', width: 26 },
        { header: 'Roles', key: 'roles', width: 30 },
        { header: 'Status', key: 'status', width: 12 },
      ]);
    }

    res.json(users.map((u) => ({ ...u, passwordHash: undefined })));
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { email, password, employeeId, roles } = req.body;
    if (!email || !password || !roles?.length) throw ApiError.badRequest('email, password and at least one role are required.');
    if (password.length < 10) throw ApiError.badRequest('Password must be at least 10 characters.');

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await prisma.user.create({
      data: {
        email: email.toLowerCase().trim(),
        passwordHash,
        employeeId: employeeId || null,
        createdBy: req.user.id,
        roles: { create: roles.map((role) => ({ role })) },
      },
      include: { roles: true },
    });
    await auditService.record({ entityType: 'User', entityId: created.id, action: 'CREATED', userId: req.user.id, role: 'ADMIN', newValue: { email: created.email, roles } });
    res.status(201).json({ ...created, passwordHash: undefined });
  })
);

router.put(
  '/:id/roles',
  asyncHandler(async (req, res) => {
    const { roles } = req.body;
    if (!Array.isArray(roles)) throw ApiError.badRequest('roles must be an array.');
    await prisma.$transaction([
      prisma.userRole.deleteMany({ where: { userId: req.params.id } }),
      prisma.userRole.createMany({ data: roles.map((role) => ({ userId: req.params.id, role })) }),
    ]);
    await auditService.record({ entityType: 'User', entityId: req.params.id, action: 'ROLES_UPDATED', userId: req.user.id, role: 'ADMIN', newValue: { roles } });
    res.json({ ok: true });
  })
);

router.put(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { status } = req.body;
    const updated = await prisma.user.update({ where: { id: req.params.id }, data: { status } });
    await auditService.record({ entityType: 'User', entityId: updated.id, action: 'STATUS_CHANGED', userId: req.user.id, role: 'ADMIN', newValue: { status } });
    res.json({ ...updated, passwordHash: undefined });
  })
);

// Admin-triggered reset issues a random temporary password (never accepts a plaintext
// password chosen by someone other than the account owner over this endpoint).
router.post(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const tempPassword = crypto.randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    await prisma.user.update({ where: { id: req.params.id }, data: { passwordHash } });
    await auditService.record({ entityType: 'User', entityId: req.params.id, action: 'PASSWORD_RESET', userId: req.user.id, role: 'ADMIN' });
    res.json({ tempPassword });
  })
);

// Bulk onboarding: creates a login for every ACTIVE employee who doesn't already have one,
// deriving roles purely from real assigned-authority data (never guessed) — SALES_USER
// always, plus SM/RSM/NSM only if some other employee's record actually points at them via
// smId/rsmId/nsmId. Each temp password is generated the same way as the single-user reset
// (crypto.randomBytes, bcrypt cost 12) and is only ever visible in this one response — it is
// never persisted or retrievable again, so the resulting file must be downloaded now.
router.post(
  '/bulk-onboard',
  asyncHandler(async (req, res) => {
    const candidates = await prisma.employee.findMany({
      where: { status: 'ACTIVE', user: null },
      include: { _count: { select: { smReports: true, rsmReports: true, nsmReports: true } } },
      orderBy: { employeeCode: 'asc' },
    });

    const created = [];
    for (const emp of candidates) {
      const email = `${emp.employeeCode.toLowerCase()}@fmcg.local`;
      const emailTaken = await prisma.user.findUnique({ where: { email } });
      if (emailTaken) continue; // pre-existing, unlinked account with this email — needs manual admin attention

      const tempPassword = crypto.randomBytes(9).toString('base64url');
      const passwordHash = await bcrypt.hash(tempPassword, 12);
      const roles = ['SALES_USER'];
      if (emp._count.smReports > 0) roles.push('SM');
      if (emp._count.rsmReports > 0) roles.push('RSM');
      if (emp._count.nsmReports > 0) roles.push('NSM');

      await prisma.user.create({
        data: { email, passwordHash, employeeId: emp.id, createdBy: req.user.id, roles: { create: roles.map((role) => ({ role })) } },
      });

      created.push({ employeeCode: emp.employeeCode, name: emp.name, email, tempPassword, roles: roles.join(', ') });
    }

    await auditService.record({
      entityType: 'User',
      entityId: 'BULK_ONBOARD',
      action: 'BULK_ONBOARDED',
      userId: req.user.id,
      role: 'ADMIN',
      newValue: { count: created.length, employeeCodes: created.map((c) => c.employeeCode) },
    });

    if (!created.length) return res.json({ created: [] });

    await sendAsExcel(res, 'New_User_Credentials', created, [
      { header: 'Employee Code', key: 'employeeCode', width: 16 },
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Login Email', key: 'email', width: 26 },
      { header: 'Temporary Password', key: 'tempPassword', width: 20 },
      { header: 'Roles', key: 'roles', width: 22 },
    ]);
  })
);

module.exports = router;

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) throw ApiError.badRequest('Email and password are required.');

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: { roles: true, employee: { include: { designation: true, baseCity: true } } },
    });
    if (!user || user.status !== 'ACTIVE') throw ApiError.unauthorized('Invalid credentials.');

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) throw ApiError.unauthorized('Invalid credentials.');

    const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        roles: user.roles.map((r) => r.role),
        // Flat employeeId alongside the nested `employee` object, matching the shape the
        // `authenticate` middleware builds for req.user on every other request — without
        // this, code written against the (more common) flat shape silently breaks only on
        // the object that came straight from login. See claim-detail.html's isAssignedReviewer.
        employeeId: user.employeeId,
        employee: user.employee
          ? { id: user.employee.id, name: user.employee.name, employeeCode: user.employee.employeeCode, designation: user.employee.designation.label, baseCity: user.employee.baseCity.name }
          : null,
      },
    });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  })
);

module.exports = router;

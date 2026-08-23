const jwt = require('jsonwebtoken');
const prisma = require('../utils/prisma');
const ApiError = require('../utils/ApiError');

// Verifies the JWT, re-loads the user + roles from the DB (never trusts claims alone
// for authorization decisions — a role revoked mid-session must take effect immediately),
// and attaches { id, email, employeeId, roles } to req.user.
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw ApiError.unauthorized('Missing bearer token');

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { roles: true, employee: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw ApiError.unauthorized('Account inactive or not found');
    }

    req.user = {
      id: user.id,
      email: user.email,
      employeeId: user.employeeId,
      employee: user.employee,
      roles: user.roles.map((r) => r.role),
    };
    next();
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    return next(ApiError.unauthorized('Invalid or expired token'));
  }
}

// Backend-enforced RBAC. Every sensitive route must list the roles allowed to call it —
// hiding a button on the frontend is never sufficient on its own.
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    const has = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!has) return next(ApiError.forbidden(`Requires one of roles: ${allowedRoles.join(', ')}`));
    next();
  };
}

module.exports = { authenticate, requireRole };

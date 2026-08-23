const prisma = require('../utils/prisma');

// Every state change in the system must be traceable to WHO / WHEN / WHAT / WHY.
// AuditLog rows are never updated or deleted (see docs/DATA_INTEGRITY.md).
async function record({ entityType, entityId, action, userId = null, role = null, oldValue = null, newValue = null, reason = null, remarks = null }) {
  return prisma.auditLog.create({
    data: {
      entityType,
      entityId,
      action,
      userId,
      role,
      oldValue: oldValue !== null ? JSON.stringify(oldValue) : null,
      newValue: newValue !== null ? JSON.stringify(newValue) : null,
      reason,
      remarks,
    },
  });
}

async function timelineForClaim(claimId) {
  const logs = await prisma.auditLog.findMany({
    where: { entityType: 'ExpenseClaim', entityId: claimId },
    orderBy: { createdAt: 'asc' },
    include: { user: { select: { email: true } } },
  });
  return logs.map((l) => ({
    ...l,
    oldValue: l.oldValue ? JSON.parse(l.oldValue) : null,
    newValue: l.newValue ? JSON.parse(l.newValue) : null,
  }));
}

module.exports = { record, timelineForClaim };

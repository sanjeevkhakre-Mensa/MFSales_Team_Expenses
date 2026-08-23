const prisma = require('../utils/prisma');

// All admin-configurable numeric/business parameters live in SystemSetting so nothing
// policy-related is hard-coded into the application. Keys are seeded in prisma/seed.js;
// admins change values through the System Settings module, never through a code deploy.
const KEYS = {
  ADMIN_PLANNING_DAYS: 'ADMIN_PLANNING_DAYS',
  MIN_TC_PER_DAY: 'MIN_TC_PER_DAY',
  DISTANCE_TOLERANCE_PERCENT: 'DISTANCE_TOLERANCE_PERCENT',
  LOCAL_TERRITORY_RADIUS_KM: 'LOCAL_TERRITORY_RADIUS_KM',
  SUBMISSION_DAY_OF_MONTH: 'SUBMISSION_DAY_OF_MONTH',
  SM_REVIEW_DAY_OF_MONTH: 'SM_REVIEW_DAY_OF_MONTH',
  COMPLIANCE_DAY_OF_MONTH: 'COMPLIANCE_DAY_OF_MONTH',
  PAYROLL_DAY_OF_MONTH: 'PAYROLL_DAY_OF_MONTH',
  CLAIM_NUMBER_PREFIX: 'CLAIM_NUMBER_PREFIX',
};

async function getSetting(key, fallback = null) {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return row ? row.value : fallback;
}

async function getNumberSetting(key, fallback = null) {
  const value = await getSetting(key, null);
  if (value === null) return fallback;
  const n = Number(value);
  return Number.isNaN(n) ? fallback : n;
}

async function setSetting(key, value, updatedBy) {
  return prisma.systemSetting.upsert({
    where: { key },
    update: { value: String(value), updatedBy },
    create: { key, value: String(value), updatedBy },
  });
}

async function getAllSettings() {
  return prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
}

module.exports = { KEYS, getSetting, getNumberSetting, setSetting, getAllSettings };

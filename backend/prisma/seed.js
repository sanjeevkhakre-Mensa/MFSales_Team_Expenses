/* eslint-disable no-console */
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const claimNumberService = require('../src/services/claimNumberService');
const { TIER_A, TIER_B } = require('../src/utils/cityTiers');

const prisma = new PrismaClient();

// SO/ASE/BDE/ASM are the designations with explicit rates in the policy (§22-23). SR and
// SR_SO were originally seeded as separate designations but turned out to be pure
// duplicates of SO — identical rates at every tier, and zero real employees ever used
// them — so they were merged into SO (see the one-time merge that ran against the live DB)
// and are not seeded here to avoid recreating them on a fresh environment.
// RSM and NSM are added so those levels can submit their OWN travel claims through this
// app rather than only reviewing others' (a workflow ROLE like RSM/SM is a separate
// concept from a Designation — the same person can hold the RSM role for approvals and
// the RSM designation for their own claim). Their policy rates are intentionally left
// unconfigured below — never guessed — until Admin sets them in Policy Master.
const DESIGNATIONS = [
  { code: 'SO', label: 'SO', level: 2 },
  { code: 'ASE', label: 'ASE', level: 4 },
  { code: 'BDE', label: 'BDE', level: 4 },
  { code: 'ASM', label: 'ASM', level: 5 },
  { code: 'RSM', label: 'RSM', level: 6 },
  { code: 'NSM', label: 'NSM', level: 7 },
];

// Local (section 22) and Outstation (section 23) rates. Tier 3 ASM, and RSM/NSM at every
// tier, are deliberately left unconfigured (null) — the spec forbids assuming a rate that
// was never specified (section 22/76), and RSM/NSM rates were never given at all.
const LOCAL_RATES = {
  TIER_1: { SO: 350, ASE: 450, BDE: 450, ASM: 500, RSM: null, NSM: null },
  TIER_2: { SO: 300, ASE: 400, BDE: 400, ASM: 450, RSM: null, NSM: null },
  TIER_3: { SO: 250, ASE: 350, BDE: 350, ASM: null, RSM: null, NSM: null },
};
const OUTSTATION_RATES = { SO: 600, ASE: 800, BDE: 800, ASM: 1000, RSM: null, NSM: null };

function normalizeCityName(raw) {
  return raw.trim().replace(/\s+/g, ' ');
}
function normKey(raw) {
  return normalizeCityName(raw).toLowerCase();
}

async function ensureCity(name, tier) {
  const clean = normalizeCityName(name);
  const key = normKey(clean);
  return prisma.city.upsert({
    where: { normalizedName: key },
    update: {},
    create: { name: clean, normalizedName: key, tier },
  });
}

async function seedDesignations() {
  const map = {};
  for (const d of DESIGNATIONS) {
    map[d.code] = await prisma.designation.upsert({ where: { code: d.code }, update: {}, create: { code: d.code, normalizedCode: d.code, label: d.label, level: d.level } });
  }
  return map;
}

async function seedCities(claimsData) {
  const cityMap = {};
  for (const name of TIER_A) cityMap[normKey(name)] = await ensureCity(name, 'TIER_1');
  for (const name of TIER_B) cityMap[normKey(name)] = await ensureCity(name, 'TIER_2');

  const extraNames = new Set();
  for (const emp of claimsData) {
    extraNames.add(emp.baseCity);
    for (const item of emp.items) {
      if (item.fromCity) extraNames.add(item.fromCity);
      if (item.toCity) extraNames.add(item.toCity);
    }
  }
  for (const name of extraNames) {
    if (!name) continue;
    const key = normKey(name);
    if (!cityMap[key]) cityMap[key] = await ensureCity(name, 'TIER_3');
  }
  return cityMap;
}

async function seedSettings() {
  const defaults = {
    ADMIN_PLANNING_DAYS: '2',
    MIN_TC_PER_DAY: '30',
    DISTANCE_TOLERANCE_PERCENT: '10',
    SUBMISSION_DAY_OF_MONTH: '8',
    SM_REVIEW_DAY_OF_MONTH: '12',
    COMPLIANCE_DAY_OF_MONTH: '13',
    PAYROLL_DAY_OF_MONTH: '15',
    CLAIM_NUMBER_PREFIX: 'EXP',
  };
  for (const [key, value] of Object.entries(defaults)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value, description: 'Seeded default — adjust via Admin > System Settings.' } });
  }
}

async function seedPolicy(designationMap) {
  const version = await prisma.policyVersion.upsert({
    where: { versionLabel: 'POLICY-2026-V1' },
    update: {},
    create: { versionLabel: 'POLICY-2026-V1', effectiveFrom: new Date('2026-01-01'), status: 'ACTIVE', createdBy: 'seed', approvedBy: 'seed' },
  });

  for (const [tier, rates] of Object.entries(LOCAL_RATES)) {
    for (const [code, rate] of Object.entries(rates)) {
      await prisma.policyRate.upsert({
        where: { policyVersionId_designationId_tier_travelType_visitType: { policyVersionId: version.id, designationId: designationMap[code].id, tier, travelType: 'LOCAL', visitType: 'NA' } },
        update: {},
        create: { policyVersionId: version.id, designationId: designationMap[code].id, tier, travelType: 'LOCAL', visitType: 'NA', rate, configured: rate !== null },
      });
    }
  }

  for (const [code, rate] of Object.entries(OUTSTATION_RATES)) {
    for (const visitType of ['DAY_VISIT', 'OVERNIGHT']) {
      for (const tier of ['TIER_1', 'TIER_2', 'TIER_3']) {
        await prisma.policyRate.upsert({
          where: { policyVersionId_designationId_tier_travelType_visitType: { policyVersionId: version.id, designationId: designationMap[code].id, tier, travelType: 'OUTSTATION', visitType } },
          update: {},
          create: { policyVersionId: version.id, designationId: designationMap[code].id, tier, travelType: 'OUTSTATION', visitType, rate, configured: rate !== null },
        });
      }
    }
  }

  return version;
}

async function seedUsers(designationMap, cityMap) {
  const password = await bcrypt.hash('Passw0rd!123', 12);

  // These 5 are bare pool-role logins with no employee/city dependency at all, so they're
  // always created — a fresh clone with no real/sample data yet can still log in as Admin.
  const accounts = [
    { email: 'admin@fmcg.local', roles: ['ADMIN'] },
    { email: 'final.approver@fmcg.local', roles: ['FINAL_APPROVER'] },
    { email: 'central.team@fmcg.local', roles: ['CENTRAL_TEAM'] },
    { email: 'hrbp@fmcg.local', roles: ['HRBP_PAYROLL'] },
    { email: 'management@fmcg.local', roles: ['MANAGEMENT'] },
  ];

  // Demo reviewer hierarchy — the source data has no org chart, so these are explicitly
  // labeled placeholders an Admin should replace via Employee Master before go-live.
  // Designation reflects the level that typically holds the SM/RSM review role — but the
  // review ROLE (UserRole) and the employee's own DESIGNATION are separate concepts, so
  // this same person can also submit their own travel claims as an RSM-designation employee.
  // Only created when a city exists to assign them to (i.e. real/sample data was seeded).
  let smEmployee = null;
  let rsmEmployee = null;
  if (cityMap && Object.keys(cityMap).length) {
    const demoCity = Object.values(cityMap)[0];
    smEmployee = await prisma.employee.upsert({
      where: { employeeCode: 'DEMO-SM-001' },
      update: {},
      create: { employeeCode: 'DEMO-SM-001', name: '[DEMO] SM — replace with real hierarchy', designationId: designationMap.ASM.id, baseCityId: demoCity.id },
    });
    rsmEmployee = await prisma.employee.upsert({
      where: { employeeCode: 'DEMO-RSM-001' },
      update: {},
      create: { employeeCode: 'DEMO-RSM-001', name: '[DEMO] RSM — replace with real hierarchy', designationId: designationMap.RSM.id, baseCityId: demoCity.id },
    });
    accounts.push(
      { email: 'sm.demo@fmcg.local', roles: ['SM'], employeeId: smEmployee.id },
      { email: 'rsm.demo@fmcg.local', roles: ['RSM'], employeeId: rsmEmployee.id },
    );
  }

  for (const acc of accounts) {
    const user = await prisma.user.upsert({
      where: { email: acc.email },
      update: {},
      create: { email: acc.email, passwordHash: password, employeeId: acc.employeeId || null },
    });
    for (const role of acc.roles) {
      await prisma.userRole.upsert({ where: { userId_role: { userId: user.id, role } }, update: {}, create: { userId: user.id, role } });
    }
  }

  return { smEmployee, rsmEmployee, password };
}

const DAY_TYPE_MAP = { 'Work Day': 'WORK_DAY', 'Weekly Off': 'WEEKLY_OFF', 'Leave': 'LEAVE', 'Holiday': 'HOLIDAY' };
const TRAVEL_TYPE_MAP = { Local: 'LOCAL', Outstation: 'OUTSTATION' };

async function seedEmployeesAndClaims(claimsData, designationMap, cityMap, smEmployee, rsmEmployee, password) {
  const cycle = await prisma.expenseCycle.upsert({
    where: { label: 'July 2026' },
    update: {},
    create: {
      label: 'July 2026',
      year: 2026,
      month: 7,
      status: 'OPEN',
      submissionDeadline: new Date('2026-08-08'),
      smReviewDeadline: new Date('2026-08-12'),
      complianceDeadline: new Date('2026-08-13'),
      payrollDeadline: new Date('2026-08-15'),
      openedBy: 'seed',
      openedAt: new Date('2026-07-01'),
    },
  });

  for (const emp of claimsData) {
    const designation = designationMap[emp.designation === 'SO' ? 'SO' : emp.designation];
    const baseCity = cityMap[normKey(emp.baseCity)];

    const employee = await prisma.employee.upsert({
      where: { employeeCode: emp.employeeCode },
      update: {},
      create: {
        employeeCode: emp.employeeCode,
        name: emp.name.trim(),
        designationId: designation.id,
        baseCityId: baseCity.id,
        smId: smEmployee.id,
        rsmId: rsmEmployee.id,
        status: 'ACTIVE',
      },
    });

    const email = `${emp.employeeCode.toLowerCase()}@fmcg.local`;
    const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email, passwordHash: password, employeeId: employee.id } });
    await prisma.userRole.upsert({ where: { userId_role: { userId: user.id, role: 'SALES_USER' } }, update: {}, create: { userId: user.id, role: 'SALES_USER' } });

    const alreadySeeded = await prisma.expenseClaim.findFirst({ where: { employeeId: employee.id, cycleId: cycle.id } });
    if (alreadySeeded) continue;

    const claimNumber = await claimNumberService.nextClaimNumber(cycle);
    const claim = await prisma.expenseClaim.create({
      data: { claimNumber, employeeId: employee.id, cycleId: cycle.id, status: 'DRAFT', submissionDueDate: cycle.submissionDeadline },
    });

    const itemRows = [];
    for (const item of emp.items) {
      if (!item.date) continue;
      const dayType = DAY_TYPE_MAP[item.dayType] || 'WORK_DAY';
      const travelType = item.travelType ? TRAVEL_TYPE_MAP[item.travelType] || 'NONE' : 'NONE';
      const fromCity = item.fromCity ? cityMap[normKey(item.fromCity)] : null;
      const toCity = item.toCity ? cityMap[normKey(item.toCity)] : null;
      const claimedAllowance = Number(item.dailyAllowance || 0);
      const actualsAmount = Number(item.actuals || 0);

      itemRows.push({
        claimId: claim.id,
        date: new Date(item.date),
        dayType,
        travelType,
        fromCityId: fromCity ? fromCity.id : null,
        toCityId: toCity ? toCity.id : null,
        cityTierSnapshot: toCity ? toCity.tier : null,
        modeOfTransport: item.mode ? String(item.mode).trim() : null,
        tc: item.tc ?? null,
        claimedKm: item.distanceKm ?? null,
        perDiemEligible: item.perDiem === 'Yes',
        claimedAllowance,
        actualsAmount,
        totalDailyClaim: Number(item.total || claimedAllowance + actualsAmount),
        visitType: travelType === 'OUTSTATION' ? 'DAY_VISIT' : 'NA',
        bookingSource: 'NA',
      });
    }
    if (itemRows.length) await prisma.expenseItem.createMany({ data: itemRows });
  }

  return cycle;
}

async function main() {
  console.log('Seeding designations...');
  const designationMap = await seedDesignations();

  console.log('Seeding system settings...');
  await seedSettings();

  console.log('Seeding policy master...');
  await seedPolicy(designationMap);

  // seedData/employeeClaims.json is real employee/claim data, deliberately git-ignored
  // (see .gitignore) — it never ships with the repo, so a fresh clone must degrade
  // gracefully here rather than crash. Without it you get designations/settings/policy
  // only; supply your own file in the same shape (see seedCities/seedEmployeesAndClaims
  // below) for realistic city/employee/claim sample data, or populate those via the Admin
  // UI / a real org-data import instead.
  let claimsData = null;
  try {
    claimsData = JSON.parse(fs.readFileSync(path.join(__dirname, 'seedData/employeeClaims.json'), 'utf-8'));
  } catch (e) {
    console.log('seedData/employeeClaims.json not found — skipping city/employee/claim sample data (this file is git-ignored on purpose; see .gitignore).');
  }

  let cityMap = null;
  if (claimsData) {
    console.log('Seeding city master from spec tiers + real travel data...');
    cityMap = await seedCities(claimsData);
  }

  console.log('Seeding users (admin + pool roles, always; demo SM/RSM hierarchy only if sample data was seeded)...');
  const { smEmployee, rsmEmployee, password } = await seedUsers(designationMap, cityMap);

  if (claimsData) {
    console.log('Seeding employees and draft claims from source data...');
    await seedEmployeesAndClaims(claimsData, designationMap, cityMap, smEmployee, rsmEmployee, password);
  }

  console.log('Done. Default password for all seeded accounts: Passw0rd!123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

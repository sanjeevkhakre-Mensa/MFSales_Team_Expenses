const ExcelJS = require('exceljs');
const prisma = require('../utils/prisma');
const claimNumberService = require('./claimNumberService');
const auditService = require('./auditService');

// Bulk import (spec section 84) — reads the same "one sheet per employee, one row per
// travel day" workbook layout the field team already uses (see the sample at
// Desktop/test.xlsx), previews what would happen, and only writes to the database once an
// Admin explicitly commits. Unvalidated Excel data is NEVER inserted directly (spec 84/85) —
// every row is checked against Employee Master / City Master first, and unmatched rows are
// skipped with a reported reason rather than guessed.

const DAY_TYPE_MAP = { 'Work Day': 'WORK_DAY', 'Weekly Off': 'WEEKLY_OFF', Leave: 'LEAVE', Holiday: 'HOLIDAY', 'Admin Day': 'ADMIN_DAY' };
const TRAVEL_TYPE_MAP = { Local: 'LOCAL', Outstation: 'OUTSTATION' };

function cellText(cell) {
  const v = cell ? cell.value : null;
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && v.result !== undefined) return v.result; // formula cell
  return v;
}

function normKey(raw) {
  return String(raw).trim().replace(/\s+/g, ' ').toLowerCase();
}

// Parses the workbook into one record per sheet, matched against current masters.
// Never mutates the database — pure read + lookup.
async function parseWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const [designations, cities] = await Promise.all([prisma.designation.findMany(), prisma.city.findMany()]);
  const designationByCode = new Map(designations.map((d) => [d.code.toUpperCase(), d]));
  const cityByNormName = new Map(cities.map((c) => [c.normalizedName, c]));

  const sheetResults = [];

  for (const worksheet of workbook.worksheets) {
    const employeeName = cellText(worksheet.getCell('B2'));
    const monthOfClaim = cellText(worksheet.getCell('D2'));
    const employeeCode = cellText(worksheet.getCell('B3'));
    const designationRaw = cellText(worksheet.getCell('D3'));

    // Skip non-claim sheets (e.g. a "Status sheet" summary tab). A real claim sheet always
    // has a Month-of-Claim date in D2 — checking that (not just "is B2/B3 non-empty") avoids
    // misidentifying a differently-laid-out summary tab whose cells happen to contain text
    // in the same B2/B3 positions.
    if (!employeeCode || !employeeName || !(monthOfClaim instanceof Date)) continue;

    const errors = [];
    const employee = await prisma.employee.findUnique({ where: { employeeCode: String(employeeCode).trim() }, include: { designation: true } });
    if (!employee) errors.push(`Employee code "${employeeCode}" not found in Employee Master.`);

    const designation = designationRaw ? designationByCode.get(String(designationRaw).trim().toUpperCase()) : null;
    if (designationRaw && !designation) errors.push(`Designation "${designationRaw}" not recognized.`);

    const items = [];
    for (let r = 7; r <= worksheet.rowCount; r++) {
      const dateCell = worksheet.getCell(`B${r}`);
      const dateVal = cellText(dateCell);
      if (!dateVal) continue;
      if (!(dateVal instanceof Date)) continue; // stop at the totals/footer block

      const dayTypeRaw = cellText(worksheet.getCell(`C${r}`));
      const travelTypeRaw = cellText(worksheet.getCell(`D${r}`));
      const fromCityRaw = cellText(worksheet.getCell(`E${r}`));
      const toCityRaw = cellText(worksheet.getCell(`F${r}`));

      const rowErrors = [];
      let fromCity = null;
      let toCity = null;
      if (fromCityRaw) {
        fromCity = cityByNormName.get(normKey(fromCityRaw));
        if (!fromCity) rowErrors.push(`From-city "${fromCityRaw}" not mapped (row ${r}).`);
      }
      if (toCityRaw) {
        toCity = cityByNormName.get(normKey(toCityRaw));
        if (!toCity) rowErrors.push(`To-city "${toCityRaw}" not mapped (row ${r}).`);
      }

      items.push({
        row: r,
        date: dateVal,
        dayType: DAY_TYPE_MAP[dayTypeRaw] || 'WORK_DAY',
        travelType: travelTypeRaw ? TRAVEL_TYPE_MAP[travelTypeRaw] || 'NONE' : 'NONE',
        fromCityId: fromCity ? fromCity.id : null,
        toCityId: toCity ? toCity.id : null,
        cityTierSnapshot: toCity ? toCity.tier : null,
        modeOfTransport: cellText(worksheet.getCell(`H${r}`)) || null,
        tc: cellText(worksheet.getCell(`I${r}`)) ?? null,
        claimedKm: cellText(worksheet.getCell(`J${r}`)) ?? null,
        perDiemEligible: cellText(worksheet.getCell(`K${r}`)) === 'Yes',
        claimedAllowance: Number(cellText(worksheet.getCell(`L${r}`)) || 0),
        actualsAmount: Number(cellText(worksheet.getCell(`M${r}`)) || 0),
        totalDailyClaim: Number(cellText(worksheet.getCell(`N${r}`)) || 0),
        errors: rowErrors,
      });
    }

    if (!items.length) errors.push('No travel-day rows found (expected data starting row 7).');

    sheetResults.push({
      sheetName: worksheet.name,
      employeeName: String(employeeName).trim(),
      employeeCode: String(employeeCode).trim(),
      employeeId: employee ? employee.id : null,
      designationLabel: designation ? designation.label : designationRaw,
      itemCount: items.length,
      itemErrorCount: items.filter((i) => i.errors.length).length,
      errors,
      items,
      importable: errors.length === 0,
    });
  }

  return sheetResults;
}

// Commits only the sheets flagged `importable` with zero row errors. Creates a DRAFT claim
// per employee per cycle (never auto-submits — a human still reviews before it enters the
// workflow) and skips an employee who already has a claim for that cycle rather than
// silently duplicating or overwriting one.
async function commitImport(buffer, cycleId, userId) {
  const cycle = await prisma.expenseCycle.findUnique({ where: { id: cycleId } });
  if (!cycle) throw new Error('Cycle not found');

  const parsed = await parseWorkbook(buffer);
  const results = [];

  for (const sheet of parsed) {
    if (!sheet.importable || sheet.itemErrorCount > 0) {
      results.push({ ...sheet, imported: false, skipReason: 'Validation errors present.' });
      continue;
    }

    const existing = await prisma.expenseClaim.findFirst({ where: { employeeId: sheet.employeeId, cycleId, status: { not: 'CANCELLED' } } });
    if (existing) {
      results.push({ ...sheet, imported: false, skipReason: `Employee already has claim ${existing.claimNumber} for this cycle.` });
      continue;
    }

    // Increment the per-cycle sequence and create the claim in one transaction — see the
    // matching comment in claimRoutes.js for why this must not be two separate calls.
    const claim = await prisma.$transaction(async (tx) => {
      const claimNumber = await claimNumberService.nextClaimNumber(cycle, tx);
      return tx.expenseClaim.create({
        data: { claimNumber, employeeId: sheet.employeeId, cycleId, status: 'DRAFT', submissionDueDate: cycle.submissionDeadline, createdBy: userId },
      });
    });

    await prisma.expenseItem.createMany({
      data: sheet.items.map((i) => ({
        claimId: claim.id,
        date: i.date,
        dayType: i.dayType,
        travelType: i.travelType,
        fromCityId: i.fromCityId,
        toCityId: i.toCityId,
        cityTierSnapshot: i.cityTierSnapshot,
        modeOfTransport: i.modeOfTransport,
        tc: i.tc,
        claimedKm: i.claimedKm,
        perDiemEligible: i.perDiemEligible,
        claimedAllowance: i.claimedAllowance,
        actualsAmount: i.actualsAmount,
        totalDailyClaim: i.totalDailyClaim,
      })),
    });

    await auditService.record({
      entityType: 'ExpenseClaim',
      entityId: claim.id,
      action: 'IMPORTED_FROM_EXCEL',
      userId,
      role: 'ADMIN',
      newValue: { sheetName: sheet.sheetName, itemCount: sheet.items.length, claimNumber },
    });

    results.push({ ...sheet, imported: true, claimId: claim.id, claimNumber });
  }

  return results;
}

// The older-expenses download: an actual workbook in the exact layout parseWorkbook()
// expects, pre-filled with the requesting employee's own details where known, so the only
// thing left to do is fill in travel days and hand it to Admin for bulk import. Kept in this
// service (not a route file) since it has to stay byte-for-byte in sync with the parser
// above — a template that drifts from what commitImport() actually reads would be worse
// than no template at all.
async function generateTemplate(employee) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MYFITNESS - SALES TEAM Expense Management System';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Expense Claim');
  sheet.getColumn('A').width = 4;
  sheet.getColumn('B').width = 14;
  ['C', 'D', 'E', 'F'].forEach((c) => (sheet.getColumn(c).width = 16));
  sheet.getColumn('H').width = 16;
  ['I', 'J', 'K', 'L', 'M', 'N'].forEach((c) => (sheet.getColumn(c).width = 14));

  sheet.getCell('A1').value = 'Older Expense Claim Template — fill in, save, and send this file to your Admin for bulk upload.';
  sheet.getCell('A1').font = { bold: true };
  sheet.mergeCells('A1:N1');

  sheet.getCell('A2').value = 'Employee Name';
  sheet.getCell('B2').value = employee ? employee.name : '';
  sheet.getCell('C2').value = 'Month of Claim';
  sheet.getCell('D2').value = new Date();
  sheet.getCell('D2').numFmt = 'mmm-yyyy';

  sheet.getCell('A3').value = 'Employee Code';
  sheet.getCell('B3').value = employee ? employee.employeeCode : '';
  sheet.getCell('C3').value = 'Designation';
  sheet.getCell('D3').value = employee && employee.designation ? employee.designation.code : '';

  sheet.getCell('A5').value = 'Do not change the layout, column order, or the position of the header cells above — the importer reads fixed cell positions.';
  sheet.getCell('A5').font = { italic: true, size: 10 };
  sheet.mergeCells('A5:N5');

  const headers = ['', 'Date', 'Day Type', 'Travel Type', 'From City', 'To City', '', 'Mode of Transport', 'TC (calls)', 'Claimed KM', 'Per Diem Eligible', 'Claimed Allowance', 'Actuals Amount', 'Total Daily Claim'];
  const headerRow = sheet.getRow(6);
  headers.forEach((h, i) => { if (h) headerRow.getCell(i + 1).value = h; });
  headerRow.font = { bold: true };

  // A handful of blank, pre-formatted example rows starting at row 7 (where the real
  // parser starts reading) — dates left empty on purpose so the importer's own "stop at the
  // first non-date row" rule naturally ends the sheet wherever the employee stops filling in.
  for (let r = 7; r <= 16; r++) {
    sheet.getCell(`C${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Work Day,Weekly Off,Leave,Holiday,Admin Day"'] };
    sheet.getCell(`D${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Local,Outstation"'] };
    sheet.getCell(`K${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'] };
  }

  const notesSheet = workbook.addWorksheet('Instructions');
  notesSheet.getColumn('A').width = 100;
  notesSheet.addRows([
    ['How to fill this in'],
    ['1. Row 2/3 above: confirm your name, employee code, designation, and set the month this claim is for.'],
    ['2. Starting row 7 on the "Expense Claim" sheet, add one row per travel day — Date, Day Type, Travel Type, From/To City, Mode of Transport, TC, Claimed KM, Per Diem Eligible (Yes/No), Claimed Allowance, Actuals Amount, and Total Daily Claim (Claimed Allowance + Actuals).'],
    ['3. City names must match an existing City Master entry — check with your Admin if a city you travelled to seems missing.'],
    ['4. Leave a row completely blank to mark the end of your entries.'],
    ['5. Save the file and send it to your Admin — they will bulk-upload it as a draft claim on your behalf and you (or they) can review it before submission.'],
  ]);
  notesSheet.getRow(1).font = { bold: true, size: 13 };

  return workbook;
}

module.exports = { parseWorkbook, commitImport, generateTemplate };

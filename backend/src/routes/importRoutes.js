const express = require('express');
const multer = require('multer');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const prisma = require('../utils/prisma');
const { authenticate, requireRole } = require('../middleware/auth');
const excelImportService = require('../services/excelImportService');

const router = express.Router();
router.use(authenticate);

// Any authenticated user can download the older-expenses template — it's how a Sales User
// gets an expense older than the direct-entry window to their Admin at all (see
// cycleWindow.js). Registered before the ADMIN gate below on purpose: everything after
// this route stays Admin-only.
router.get(
  '/expense-claims/template',
  asyncHandler(async (req, res) => {
    const employee = req.user.employeeId
      ? await prisma.employee.findUnique({ where: { id: req.user.employeeId }, include: { designation: true } })
      : null;
    const workbook = await excelImportService.generateTemplate(employee);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Older_Expense_Claim_Template.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  })
);

router.use(requireRole('ADMIN'));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Preview only — never writes to the database. Admin reviews per-sheet match status and
// row-level errors before deciding whether to commit (spec section 84 steps 1-8).
router.post(
  '/expense-claims/preview',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('No file uploaded.');
    const sheets = await excelImportService.parseWorkbook(req.file.buffer);
    res.json({
      sheets: sheets.map((s) => ({ ...s, items: undefined })), // summary only; row detail not needed for preview list
      totalSheets: sheets.length,
      importableSheets: sheets.filter((s) => s.importable && s.itemErrorCount === 0).length,
    });
  })
);

// Commit — re-parses and re-validates the same file server-side (never trusts a client-held
// preview result) and writes only the sheets that are still clean.
router.post(
  '/expense-claims/commit',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('No file uploaded.');
    const { cycleId } = req.body;
    if (!cycleId) throw ApiError.badRequest('cycleId is required.');
    const results = await excelImportService.commitImport(req.file.buffer, cycleId, req.user.id);
    res.json({
      imported: results.filter((r) => r.imported).length,
      skipped: results.filter((r) => !r.imported).length,
      results: results.map((r) => ({ ...r, items: undefined })),
    });
  })
);

module.exports = router;

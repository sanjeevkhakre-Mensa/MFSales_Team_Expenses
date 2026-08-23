const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { v4: uuid } = require('uuid');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate } = require('../middleware/auth');
const { canViewEmployeeData } = require('../utils/claimAccess');

const router = express.Router();
router.use(authenticate);

const STORAGE_ROOT = path.resolve(process.env.STORAGE_ROOT || './storage/documents');
fs.mkdirSync(STORAGE_ROOT, { recursive: true });

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, STORAGE_ROOT),
  filename: (req, file, cb) => cb(null, `${uuid()}${path.extname(file.originalname)}`),
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) return cb(new Error('Unsupported file type. Allowed: PDF, JPEG, PNG, WEBP.'));
    cb(null, true);
  },
});

router.post(
  '/:claimId',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.claimId } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (req.user.employeeId !== claim.employeeId && !req.user.roles.includes('ADMIN')) throw ApiError.forbidden();
    if (!req.file) throw ApiError.badRequest('No file uploaded.');

    const buffer = fs.readFileSync(req.file.path);
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

    const doc = await prisma.document.create({
      data: {
        claimId: claim.id,
        itemId: req.body.itemId || null,
        fileName: req.file.originalname,
        storedFileName: req.file.filename,
        filePath: req.file.path,
        fileType: req.file.mimetype,
        sizeBytes: req.file.size,
        category: req.body.category || 'OTHER',
        fileHash,
        uploadedById: req.user.id,
      },
    });

    await auditService.record({ entityType: 'Document', entityId: doc.id, action: 'UPLOADED', userId: req.user.id, role: req.user.roles[0], newValue: { fileName: doc.fileName, claimId: claim.id } });
    res.status(201).json(doc);
  })
);

router.get(
  '/:claimId',
  asyncHandler(async (req, res) => {
    const claim = await prisma.expenseClaim.findUnique({ where: { id: req.params.claimId }, include: { employee: true } });
    if (!claim) throw ApiError.notFound('Claim not found');
    if (!canViewEmployeeData(req.user, claim.employee)) throw ApiError.forbidden();
    res.json(await prisma.document.findMany({ where: { claimId: req.params.claimId }, orderBy: { uploadedAt: 'desc' } }));
  })
);

router.get(
  '/file/:id',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findUnique({ where: { id: req.params.id }, include: { claim: { include: { employee: true } } } });
    if (!doc) throw ApiError.notFound('Document not found');
    if (!canViewEmployeeData(req.user, doc.claim.employee)) throw ApiError.forbidden();
    res.sendFile(path.resolve(doc.filePath));
  })
);

module.exports = router;

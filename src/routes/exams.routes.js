'use strict';

const express = require('express');
const fs      = require('fs');
const path    = require('path');
const multer  = require('multer');

const router = express.Router();

const examsController = require('../controllers/exams.controller');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { logActivity } = require('../middleware/activityLogger');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'exams');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    cb(null, `${Date.now()}-${safe}`);
  },
});

const ALLOWED_EXT = /\.(pdf|docx|ppt|pptx|xlsx|odt|odp|ods|rtf|csv|html|htm|txt|md)$/i;

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (ALLOWED_EXT.test(file.originalname)) cb(null, true);
    else cb(null, false);
  },
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.use(requireAuth);

// ── Student-facing ────────────────────────────────────────────────────────────
router.get('/', logActivity('Page View', 'exams'), examsController.index);

// ── Admin (BEFORE :id param routes) ───────────────────────────────────────────
router.get('/admin/manage',     requireAdmin, examsController.adminIndex);
router.get('/admin/new',        requireAdmin, examsController.adminNew);
router.post('/admin/create',    requireAdmin, upload.array('pdfs', 20), logActivity('Exam Sample Created', 'exams'), examsController.adminCreate);
router.get('/admin/:id/edit',   requireAdmin, examsController.adminEdit);
router.post('/admin/:id/update', requireAdmin, upload.array('pdfs', 20), logActivity('Exam Sample Updated', 'exams'), examsController.adminUpdate);
router.post('/admin/:id/delete', requireAdmin, logActivity('Exam Sample Deleted', 'exams'), examsController.adminDelete);
router.post('/admin/:id/upload', requireAdmin, upload.array('pdfs', 20), logActivity('Exam Sample Source Uploaded', 'exams'), examsController.adminUploadSource);
router.post('/admin/source/:sourceId/delete', requireAdmin, logActivity('Exam Sample Source Deleted', 'exams'), examsController.adminDeleteSource);

// ── Student detail + AI generation ────────────────────────────────────────────
router.get('/:id',             examsController.show);
router.post('/:id/generate',   logActivity('Exam Paper Generated', 'exams'), examsController.generate);
router.get('/papers/:paperId',       examsController.getPaper);
router.get('/papers/:paperId/pdf',   logActivity('Exam Paper Downloaded', 'exams'), examsController.downloadPaperPdf);

module.exports = router;

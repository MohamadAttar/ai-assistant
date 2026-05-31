'use strict';

const express = require('express');
const fs      = require('fs');
const path    = require('path');
const multer  = require('multer');

const router = express.Router();

const lecturesController = require('../controllers/lectures.controller');
const { requireAuth }    = require('../middleware/auth');
const { requireAdmin }   = require('../middleware/adminAuth');
const { logActivity }    = require('../middleware/activityLogger');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'lectures');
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
router.get('/', logActivity('Page View', 'lectures'), lecturesController.index);

// ── Admin (BEFORE :id param routes) ───────────────────────────────────────────
router.get('/admin/manage',         requireAdmin, lecturesController.adminIndex);
router.get('/admin/new',            requireAdmin, lecturesController.adminNew);
router.post('/admin/create',        requireAdmin, upload.array('pdfs', 20), logActivity('Lecture Created', 'lectures'), lecturesController.adminCreate);
router.get('/admin/:id/edit',       requireAdmin, lecturesController.adminEdit);
router.post('/admin/:id/update',    requireAdmin, upload.array('pdfs', 20), logActivity('Lecture Updated', 'lectures'), lecturesController.adminUpdate);
router.post('/admin/:id/delete',    requireAdmin, logActivity('Lecture Deleted', 'lectures'), lecturesController.adminDelete);
router.post('/admin/:id/upload',    requireAdmin, upload.array('pdfs', 20), logActivity('Lecture Source Uploaded', 'lectures'), lecturesController.adminUploadSource);
router.post('/admin/source/:sourceId/delete',    requireAdmin, logActivity('Lecture Source Deleted', 'lectures'), lecturesController.adminDeleteSource);
router.post('/admin/source/:sourceId/reextract', requireAdmin, logActivity('Lecture Source Re-extracted', 'lectures'), lecturesController.adminReextractSource);

// ── Student detail + AJAX ─────────────────────────────────────────────────────
router.get('/:id',          lecturesController.show);
router.get('/:id/history',  lecturesController.history);
router.post('/:id/ask',     lecturesController.ask);
router.post('/:id/summary', lecturesController.summary);
router.post('/:id/quiz',    lecturesController.quiz);

// ── Flashcards ────────────────────────────────────────────────────────────────
router.get('/:id/flashcards',                       lecturesController.getFlashcards);
router.post('/:id/flashcards/generate',             lecturesController.generateFlashcards);
router.post('/:id/flashcards/:cardId/master',       lecturesController.masterFlashcard);

module.exports = router;

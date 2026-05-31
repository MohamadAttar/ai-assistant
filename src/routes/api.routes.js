/**
 * @fileoverview API Routes
 *
 * JSON-only API endpoints called via AJAX from our own pages.
 *
 * Note: CSRF protection is applied globally in app.js. Since these endpoints
 * are called via AJAX from our own pages, the CSRF token will be present in
 * the X-CSRF-Token header (injected by public/js/main.js).
 *
 * Route map:
 *   POST /api/detect-language          → Detect language of a code snippet
 *   GET  /api/admin/send-streak-reminders → Admin-triggered streak reminders
 *
 * @module routes/api
 */

'use strict';

const express = require('express');
const router  = express.Router();

const apiController   = require('../controllers/api.controller');
const { requireAuth }  = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { apiLimiter }  = require('../middleware/rateLimiter');

// All API routes require authentication and rate limiting
router.use(requireAuth);
router.use(apiLimiter);

router.post('/detect-language', apiController.detectLanguage);

// Admin-only: trigger the daily streak-reminder run manually.
// IMPORTANT: in production this should be called daily by a cron job / scheduler
// (e.g. an OS cron entry hitting `GET /api/admin/send-streak-reminders` once per
// day, or wired up via node-cron in src/server.js). The endpoint is here so it
// can also be triggered ad-hoc by an admin.
router.get('/admin/send-streak-reminders', requireAdmin, apiController.sendStreakReminders);

module.exports = router;

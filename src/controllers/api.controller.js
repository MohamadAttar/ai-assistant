/**
 * @fileoverview API Controller
 *
 * JSON endpoints: language detection and admin-triggered streak reminders.
 *
 * @module controllers/api
 */

'use strict';

const { body, validationResult } = require('express-validator');
const langDetect = require('../services/language-detect.service');
const streakReminder = require('../services/streak-reminder.service');

/**
 * POST /api/detect-language — Detect language of code snippet.
 *
 * Request body:
 *   { code: string, language: string }
 *
 * Response:
 *   { match: boolean, detected: string, confidence: number, message: string }
 */
const detectLanguage = [
  body('code').notEmpty().withMessage('Code is required.'),
  body('language').notEmpty().withMessage('Language is required.'),
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: errors.array().map((e) => e.msg).join(' '),
      });
    }

    const { code, language } = req.body;
    const result = langDetect.validateLanguage(code, language);
    res.json({ success: true, ...result });
  },
];

/**
 * GET /api/admin/send-streak-reminders — Admin-triggered manual run.
 *
 * In production this should be invoked daily by a cron job / scheduler
 * (e.g. node-cron, a systemd timer, or an external scheduler hitting this URL).
 */
const sendStreakReminders = async (req, res, next) => {
  try {
    const summary = await streakReminder.sendDailyStreakReminders();
    res.json({ success: true, ...summary });
  } catch (err) { next(err); }
};

module.exports = { detectLanguage, sendStreakReminders };

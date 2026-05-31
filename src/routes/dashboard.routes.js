/**
 * @fileoverview Dashboard Routes
 *
 * Maps the member dashboard URL to its controller.
 * All routes require authentication (requireAuth middleware).
 *
 * Route map:
 *   GET /dashboard → Show stats + recent activity (dashboard.php)
 *
 * @module routes/dashboard
 */

'use strict';

const express = require('express');
const router  = express.Router();

const dashboardController     = require('../controllers/dashboard.controller');
const { requireAuth }         = require('../middleware/auth');
const { logActivity }         = require('../middleware/activityLogger');

router.get('/', requireAuth, logActivity('Page View', 'dashboard'), dashboardController.index);

module.exports = router;

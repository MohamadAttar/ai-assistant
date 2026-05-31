/**
 * @fileoverview Profile Routes
 *
 * Maps profile management URLs to their controller handlers.
 *
 * Route map (mirrors profile.php):
 *   GET  /profile          → Show profile + stats
 *   POST /profile          → Update display name
 *   POST /profile/password → Change password
 *
 * @module routes/profile
 */

'use strict';

const express = require('express');
const router  = express.Router();

const profileController = require('../controllers/profile.controller');
const { requireAuth }   = require('../middleware/auth');
const { logActivity }   = require('../middleware/activityLogger');

router.use(requireAuth);

router.get('/',         logActivity('Page View', 'profile'), profileController.getProfile);
router.post('/',        logActivity('Profile Updated', 'profile'), profileController.updateProfile);
router.post('/password', logActivity('Password Changed', 'profile'), profileController.changePassword);

module.exports = router;

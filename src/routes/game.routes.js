/**
 * @fileoverview Game Routes
 *
 * Maps coding challenge, leaderboard, and submission URLs to controllers.
 *
 * Route map (mirrors game.php):
 *   GET  /game              → Challenge list (filter by difficulty/category)
 *   GET  /game/leaderboard  → Leaderboard view
 *   GET  /game/:id/start    → Challenge detail + code editor
 *   POST /game/:id/submit   → Submit code for evaluation via JDoodle
 *
 * @module routes/game
 */

'use strict';

const express = require('express');
const router  = express.Router();

const gameController  = require('../controllers/game.controller');
const { requireAuth } = require('../middleware/auth');
const { logActivity } = require('../middleware/activityLogger');
const { apiLimiter }  = require('../middleware/rateLimiter');

router.use(requireAuth);

router.get('/',              logActivity('Page View', 'game'), gameController.index);
router.get('/leaderboard',   logActivity('Page View', 'leaderboard'), gameController.leaderboard);
router.get('/:id/start',     gameController.start);
router.post('/:id/submit',   apiLimiter, logActivity('Code Submitted', 'game'), gameController.submit);

module.exports = router;

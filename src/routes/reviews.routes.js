/**
 * @fileoverview Code Review Routes
 *
 * Maps AI code review and review history URLs to controllers.
 *
 * Route map (mirrors code_review.php + review_history.php):
 *   GET  /reviews          → Review history list
 *   GET  /reviews/new      → New review submission form
 *   POST /reviews          → Submit code for AI review
 *   GET  /reviews/:id      → View review detail + AI feedback
 *   POST /reviews/:id/rate → Submit a rating for a review
 *   POST /reviews/:id/delete → Delete a review
 *
 * @module routes/reviews
 */

'use strict';

const express = require('express');
const router  = express.Router();

const reviewsController = require('../controllers/reviews.controller');
const { requireAuth }   = require('../middleware/auth');
const { logActivity }   = require('../middleware/activityLogger');

router.use(requireAuth);

router.get('/',    logActivity('Page View', 'reviews'), reviewsController.index);
router.get('/new', reviewsController.getNew);
router.post('/',   logActivity('Code Reviewed', 'reviews'), reviewsController.create);
router.get('/:id', reviewsController.show);
router.post('/:id/rate',   reviewsController.rate);
router.post('/:id/delete', logActivity('Review Deleted', 'reviews'), reviewsController.delete);

module.exports = router;

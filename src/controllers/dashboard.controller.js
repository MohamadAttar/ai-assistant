/**
 * @fileoverview Dashboard Controller
 *
 * Renders the member dashboard with aggregate stats and recent activity.
 * Ports dashboard.php.
 *
 * @module controllers/dashboard
 */

'use strict';

const User        = require('../models/User');
const Code        = require('../models/Code');
const CodeReview  = require('../models/CodeReview');
const GameAttempt = require('../models/GameAttempt');

/**
 * GET /dashboard — Render the dashboard with all stat widgets.
 *
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const index = async (req, res, next) => {
  try {
    const userId = req.session.userId;

    // Run all stat queries in parallel for performance
    const [stats, recentCodes, recentReviews] = await Promise.all([
      User.getDashboardStats(userId),
      Code.getRecent(userId, 5),
      CodeReview.getRecent(userId, 3),
    ]);

    res.render('dashboard/index', {
      title:         'Dashboard',
      stats,
      recentCodes,
      recentReviews,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { index };

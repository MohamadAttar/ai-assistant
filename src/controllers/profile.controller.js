/**
 * @fileoverview Profile Controller
 *
 * Handles viewing, updating profile info, and changing passwords.
 * Ports profile.php.
 *
 * @module controllers/profile
 */

'use strict';

const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const User   = require('../models/User');

// ── Validation rules ──────────────────────────────────────────────────────────

const profileRules = [
  body('full_name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters.'),
];

const passwordRules = [
  body('new_password').isLength({ min: 6 }).withMessage('New password must be at least 6 characters.'),
  body('confirm_password').custom((val, { req }) => {
    if (val !== req.body.new_password) throw new Error('Passwords do not match.');
    return true;
  }),
];

// ── Handlers ──────────────────────────────────────────────────────────────────

/**
 * GET /profile — Show profile page with user stats.
 */
const getProfile = async (req, res, next) => {
  try {
    const user  = await User.findById(req.session.userId);
    const stats = await User.getDashboardStats(req.session.userId);
    res.render('profile/index', { title: 'My Profile', user, stats });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /profile — Update display name.
 * Note: email is intentionally NOT updatable (locked in UI, matching PHP behaviour).
 */
const updateProfile = [
  ...profileRules,
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect('/profile');
      }

      const { full_name } = req.body;
      await User.update(req.session.userId, { full_name });

      // Keep session in sync with updated name
      req.session.fullName = full_name;

      req.flash('success', 'Profile updated successfully.');
      res.redirect('/profile');
    } catch (err) {
      next(err);
    }
  },
];

/**
 * POST /profile/password — Validate current password, then update to new hash.
 */
const changePassword = [
  ...passwordRules,
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect('/profile');
      }

      const { current_password, new_password } = req.body;
      const user = await User.findById(req.session.userId);

      // Verify current password before allowing change
      const valid = await bcrypt.compare(current_password, user.password);
      if (!valid) {
        req.flash('error', 'Current password is incorrect.');
        return res.redirect('/profile');
      }

      const hashed = await bcrypt.hash(new_password, 12);
      await User.updatePassword(req.session.userId, hashed);

      req.flash('success', 'Password changed successfully.');
      res.redirect('/profile');
    } catch (err) {
      next(err);
    }
  },
];

module.exports = { getProfile, updateProfile, changePassword };

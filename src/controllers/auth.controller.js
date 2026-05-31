/**
 * @fileoverview Authentication Controller
 *
 * Handles login, signup (2-step), and logout logic.
 * Ports login.php, signup.php, and logout.php.
 *
 * PHP → Node.js session variable mapping:
 *   $_SESSION['user_id']   → req.session.userId
 *   $_SESSION['full_name'] → req.session.fullName
 *   $_SESSION['email']     → req.session.email
 *   $_SESSION['role']      → req.session.role
 *   $_SESSION['login_time']→ req.session.loginTime
 *
 * @module controllers/auth
 */

'use strict';

const bcrypt       = require('bcryptjs');
const crypto       = require('crypto');
const { body, validationResult } = require('express-validator');
const db           = require('../config/database');
const User         = require('../models/User');
const emailService = require('../services/email.service');
const config       = require('../config/env');

const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

// ── Validation Rule Sets ─────────────────────────────────────────────────────

/** Validation rules for the login form */
const loginRules = [
  body('email').isEmail().normalizeEmail().withMessage('Please enter a valid email address.'),
  body('password').notEmpty().withMessage('Password is required.'),
];

/** Validation rules for the signup form (step 1) */
const signupRules = [
  body('full_name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters.'),
  body('email').isEmail().normalizeEmail().withMessage('Please enter a valid email address.'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
  body('confirm_password').custom((val, { req }) => {
    if (val !== req.body.password) throw new Error('Passwords do not match.');
    return true;
  }),
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Extracts validation errors and flashes them, then redirects back.
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {string} redirectPath
 * @returns {boolean} True if there were errors (caller should return after)
 */
function handleValidationErrors(req, res, redirectPath) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join(' '));
    res.redirect(redirectPath);
    return true;
  }
  return false;
}

/**
 * Writes all session variables after a successful login.
 * Fixes PHP Issue #9: regenerates session ID to prevent session fixation.
 *
 * @param {import('express').Request} req
 * @param {Object} user - User record from DB
 * @returns {Promise<void>}
 */
function setSession(req, user) {
  return new Promise((resolve, reject) => {
    // Regenerate session ID (fixes Issue #9 — session fixation)
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId    = user.user_id;
      req.session.fullName  = user.full_name;
      req.session.email     = user.email;
      req.session.role      = user.role;
      req.session.loginTime = new Date().toISOString();
      resolve();
    });
  });
}

// ── Controllers ───────────────────────────────────────────────────────────────

/**
 * GET /login — Show the login form.
 * Redirects to dashboard if already logged in.
 */
const getLogin = (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('auth/login', { title: 'Log In' });
};

/**
 * POST /login — Validate credentials and create session.
 * PHP equivalent: login.php POST handler
 */
const postLogin = [
  ...loginRules,
  async (req, res, next) => {
    try {
      if (handleValidationErrors(req, res, '/login')) return;

      const { email, password } = req.body;
      const user = await User.findByEmail(email);

      // Use constant-time comparison to prevent timing attacks
      if (!user || !(await bcrypt.compare(password, user.password))) {
        req.flash('error', 'Invalid email or password.');
        return res.redirect('/login');
      }

      await setSession(req, user);

      // Always land on the AI Assistant home page after login, regardless of role.
      delete req.session.returnTo;
      res.redirect('/');

    } catch (err) {
      next(err);
    }
  },
];

/**
 * GET /signup — Show the signup form (step 1).
 */
const getSignup = (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('auth/signup', { title: 'Create Account' });
};

/**
 * POST /signup — Validate step 1, generate verification code, send email.
 * PHP equivalent: signup.php POST step 1 (stores to session, shows code)
 */
const postSignup = [
  ...signupRules,
  async (req, res, next) => {
    try {
      if (handleValidationErrors(req, res, '/signup')) return;

      const { full_name, email, password } = req.body;

      // Check email uniqueness
      const existing = await User.findByEmail(email);
      if (existing) {
        req.flash('error', 'An account with that email already exists.');
        return res.redirect('/signup');
      }

      // Generate and send verification code
      const code        = emailService.generateVerificationCode();
      const hashedPass  = await bcrypt.hash(password, 12);
      const expiresAt   = Date.now() + config.verification.codeExpiry;

      // Store pending registration in session (not DB yet — unverified)
      req.session.pendingUser = { full_name, email, password: hashedPass };
      req.session.verificationCode    = code;
      req.session.verificationExpires = expiresAt;

      await emailService.sendVerificationEmail(email, code);

      req.flash('info', `A verification code has been sent to ${email}.`);
      res.redirect('/signup/verify');

    } catch (err) {
      next(err);
    }
  },
];

/**
 * GET /signup/verify — Show the verification code input form (step 2).
 */
const getVerify = (req, res) => {
  if (!req.session.pendingUser) return res.redirect('/signup');
  res.render('auth/verify', { title: 'Verify Your Email' });
};

/**
 * POST /signup/verify — Validate code, create user account, log them in.
 * PHP equivalent: signup.php POST step 2
 */
const postVerify = async (req, res, next) => {
  try {
    const { code } = req.body;
    const pending  = req.session.pendingUser;

    if (!pending) return res.redirect('/signup');

    // Check code match
    if (!code || code.trim() !== String(req.session.verificationCode)) {
      req.flash('error', 'Invalid verification code. Please try again.');
      return res.redirect('/signup/verify');
    }

    // Check expiry (10 minutes)
    if (Date.now() > req.session.verificationExpires) {
      delete req.session.pendingUser;
      req.flash('error', 'Verification code expired. Please sign up again.');
      return res.redirect('/signup');
    }

    // Create the user account
    const [userId] = await User.create({
      full_name: pending.full_name,
      email:     pending.email,
      password:  pending.password,
      role:      'member',
    });

    // Clean up pending data
    delete req.session.pendingUser;
    delete req.session.verificationCode;
    delete req.session.verificationExpires;

    // Fetch the new user and log them in immediately
    const user = await User.findById(userId);
    await setSession(req, user);

    req.flash('success', `Welcome, ${user.full_name}! Your account has been created.`);
    res.redirect('/');

  } catch (err) {
    next(err);
  }
};

/**
 * GET /logout — Destroy session and redirect to login.
 * PHP equivalent: logout.php
 */
const logout = (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.redirect('/login');
  });
};

// ── Forgot / Reset Password ──────────────────────────────────────────────────

/** GET /auth/forgot-password — Show the email input form */
const getForgotPassword = (req, res) => {
  res.render('auth/forgot-password', { title: 'Forgot Password' });
};

/**
 * POST /auth/forgot-password — Generate token + email link.
 *
 * Always responds with the same flash to avoid leaking which emails exist.
 */
const postForgotPassword = [
  body('email').isEmail().normalizeEmail().withMessage('Please enter a valid email address.'),
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect('/auth/forgot-password');
      }

      const { email } = req.body;
      const user = await User.findByEmail(email);

      // Only generate + send if the account actually exists, but always
      // tell the visitor the same thing.
      if (user) {
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + RESET_TTL_MS);
        await db('password_resets').insert({
          email: user.email,
          token,
          expires_at: expiresAt,
          used: false,
        });
        const resetUrl = `${config.server.baseUrl}/auth/reset-password?token=${token}`;
        await emailService.sendPasswordResetEmail(user.email, resetUrl);
      }

      req.flash('info', 'If an account with that email exists, a password reset link has been sent.');
      res.redirect('/login');
    } catch (err) { next(err); }
  },
];

/** GET /auth/reset-password?token=XXX — Show the new password form */
const getResetPassword = async (req, res, next) => {
  try {
    const token = (req.query.token || '').trim();
    if (!token) {
      req.flash('error', 'Reset token is missing.');
      return res.redirect('/auth/forgot-password');
    }
    const row = await db('password_resets').where({ token }).first();
    if (!row || row.used || new Date(row.expires_at) < new Date()) {
      req.flash('error', 'This reset link is invalid or has expired. Please request a new one.');
      return res.redirect('/auth/forgot-password');
    }
    res.render('auth/reset-password', { title: 'Reset Password', token });
  } catch (err) { next(err); }
};

/** POST /auth/reset-password — Validate token, update password, mark used */
const postResetPassword = [
  body('token').trim().notEmpty().withMessage('Reset token is required.'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
  body('confirm_password').custom((val, { req }) => {
    if (val !== req.body.password) throw new Error('Passwords do not match.');
    return true;
  }),
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        const back = req.body.token ? `/auth/reset-password?token=${encodeURIComponent(req.body.token)}` : '/auth/forgot-password';
        return res.redirect(back);
      }

      const { token, password } = req.body;
      const row = await db('password_resets').where({ token }).first();
      if (!row || row.used || new Date(row.expires_at) < new Date()) {
        req.flash('error', 'This reset link is invalid or has expired. Please request a new one.');
        return res.redirect('/auth/forgot-password');
      }

      const user = await User.findByEmail(row.email);
      if (!user) {
        req.flash('error', 'Account not found for this reset link.');
        return res.redirect('/auth/forgot-password');
      }

      const hash = await bcrypt.hash(password, 12);
      await User.updatePassword(user.user_id, hash);
      await db('password_resets').where({ id: row.id }).update({ used: true });

      req.flash('success', 'Your password has been reset. Please log in with your new password.');
      res.redirect('/login');
    } catch (err) { next(err); }
  },
];

module.exports = {
  getLogin, postLogin, getSignup, postSignup, getVerify, postVerify, logout,
  getForgotPassword, postForgotPassword, getResetPassword, postResetPassword,
};

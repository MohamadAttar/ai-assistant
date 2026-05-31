/**
 * @fileoverview Authentication Routes
 *
 * Maps public-facing auth URLs to their controller handlers.
 * All routes here are accessible without a session (no requireAuth).
 *
 * Route map (mirrors PHP files):
 *   GET  /login          → Show login form         (login.php GET)
 *   POST /login          → Process login           (login.php POST)
 *   GET  /signup         → Show signup form step 1 (signup.php GET)
 *   POST /signup         → Process signup step 1   (signup.php POST)
 *   GET  /signup/verify  → Show verification form  (signup.php?step=2 GET)
 *   POST /signup/verify  → Validate code           (signup.php?step=2 POST)
 *   GET  /logout         → Destroy session         (logout.php)
 *
 * @module routes/auth
 */

'use strict';

const express = require('express');
const router  = express.Router();

const authController            = require('../controllers/auth.controller');
const { loginLimiter, signupLimiter } = require('../middleware/rateLimiter');

// ── Login ─────────────────────────────────────────────────────────────────
router.get('/login',  authController.getLogin);
router.post('/login', loginLimiter, authController.postLogin);

// ── Signup (2-step) ───────────────────────────────────────────────────────
router.get('/signup',         authController.getSignup);
router.post('/signup',        signupLimiter, authController.postSignup);
router.get('/signup/verify',  authController.getVerify);
router.post('/signup/verify', signupLimiter, authController.postVerify);

// ── Forgot / Reset Password ──────────────────────────────────────────────
router.get('/auth/forgot-password',  authController.getForgotPassword);
router.post('/auth/forgot-password', authController.postForgotPassword);
router.get('/auth/reset-password',   authController.getResetPassword);
router.post('/auth/reset-password',  authController.postResetPassword);

// ── Logout ────────────────────────────────────────────────────────────────
router.get('/logout', authController.logout);

module.exports = router;

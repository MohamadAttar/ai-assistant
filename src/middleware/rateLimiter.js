'use strict';
const rateLimit = require('express-rate-limit');

function defaultHandler(req, res) {
  if (req.accepts('json') && !req.accepts('html')) return res.status(429).json({ success: false, error: 'Too many requests. Please try again later.' });
  if (req.flash) req.flash('error', 'Too many attempts. Please wait and try again.');
  res.status(429).redirect('back');
}

const skip = () => process.env.NODE_ENV === 'test';

const loginLimiter  = rateLimit({ windowMs: 15 * 60 * 1000, max: 5,  standardHeaders: true, legacyHeaders: false, handler: defaultHandler, skip });
const signupLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, handler: defaultHandler, skip });
const apiLimiter    = rateLimit({ windowMs: 60 * 1000,      max: 30, standardHeaders: true, legacyHeaders: false, handler: defaultHandler, skip });

module.exports = { loginLimiter, signupLimiter, apiLimiter };

'use strict';

function setLocals(req, res, next) {
  if (req.session && req.session.userId) {
    res.locals.isAuthenticated = true;
    res.locals.currentUser = { id: req.session.userId, fullName: req.session.fullName, email: req.session.email, role: req.session.role };
  } else {
    res.locals.isAuthenticated = false;
    res.locals.currentUser = null;
  }
  next();
}

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  req.session.returnTo = req.originalUrl;
  if (req.flash) req.flash('error', 'Please log in to access this page.');
  res.redirect('/login');
}

module.exports = { requireAuth, setLocals };

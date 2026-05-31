'use strict';
const config = require('../config/env');

function wantsJson(req) {
  return req.xhr || req.path.startsWith('/api') || (req.headers.accept && req.headers.accept.includes('application/json'));
}

function notFound(req, res) {
  if (wantsJson(req)) return res.status(404).json({ success: false, error: `Cannot ${req.method} ${req.originalUrl}` });
  res.status(404).render('errors/404', { title: 'Page Not Found', url: req.originalUrl });
}

function globalErrorHandler(err, req, res, _next) {
  console.error(`[ErrorHandler] ${req.method} ${req.originalUrl}:`, err);
  if (err.code === 'EBADCSRFTOKEN') {
    const msg = 'Session expired or invalid form source. Please refresh and try again.';
    if (wantsJson(req)) return res.status(403).json({ success: false, error: msg });
    if (req.flash) req.flash('error', msg);
    return res.status(403).redirect('back');
  }
  const statusCode = err.status || err.statusCode || 500;
  const isDev = config.nodeEnv === 'development';
  const userMessage = isDev ? err.message : statusCode < 500 ? err.message : 'An unexpected error occurred. Please try again.';
  if (wantsJson(req)) return res.status(statusCode).json({ success: false, error: userMessage, ...(isDev && { stack: err.stack }) });
  res.status(statusCode).render('errors/500', { title: 'Something Went Wrong', message: userMessage, stack: isDev ? err.stack : null, statusCode });
}

module.exports = { notFound, globalErrorHandler };

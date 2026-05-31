'use strict';

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.userId) {
    req.session.returnTo = req.originalUrl;
    return res.redirect('/login');
  }
  if (req.session.role !== 'admin') {
    return res.status(403).render('errors/403', { title: 'Access Denied', message: 'You do not have permission to access the admin panel.' });
  }
  next();
}

module.exports = { requireAdmin };

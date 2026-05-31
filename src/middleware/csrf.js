'use strict';
const csurf = require('csurf');

const csrfProtection = csurf({
  cookie: false,
  value: (req) => req.body._csrf || req.query._csrf || req.headers['x-csrf-token'],
});

function csrfLocals(req, res, next) {
  res.locals.csrfToken = req.csrfToken();
  next();
}

module.exports = { csrfProtection, csrfLocals };

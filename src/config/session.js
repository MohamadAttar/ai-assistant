'use strict';
const session    = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const config     = require('./env');

const storeOptions = {
  host: config.db.host, port: config.db.port, user: config.db.user,
  password: config.db.password, database: config.db.name, charset: 'utf8mb4',
  createDatabaseTable: true, clearExpired: true,
  checkExpirationInterval: 15 * 60 * 1000, expiration: config.session.timeout,
};
if (config.db.ssl) storeOptions.ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };

const sessionStore = new MySQLStore(storeOptions);

const sessionMiddleware = session({
  key: 'ai_assistant_sid', secret: config.session.secret,
  store: sessionStore, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: config.nodeEnv === 'production', sameSite: 'lax', maxAge: config.session.timeout },
});

module.exports = sessionMiddleware;
module.exports.sessionStore = sessionStore;

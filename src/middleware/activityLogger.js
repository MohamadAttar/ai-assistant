'use strict';
const db = require('../config/database');

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  const raw = fwd ? fwd.split(',')[0].trim() : (req.socket.remoteAddress || '0.0.0.0');
  return raw.replace(/^::ffff:/, '').substring(0, 45);
}

function logActivity(action, pageName) {
  return function (req, res, next) {
    const userId = req.session && req.session.userId;
    if (!userId) return next();
    const page = pageName || req.path.replace(/^\//, '') || 'unknown';
    db('activity_log').insert({ user_id: userId, action, page_name: page.substring(0, 100), ip_address: getClientIp(req) }).catch((err) => console.error('[ActivityLogger]', err.message));
    next();
  };
}

async function insertLog({ userId, action, pageName, details, ip }) {
  try {
    await db('activity_log').insert({ user_id: userId, action: action.substring(0, 255), page_name: (pageName || '').substring(0, 100), details: details || null, ip_address: (ip || '').substring(0, 45) });
  } catch (err) { console.error('[ActivityLogger] insertLog:', err.message); }
}

module.exports = { logActivity, insertLog };

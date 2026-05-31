/**
 * @fileoverview ActivityLog Model
 *
 * Encapsulates all database access for the `activity_log` table.
 * This is an append-only audit table — records are inserted but never
 * updated by application logic. Admins can view and purge logs.
 *
 * Note: The activityLogger middleware and insertLog() helper in
 * middleware/activityLogger.js write directly to this table for
 * performance (bypasses this model). This model is used for reads.
 *
 * @module models/ActivityLog
 */

'use strict';

const db = require('../config/database');

const TABLE = 'activity_log';

const ActivityLog = {
  /**
   * Returns paginated activity logs for a specific user.
   * Used in the admin dashboard to inspect a user's history.
   *
   * @param {number} userId
   * @param {Object} [opts]
   * @param {number} [opts.limit=50]
   * @param {number} [opts.offset=0]
   * @returns {Promise<Array>}
   */
  findByUser(userId, opts = {}) {
    return db(TABLE)
      .where('user_id', userId)
      .orderBy('created_at', 'desc')
      .limit(opts.limit || 50)
      .offset(opts.offset || 0);
  },

  /**
   * Returns all activity logs (admin view) with optional user join.
   * @param {Object} [opts]
   * @param {number} [opts.limit=100]
   * @param {number} [opts.offset=0]
   * @returns {Promise<Array>}
   */
  findAll(opts = {}) {
    return db(TABLE)
      .join('users', 'activity_log.user_id', 'users.user_id')
      .select('activity_log.*', 'users.full_name', 'users.email')
      .orderBy('activity_log.created_at', 'desc')
      .limit(opts.limit || 100)
      .offset(opts.offset || 0);
  },

  /**
   * Directly inserts a log entry. Prefer using insertLog() from
   * activityLogger middleware for non-blocking fire-and-forget writes.
   *
   * @param {Object} data - { user_id, action, page_name, details?, ip_address? }
   * @returns {Promise<number[]>}
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Deletes all logs for a user (admin — GDPR right-to-erasure support).
   * @param {number} userId
   * @returns {Promise<number>}
   */
  deleteByUser(userId) {
    return db(TABLE).where('user_id', userId).delete();
  },
};

module.exports = ActivityLog;

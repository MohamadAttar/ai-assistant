/**
 * @fileoverview UserAchievement Model
 *
 * Encapsulates all database access for the `user_achievements` table.
 * Works in tandem with achievement.service.js which contains the badge logic.
 *
 * @module models/UserAchievement
 */

'use strict';

const db = require('../config/database');

const TABLE = 'user_achievements';

const UserAchievement = {
  /**
   * Returns all achievements for a user (earned first, then in-progress).
   * @param {number} userId
   * @returns {Promise<Array>}
   */
  findByUser(userId) {
    return db(TABLE)
      .where('user_id', userId)
      .orderBy('is_earned', 'desc')
      .orderBy('earned_date', 'desc');
  },

  /**
   * Returns only earned badges for a user.
   * @param {number} userId
   * @returns {Promise<Array>}
   */
  getEarned(userId) {
    return db(TABLE)
      .where({ user_id: userId, is_earned: true })
      .orderBy('earned_date', 'desc');
  },

  /**
   * Counts earned badges for dashboard stat widget.
   * @param {number} userId
   * @returns {Promise<number>}
   */
  async countEarned(userId) {
    const [{ count }] = await db(TABLE)
      .where({ user_id: userId, is_earned: true })
      .count('achievement_id as count');
    return parseInt(count, 10);
  },

  /**
   * Finds a specific badge for a user by badge_type.
   * @param {number} userId
   * @param {string} badgeType
   * @returns {Promise<Object|undefined>}
   */
  findOne(userId, badgeType) {
    return db(TABLE).where({ user_id: userId, badge_type: badgeType }).first();
  },

  /**
   * Inserts a new achievement row.
   * @param {Object} data
   * @returns {Promise<number[]>}
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates an existing achievement (progress or earned status).
   * @param {number} userId
   * @param {string} badgeType
   * @param {Object} data
   * @returns {Promise<number>}
   */
  update(userId, badgeType, data) {
    return db(TABLE).where({ user_id: userId, badge_type: badgeType }).update(data);
  },

  /** @returns {Promise<Array>} All achievements (admin) */
  findAll() {
    return db(TABLE).orderBy('user_id').orderBy('badge_type');
  },
};

module.exports = UserAchievement;

/**
 * @fileoverview User Model
 *
 * Encapsulates all database access for the `users` table.
 * Replaces the inline SQL queries scattered across login.php,
 * signup.php, profile.php, and dashboard.php.
 *
 * @module models/User
 */

'use strict';

const db = require('../config/database');

/** @const {string} Table name */
const TABLE = 'users';

/**
 * @typedef {Object} User
 * @property {number}  user_id        - Primary key
 * @property {string}  full_name
 * @property {string}  email
 * @property {string}  password       - bcrypt hash
 * @property {'member'|'admin'} role
 * @property {number}  total_points
 * @property {number}  total_solved
 * @property {number}  current_streak
 * @property {number}  best_streak
 * @property {string}  created_at
 * @property {string}  updated_at
 */

const User = {
  /**
   * Finds a user by primary key.
   * @param {number} id
   * @returns {Promise<User|undefined>}
   */
  findById(id) {
    return db(TABLE).where('user_id', id).first();
  },

  /**
   * Finds a user by email address (used in login + signup duplicate check).
   * @param {string} email
   * @returns {Promise<User|undefined>}
   */
  findByEmail(email) {
    return db(TABLE).where('email', email).first();
  },

  /**
   * Creates a new user record.
   * @param {Object} data - { full_name, email, password, role? }
   * @returns {Promise<number[]>} Array containing the new user_id
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates a user's profile fields (name only — email locked in UI).
   * @param {number} id
   * @param {Object} data - Fields to update
   * @returns {Promise<number>} Number of rows affected
   */
  update(id, data) {
    return db(TABLE).where('user_id', id).update(data);
  },

  /**
   * Updates only the password hash for a user.
   * @param {number} id
   * @param {string} hashedPassword - New bcrypt hash
   * @returns {Promise<number>}
   */
  updatePassword(id, hashedPassword) {
    return db(TABLE).where('user_id', id).update({ password: hashedPassword });
  },

  /**
   * Increments solve stats after a correct game submission.
   * @param {number} id
   * @param {number} points - Points to add
   * @returns {Promise<number>}
   */
  incrementSolveStats(id, points) {
    return db(TABLE).where('user_id', id).increment({
      total_points: points,
      total_solved: 1,
      current_streak: 1,
    });
  },

  /**
   * Fetches summary stats for the dashboard widgets.
   * Returns counts of codes, reviews, game attempts, and total points.
   * @param {number} userId
   * @returns {Promise<Object>}
   */
  async getDashboardStats(userId) {
    const [codeCount]   = await db('codes').where('user_id', userId).count('code_id as count');
    const [reviewCount] = await db('code_reviews').where('user_id', userId).count('review_id as count');
    const [gameCount]   = await db('game_attempts').where('user_id', userId).count('attempt_id as count');
    const user          = await User.findById(userId);

    return {
      totalCodes:    parseInt(codeCount.count, 10),
      totalReviews:  parseInt(reviewCount.count, 10),
      totalGames:    parseInt(gameCount.count, 10),
      totalPoints:   user ? user.total_points : 0,
      totalSolved:   user ? user.total_solved : 0,
      currentStreak: user ? user.current_streak : 0,
    };
  },

  /**
   * Returns all users for the admin dashboard.
   * @returns {Promise<User[]>}
   */
  findAll() {
    return db(TABLE).orderBy('created_at', 'desc');
  },

  /**
   * Deletes a user by ID (admin only).
   * @param {number} id
   * @returns {Promise<number>}
   */
  delete(id) {
    return db(TABLE).where('user_id', id).delete();
  },
};

module.exports = User;

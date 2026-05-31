/**
 * @fileoverview GameAttempt Model
 *
 * Encapsulates all database access for the `game_attempts` table.
 * Ports the submission recording and leaderboard query from game.php.
 *
 * @module models/GameAttempt
 */

'use strict';

const db = require('../config/database');

const TABLE = 'game_attempts';

/**
 * @typedef {Object} GameAttempt
 * @property {number}  attempt_id
 * @property {number}  user_id
 * @property {number}  question_id
 * @property {string}  code_submitted
 * @property {number}  score
 * @property {'correct'|'incorrect'} status
 * @property {number}  passed_tests
 * @property {number}  total_tests
 * @property {number}  execution_time
 * @property {number}  memory_used
 * @property {number}  attempt_number
 * @property {string}  attempt_time
 */

const GameAttempt = {
  /**
   * Finds an attempt by ID.
   * @param {number} id
   * @returns {Promise<GameAttempt|undefined>}
   */
  findById(id) {
    return db(TABLE).where('attempt_id', id).first();
  },

  /**
   * Returns all attempts for a user, optionally filtered by question.
   * @param {number} userId
   * @param {number} [questionId]
   * @returns {Promise<GameAttempt[]>}
   */
  findByUser(userId, questionId) {
    let query = db(TABLE).where('user_id', userId).orderBy('attempt_time', 'desc');
    if (questionId) query = query.where('question_id', questionId);
    return query;
  },

  /**
   * Gets the user's attempt count for a specific question.
   * Used to calculate the next attempt_number.
   * @param {number} userId
   * @param {number} questionId
   * @returns {Promise<number>}
   */
  async getAttemptNumber(userId, questionId) {
    const [{ count }] = await db(TABLE)
      .where({ user_id: userId, question_id: questionId })
      .count('attempt_id as count');
    return parseInt(count, 10) + 1;
  },

  /**
   * Checks if a user has already solved a specific question correctly.
   * @param {number} userId
   * @param {number} questionId
   * @returns {Promise<boolean>}
   */
  async hasUserSolved(userId, questionId) {
    const row = await db(TABLE)
      .where({ user_id: userId, question_id: questionId, status: 'correct' })
      .first();
    return !!row;
  },

  /**
   * Records a new game attempt after code submission and evaluation.
   * @param {Object} data - Full attempt record
   * @returns {Promise<number[]>} New attempt_id
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Generates the leaderboard — top users by total_points with solve counts.
   * Mirrors the leaderboard query in game.php.
   * @param {number} [limit=10]
   * @param {Object} [opts]
   * @param {boolean} [opts.includeAdmins=false] When false, admin accounts are excluded.
   * @returns {Promise<Array>}
   */
  getLeaderboard(limit = 10, { includeAdmins = false } = {}) {
    const q = db('users')
      .select(
        'users.user_id',
        'users.full_name',
        'users.total_points',
        'users.total_solved',
        'users.current_streak',
        'users.best_streak',
        'users.role'
      )
      .orderBy('users.total_points', 'desc')
      .orderBy('users.total_solved', 'desc')
      .limit(limit);
    if (!includeAdmins) q.whereNot('users.role', 'admin');
    return q;
  },

  /** @returns {Promise<GameAttempt[]>} All attempts (admin) */
  findAll() {
    return db(TABLE).orderBy('attempt_time', 'desc');
  },

  /**
   * Per-question fastest-solvers list. Returns the best (lowest) solve_time
   * per user for this question, restricted to correct submissions, ordered
   * fastest-first. Excludes attempts where solve_time_seconds is NULL (older
   * attempts predating the stopwatch column).
   *
   * @param {number} questionId
   * @param {number} [limit=5]
   * @returns {Promise<Array<{user_id, full_name, solve_time_seconds, attempt_time}>>}
   */
  async getFastestSolvers(questionId, limit = 5) {
    // Best time per user via subquery, then join users for display name.
    const best = db(TABLE)
      .select('user_id')
      .min({ best_time: 'solve_time_seconds' })
      .where({ question_id: questionId, status: 'correct' })
      .whereNotNull('solve_time_seconds')
      .groupBy('user_id')
      .as('b');

    return db('users')
      .select(
        'users.user_id',
        'users.full_name',
        'b.best_time as solve_time_seconds'
      )
      .join(best, 'users.user_id', 'b.user_id')
      .orderBy('b.best_time', 'asc')
      .limit(limit);
  },
};

module.exports = GameAttempt;

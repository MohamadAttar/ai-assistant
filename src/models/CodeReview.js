/**
 * @fileoverview CodeReview Model
 *
 * Encapsulates all database access for the `code_reviews` table.
 * Ports the query logic from code_review.php and review_history.php.
 *
 * @module models/CodeReview
 */

'use strict';

const db = require('../config/database');

const TABLE = 'code_reviews';

/**
 * @typedef {Object} CodeReview
 * @property {number}  review_id
 * @property {number}  user_id
 * @property {number|null} code_id
 * @property {string}  language
 * @property {string}  code_input
 * @property {string}  ai_feedback
 * @property {number|null} rating
 * @property {'pending'|'completed'|'archived'} review_status
 * @property {string}  created_at
 * @property {string}  updated_at
 */

const CodeReview = {
  /**
   * Finds a review by ID.
   * @param {number} id
   * @returns {Promise<CodeReview|undefined>}
   */
  findById(id) {
    return db(TABLE).where('review_id', id).first();
  },

  /**
   * Returns all reviews for a user with optional language/status filters.
   * Mirrors the filterable table in review_history.php.
   *
   * @param {number} userId
   * @param {Object} [opts]
   * @param {string} [opts.language] - Filter by language
   * @param {string} [opts.status]   - Filter by review_status
   * @returns {Promise<CodeReview[]>}
   */
  findByUser(userId, opts = {}) {
    let query = db(TABLE).where('user_id', userId).orderBy('created_at', 'desc');
    if (opts.language) query = query.where('language', opts.language);
    if (opts.status)   query = query.where('review_status', opts.status);
    return query;
  },

  /**
   * Creates a new review record after AI feedback is received.
   * @param {Object} data - { user_id, code_id?, language, code_input, ai_feedback, review_status }
   * @returns {Promise<number[]>} New review_id
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates the user's rating for a review.
   * @param {number} id
   * @param {number} rating - 1-10
   * @returns {Promise<number>}
   */
  updateRating(id, rating) {
    return db(TABLE).where('review_id', id).update({ rating });
  },

  /**
   * Archives a review (soft delete alternative).
   * @param {number} id
   * @returns {Promise<number>}
   */
  archive(id) {
    return db(TABLE).where('review_id', id).update({ review_status: 'archived' });
  },

  /**
   * Hard deletes a review (ownership must be verified in controller).
   * @param {number} id
   * @returns {Promise<number>}
   */
  delete(id) {
    return db(TABLE).where('review_id', id).delete();
  },

  /**
   * Recent reviews for dashboard widget.
   * @param {number} userId
   * @param {number} [limit=3]
   * @returns {Promise<CodeReview[]>}
   */
  getRecent(userId, limit = 3) {
    return db(TABLE).where('user_id', userId).orderBy('created_at', 'desc').limit(limit);
  },

  /** @returns {Promise<CodeReview[]>} All reviews (admin) */
  findAll() {
    return db(TABLE).orderBy('created_at', 'desc');
  },
};

module.exports = CodeReview;

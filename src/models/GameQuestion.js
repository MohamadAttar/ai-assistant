/**
 * @fileoverview GameQuestion Model
 *
 * Encapsulates all database access for the `game_questions` table.
 * Ports the question listing, filtering, and stats update logic from game.php.
 *
 * @module models/GameQuestion
 */

'use strict';

const db = require('../config/database');

const TABLE = 'game_questions';

/**
 * @typedef {Object} GameQuestion
 * @property {number}  question_id
 * @property {string}  title
 * @property {string}  description
 * @property {string}  sample_input
 * @property {string}  sample_output
 * @property {Array}   test_cases     - JSON array of {input, expected_output}
 * @property {Array}   hints          - JSON array of hint strings
 * @property {number}  points
 * @property {'easy'|'medium'|'hard'} difficulty_level
 * @property {string}  category
 * @property {number}  time_limit     - In seconds
 * @property {string}  code_input     - Starter code template
 * @property {number}  successful_attempts
 * @property {number}  total_attempts
 */

const GameQuestion = {
  /**
   * Finds a question by ID.
   * @param {number} id
   * @returns {Promise<GameQuestion|undefined>}
   */
  findById(id) {
    return db(TABLE).where('question_id', id).first();
  },

  /**
   * Returns all questions with optional difficulty/category/search filters.
   * Mirrors the filterable question list in game.php.
   *
   * @param {Object} [opts]
   * @param {string} [opts.difficulty] - 'easy' | 'medium' | 'hard'
   * @param {string} [opts.category]
   * @param {string} [opts.search]     - Searches title and description
   * @returns {Promise<GameQuestion[]>}
   */
  findAll(opts = {}) {
    let query = db(TABLE)
      .where((q) => q.where('status', 'active').orWhereNull('status'))
      .orderBy('difficulty_level', 'asc').orderBy('points', 'asc');
    if (opts.difficulty) query = query.where('difficulty_level', opts.difficulty);
    if (opts.category)   query = query.where('category', opts.category);
    if (opts.search) {
      query = query.where((q) =>
        q.where('title', 'like', `%${opts.search}%`)
         .orWhere('description', 'like', `%${opts.search}%`)
      );
    }
    return query;
  },

  /**
   * Returns the distinct list of categories for filter dropdowns.
   * @returns {Promise<string[]>}
   */
  async getCategories() {
    const rows = await db(TABLE)
      .distinct('category')
      .whereNotNull('category')
      .where(function () { this.where('status', 'active').orWhereNull('status'); })
      .orderBy('category');
    return rows.map((r) => r.category);
  },

  /**
   * Creates a new question (admin).
   * @param {Object} data
   * @returns {Promise<number[]>}
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates a question (admin).
   * @param {number} id
   * @param {Object} data
   * @returns {Promise<number>}
   */
  update(id, data) {
    return db(TABLE).where('question_id', id).update(data);
  },

  /**
   * Deletes a question (admin).
   * @param {number} id
   * @returns {Promise<number>}
   */
  delete(id) {
    return db(TABLE).where('question_id', id).delete();
  },

  /**
   * Increments attempt counters after a submission.
   * @param {number} id
   * @param {boolean} wasCorrect
   * @returns {Promise<number>}
   */
  updateAttemptStats(id, wasCorrect) {
    const update = { total_attempts: db.raw('total_attempts + 1') };
    if (wasCorrect) update.successful_attempts = db.raw('successful_attempts + 1');
    return db(TABLE).where('question_id', id).update(update);
  },

  /** @returns {Promise<GameQuestion[]>} All questions (admin) */
  findAllAdmin() {
    return db(TABLE).orderBy('created_at', 'desc');
  },
};

module.exports = GameQuestion;

/**
 * @fileoverview Code Model
 *
 * Encapsulates all database access for the `codes` table.
 * Ports the CRUD logic from mycode.php including search, filter, sort,
 * ownership verification, and clone functionality.
 *
 * @module models/Code
 */

'use strict';

const db = require('../config/database');

const TABLE = 'codes';

/**
 * @typedef {Object} Code
 * @property {number}  code_id
 * @property {number}  user_id
 * @property {string}  title
 * @property {string}  language
 * @property {string}  description
 * @property {string}  code_content
 * @property {boolean} is_public
 * @property {number}  views
 * @property {string}  created_at
 * @property {string}  updated_at
 */

const Code = {
  /**
   * Finds a code snippet by ID.
   * @param {number} id
   * @returns {Promise<Code|undefined>}
   */
  findById(id) {
    return db(TABLE).where('code_id', id).first();
  },

  /**
   * Finds all code snippets for a user with optional search/filter/sort.
   * Mirrors the query in mycode.php.
   *
   * @param {number} userId
   * @param {Object} [opts]
   * @param {string} [opts.search]   - Search term for title/description
   * @param {string} [opts.language] - Filter by language
   * @param {string} [opts.sortBy]   - Column to sort by (whitelisted)
   * @param {string} [opts.sortDir]  - 'asc' or 'desc'
   * @returns {Promise<Code[]>}
   */
  findByUser(userId, opts = {}) {
    // Whitelist sort columns to prevent SQL injection (fixes Issue #4)
    const ALLOWED_SORT = { title: 'title', language: 'language', newest: 'created_at', oldest: 'created_at' };
    const sortCol = ALLOWED_SORT[opts.sortBy] || 'created_at';
    // 'oldest' and 'title' sort ascending; everything else descending
    const sortDir = (opts.sortBy === 'oldest' || opts.sortBy === 'title') ? 'asc' : 'desc';

    let query = db(TABLE).where('user_id', userId);

    if (opts.search) {
      query = query.where((q) =>
        q.where('title', 'like', `%${opts.search}%`)
         .orWhere('description', 'like', `%${opts.search}%`)
      );
    }
    if (opts.language) {
      query = query.where('language', opts.language);
    }

    return query.orderBy(sortCol, sortDir);
  },

  /**
   * Creates a new code snippet.
   * @param {Object} data - { user_id, title, language, description, code_content, is_public }
   * @returns {Promise<number[]>} New code_id
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates a code snippet (ownership must be verified in controller).
   * @param {number} id
   * @param {Object} data
   * @returns {Promise<number>}
   */
  update(id, data) {
    return db(TABLE).where('code_id', id).update(data);
  },

  /**
   * Deletes a code snippet (ownership must be verified in controller).
   * @param {number} id
   * @returns {Promise<number>}
   */
  delete(id) {
    return db(TABLE).where('code_id', id).delete();
  },

  /**
   * Clones a code snippet for the same user with a "(Copy)" suffix.
   * @param {Code} original - Original code object
   * @param {number} userId - Cloning user's ID
   * @returns {Promise<number[]>} New code_id
   */
  clone(original, userId) {
    return db(TABLE).insert({
      user_id:      userId,
      title:        `${original.title} (Copy)`,
      language:     original.language,
      description:  original.description,
      code_content: original.code_content,
      is_public:    0,
    });
  },

  /**
   * Increments the view counter for a snippet.
   * @param {number} id
   * @returns {Promise<number>}
   */
  incrementViews(id) {
    return db(TABLE).where('code_id', id).increment('views', 1);
  },

  /**
   * Returns recent snippets for a user (dashboard widget).
   * @param {number} userId
   * @param {number} [limit=5]
   * @returns {Promise<Code[]>}
   */
  getRecent(userId, limit = 5) {
    return db(TABLE).where('user_id', userId).orderBy('created_at', 'desc').limit(limit);
  },

  /** @returns {Promise<Code[]>} All codes (admin) */
  findAll() {
    return db(TABLE).orderBy('created_at', 'desc');
  },

  /**
   * Finds all public code snippets across all users, with the owner's name.
   * Supports search (title) and language filter.
   *
   * @param {Object} [opts]
   * @param {string} [opts.search]
   * @param {string} [opts.language]
   * @returns {Promise<Array>}
   */
  findPublic(opts = {}) {
    let query = db(TABLE)
      .leftJoin('users', `${TABLE}.user_id`, 'users.user_id')
      .where(`${TABLE}.is_public`, 1)
      .select(
        `${TABLE}.*`,
        'users.full_name as owner_name'
      );

    if (opts.search) {
      query = query.where(`${TABLE}.title`, 'like', `%${opts.search}%`);
    }
    if (opts.language) {
      query = query.where(`${TABLE}.language`, opts.language);
    }
    return query.orderBy(`${TABLE}.created_at`, 'desc');
  },

  /**
   * Searches the current user's snippets by title (limited).
   * Used for global search.
   * @param {number} userId
   * @param {string} term
   * @param {number} [limit=5]
   */
  searchUserByTitle(userId, term, limit = 5) {
    return db(TABLE)
      .where('user_id', userId)
      .andWhere('title', 'like', `%${term}%`)
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  /**
   * Searches public snippets by title (limited).
   * Used for global search.
   * @param {string} term
   * @param {number} [limit=5]
   */
  searchPublicByTitle(term, limit = 5) {
    return db(TABLE)
      .leftJoin('users', `${TABLE}.user_id`, 'users.user_id')
      .where(`${TABLE}.is_public`, 1)
      .andWhere(`${TABLE}.title`, 'like', `%${term}%`)
      .select(`${TABLE}.*`, 'users.full_name as owner_name')
      .orderBy(`${TABLE}.created_at`, 'desc')
      .limit(limit);
  },
};

module.exports = Code;

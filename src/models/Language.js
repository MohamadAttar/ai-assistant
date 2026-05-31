/**
 * @fileoverview Language Model
 *
 * Encapsulates all database access for the `languages` reference table.
 * Used to populate language dropdowns in forms across the app.
 *
 * @module models/Language
 */

'use strict';

const db = require('../config/database');

const TABLE = 'languages';

const Language = {
  /**
   * Returns all languages ordered alphabetically.
   * @returns {Promise<Array<{language_id: number, name: string, description: string}>>}
   */
  findAll() {
    return db(TABLE).orderBy('name', 'asc');
  },

  /**
   * Finds a language by its name.
   * @param {string} name
   * @returns {Promise<Object|undefined>}
   */
  findByName(name) {
    return db(TABLE).where('name', name).first();
  },

  /**
   * Creates a new language entry (admin).
   * @param {Object} data - { name, description }
   * @returns {Promise<number[]>}
   */
  create(data) {
    return db(TABLE).insert(data);
  },

  /**
   * Updates a language (admin).
   * @param {number} id
   * @param {Object} data
   * @returns {Promise<number>}
   */
  update(id, data) {
    return db(TABLE).where('language_id', id).update(data);
  },

  /**
   * Deletes a language (admin).
   * @param {number} id
   * @returns {Promise<number>}
   */
  delete(id) {
    return db(TABLE).where('language_id', id).delete();
  },
};

module.exports = Language;

/**
 * @fileoverview Admin Dashboard Controller
 *
 * Implements generic CRUD for all 8 database tables.
 * Ports admin_dashboard.php with critical security hardening:
 *
 * SECURITY FIXES (Issues #3 & #6):
 * ─────────────────────────────────
 * PHP original: `DELETE FROM $deleteTable WHERE $idField = $deleteId`
 *   - $deleteTable came directly from $_GET['table'] with NO validation
 *   - This allowed arbitrary table name injection in SQL queries
 *
 * Node.js fix: TABLE_WHITELIST validates every table name before use.
 *   - Unknown table → HTTP 400, query never executes
 *   - All column names, ID fields, and display config are driven
 *     entirely by the whitelist, never by user input.
 *
 * @module controllers/admin
 */

'use strict';

const db = require('../config/database');

// ── Table Whitelist (Issues #3 & #6 Fix) ────────────────────────────────────
/**
 * The ONLY tables accessible via the admin CRUD interface.
 * Each entry defines the configuration for that table's UI.
 *
 * @const {Object.<string, TableConfig>}
 *
 * @typedef {Object} TableConfig
 * @property {string}   primaryKey  - Name of the primary key column
 * @property {string[]} listColumns - Columns shown in the list view
 * @property {string[]} editColumns - Columns shown in the edit form
 * @property {string}   label       - Human-readable table label
 */
const TABLE_WHITELIST = {
  users: {
    primaryKey:  'user_id',
    listColumns: ['user_id', 'full_name', 'email', 'role', 'total_points', 'created_at'],
    editColumns: ['full_name', 'email', 'role', 'total_points', 'total_solved', 'current_streak', 'best_streak'],
    label: 'Users',
  },
  codes: {
    primaryKey:  'code_id',
    listColumns: ['code_id', 'user_id', 'title', 'language', 'is_public', 'views', 'created_at'],
    editColumns: ['title', 'language', 'description', 'is_public'],
    label: 'Code Snippets',
  },
  code_reviews: {
    primaryKey:  'review_id',
    listColumns: ['review_id', 'user_id', 'language', 'review_status', 'rating', 'created_at'],
    editColumns: ['review_status', 'rating'],
    label: 'Code Reviews',
  },
  game_questions: {
    primaryKey:  'question_id',
    listColumns: ['question_id', 'title', 'difficulty_level', 'category', 'points', 'total_attempts'],
    editColumns: ['title', 'description', 'difficulty_level', 'category', 'points', 'time_limit', 'sample_input', 'sample_output'],
    label: 'Game Questions',
  },
  game_attempts: {
    primaryKey:  'attempt_id',
    listColumns: ['attempt_id', 'user_id', 'question_id', 'status', 'score', 'passed_tests', 'total_tests', 'attempt_time'],
    editColumns: [], // Read-only table
    label: 'Game Attempts',
  },
  user_achievements: {
    primaryKey:  'achievement_id',
    listColumns: ['achievement_id', 'user_id', 'badge_type', 'badge_name', 'is_earned', 'earned_date'],
    editColumns: ['badge_name', 'badge_description', 'is_earned', 'progress', 'progress_target'],
    label: 'Achievements',
  },
  languages: {
    primaryKey:  'language_id',
    listColumns: ['language_id', 'name', 'description'],
    editColumns: ['name', 'description'],
    label: 'Languages',
  },
  activity_log: {
    primaryKey:  'log_id',
    listColumns: ['log_id', 'user_id', 'action', 'page_name', 'ip_address', 'created_at'],
    editColumns: [], // Read-only table
    label: 'Activity Log',
  },
};

/**
 * Validates that a table name is in the whitelist.
 * Returns the config if valid, or null and sends a 400 response.
 *
 * @param {string} tableName
 * @param {import('express').Response} res
 * @returns {TableConfig|null}
 */
function resolveTable(tableName, res) {
  const config = TABLE_WHITELIST[tableName];
  if (!config) {
    res.status(400).render('errors/500', {
      title: 'Invalid Table',
      message: `"${tableName}" is not a valid admin table.`,
      statusCode: 400,
      stack: null,
    });
    return null;
  }
  return config;
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/** GET /admin — Redirect to users table */
const index = (req, res) => res.redirect('/admin/users');

/** GET /admin/:table — List all records */
const listTable = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;

    const records = await db(req.params.table)
      .select(config.listColumns)
      .orderBy(config.primaryKey, 'desc')
      .limit(200);

    res.render('admin/list', {
      title:       `Admin — ${config.label}`,
      tableName:   req.params.table,
      config,
      records,
      tables:      Object.keys(TABLE_WHITELIST),
    });
  } catch (err) { next(err); }
};

/** GET /admin/:table/new — Show create form */
const getNew = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;
    res.render('admin/form', {
      title:     `New ${config.label.slice(0, -1)}`,
      tableName: req.params.table,
      config,
      record:    null,
      tables:    Object.keys(TABLE_WHITELIST),
    });
  } catch (err) { next(err); }
};

/** GET /admin/:table/:id — View a single record */
const viewRecord = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;
    const record = await db(req.params.table).where(config.primaryKey, req.params.id).first();
    if (!record) return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    res.render('admin/view', {
      title:     `View ${config.label.slice(0, -1)}`,
      tableName: req.params.table,
      config,
      record,
      tables:    Object.keys(TABLE_WHITELIST),
    });
  } catch (err) { next(err); }
};

/** GET /admin/:table/:id/edit — Edit form */
const getEdit = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;
    if (config.editColumns.length === 0) {
      req.flash('info', 'This table is read-only.');
      return res.redirect(`/admin/${req.params.table}`);
    }
    const record = await db(req.params.table).where(config.primaryKey, req.params.id).first();
    if (!record) return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    res.render('admin/form', {
      title:     `Edit ${config.label.slice(0, -1)}`,
      tableName: req.params.table,
      config,
      record,
      tables:    Object.keys(TABLE_WHITELIST),
    });
  } catch (err) { next(err); }
};

/** POST /admin/:table — Create a new record */
const createRecord = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;

    // Only allow whitelisted columns to be inserted (prevents mass assignment)
    const data = {};
    for (const col of config.editColumns) {
      if (req.body[col] !== undefined) data[col] = req.body[col] || null;
    }

    await db(req.params.table).insert(data);
    req.flash('success', 'Record created successfully.');
    res.redirect(`/admin/${req.params.table}`);
  } catch (err) { next(err); }
};

/** POST /admin/:table/:id — Update a record */
const updateRecord = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;

    // Only update whitelisted columns (prevents mass assignment)
    const data = {};
    for (const col of config.editColumns) {
      if (req.body[col] !== undefined) data[col] = req.body[col] || null;
    }

    await db(req.params.table).where(config.primaryKey, req.params.id).update(data);
    req.flash('success', 'Record updated successfully.');
    res.redirect(`/admin/${req.params.table}/${req.params.id}`);
  } catch (err) { next(err); }
};

/**
 * POST /admin/:table/:id/delete — Delete a record.
 *
 * Security note: Table name comes from TABLE_WHITELIST (validated by
 * resolveTable), never from user input. Primary key is parameterized.
 * This directly fixes Issues #3 and #6.
 */
const deleteRecord = async (req, res, next) => {
  try {
    const config = resolveTable(req.params.table, res);
    if (!config) return;

    // Both table name (whitelisted) and ID (parameterized) are safe
    await db(req.params.table).where(config.primaryKey, req.params.id).delete();
    req.flash('success', 'Record deleted.');
    res.redirect(`/admin/${req.params.table}`);
  } catch (err) { next(err); }
};

/**
 * GET /admin/analytics — Aggregate usage stats dashboard.
 *
 * Pulls summary counts, top-N lists, and 7-day rollups from the DB.
 * All queries run in parallel for fast response.
 */
const analytics = async (req, res, next) => {
  try {
    const [
      [{ count: totalUsers }],
      [{ count: totalReviews }],
      [{ count: totalAttempts }],
      [{ count: totalLectures }],
      topQuestions,
      newUsersByDay,
    ] = await Promise.all([
      db('users').count('user_id as count'),
      db('code_reviews').count('review_id as count'),
      db('game_attempts').count('attempt_id as count'),
      db('lectures').count('id as count'),
      db('game_questions')
        .select('question_id', 'title', 'total_attempts')
        .orderBy('total_attempts', 'desc')
        .limit(5),
      db('users')
        .select(db.raw('DATE(created_at) as day'))
        .count('user_id as count')
        .whereRaw('created_at >= DATE_SUB(CURRENT_DATE(), INTERVAL 6 DAY)')
        .groupByRaw('DATE(created_at)')
        .orderByRaw('day ASC'),
    ]);

    // Sidebar entries — drop languages + activity_log per user request,
    // and surface friendly labels rather than raw snake_case table names.
    const HIDDEN_FROM_ANALYTICS = new Set(['languages', 'activity_log']);
    const navTables = Object.entries(TABLE_WHITELIST)
      .filter(([name]) => !HIDDEN_FROM_ANALYTICS.has(name))
      .map(([name, cfg]) => ({ name, label: cfg.label }));

    res.render('admin/analytics', {
      title:        'Admin — Analytics',
      tableName:    null,
      tables:       Object.keys(TABLE_WHITELIST), // kept for backward compat
      navTables,
      summary: {
        totalUsers:    parseInt(totalUsers, 10),
        totalReviews:  parseInt(totalReviews, 10),
        totalAttempts: parseInt(totalAttempts, 10),
        totalLectures: parseInt(totalLectures, 10),
      },
      topQuestions,
      newUsersByDay,
    });
  } catch (err) { next(err); }
};

module.exports = { index, listTable, getNew, viewRecord, getEdit, createRecord, updateRecord, deleteRecord, analytics };

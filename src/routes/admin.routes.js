/**
 * @fileoverview Admin Dashboard Routes
 *
 * Maps admin CRUD operations to their controller handlers.
 * ALL routes here are protected by requireAdmin middleware.
 *
 * Security hardening vs PHP (Issues #3 & #6):
 * The PHP admin_dashboard.php used $_GET['table'] directly in SQL queries
 * with no validation. The controller now enforces a strict TABLE_WHITELIST
 * before any query is executed — an invalid table name returns 400.
 *
 * Route map (mirrors admin_dashboard.php):
 *   GET  /admin                     → Redirect to users table
 *   GET  /admin/:table              → List records for a whitelisted table
 *   GET  /admin/:table/:id          → View single record
 *   GET  /admin/:table/:id/edit     → Edit form for a record
 *   POST /admin/:table              → Create new record in table
 *   POST /admin/:table/:id          → Update a record
 *   POST /admin/:table/:id/delete   → Delete a record
 *
 * @module routes/admin
 */

'use strict';

const express = require('express');
const router  = express.Router();

const adminController  = require('../controllers/admin.controller');
const gameImport       = require('../controllers/game-import.controller');
const { requireAdmin } = require('../middleware/adminAuth');
const { logActivity }  = require('../middleware/activityLogger');

// Apply admin guard to all routes in this module
router.use(requireAdmin);
router.use(logActivity('Admin Action', 'admin'));

// Dashboard root — redirect to users table
router.get('/', adminController.index);

// Analytics dashboard — must come before the generic /:table catch-all
router.get('/analytics', adminController.analytics);

// ── Game-question imports (must come BEFORE /:table) ─────────────────────────
// Two sources: CSES (easy/medium, educational) and Codeforces (hard).
router.get('/game/cses',                    gameImport.showCsesImport);
router.post('/game/cses/fetch',             gameImport.fetchAndImportCses);
router.get('/game/cses/preview/:id',        gameImport.previewCsesProblem);
router.get('/game/import',                  gameImport.showImport);
router.post('/game/import/search',          gameImport.searchImport);
router.post('/game/import/fetch',           gameImport.fetchAndImport);
router.get('/game/import/preview/:contestId/:index', gameImport.previewProblem);
router.get('/game/drafts',                  gameImport.listDrafts);
router.get('/game/draft/:id',               gameImport.showDraft);
router.post('/game/draft/:id/publish',      gameImport.publishDraft);
router.post('/game/draft/:id/discard',      gameImport.discardDraft);

// Table-level operations
router.get('/:table',             adminController.listTable);
router.get('/:table/new',         adminController.getNew);
router.post('/:table',            adminController.createRecord);
router.get('/:table/:id',         adminController.viewRecord);
router.get('/:table/:id/edit',    adminController.getEdit);
router.post('/:table/:id',        adminController.updateRecord);
router.post('/:table/:id/delete', adminController.deleteRecord);

module.exports = router;

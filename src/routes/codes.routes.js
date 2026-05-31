/**
 * @fileoverview Code CRUD Routes
 *
 * Maps all code snippet management URLs to their controller handlers.
 *
 * Route map (mirrors mycode.php actions):
 *   GET  /codes            → List user's snippets (search/filter/sort)
 *   GET  /codes/new        → Show add form
 *   POST /codes            → Create new snippet
 *   GET  /codes/:id        → View single snippet
 *   GET  /codes/:id/edit   → Show edit form
 *   POST /codes/:id        → Update snippet
 *   POST /codes/:id/delete → Delete snippet
 *   POST /codes/:id/clone  → Clone snippet
 *
 * @module routes/codes
 */

'use strict';

const express = require('express');
const router  = express.Router();

const codesController = require('../controllers/codes.controller');
const { requireAuth } = require('../middleware/auth');
const { logActivity } = require('../middleware/activityLogger');

router.use(requireAuth);

// List + Create
router.get('/',         logActivity('Page View', 'codes'), codesController.index);
router.get('/explore',  logActivity('Page View', 'codes-explore'), codesController.explore);
router.get('/new',      codesController.getNew);
router.post('/',        logActivity('Code Created', 'codes'), codesController.create);

// Single snippet operations
router.get('/:id',        codesController.show);
router.get('/:id/edit',   codesController.getEdit);
router.post('/:id',       logActivity('Code Updated', 'codes'), codesController.update);
router.post('/:id/delete', logActivity('Code Deleted', 'codes'), codesController.delete);
router.post('/:id/clone',  logActivity('Code Cloned', 'codes'), codesController.clone);

module.exports = router;

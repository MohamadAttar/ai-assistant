'use strict';

const express = require('express');
const router  = express.Router();

const searchController = require('../controllers/search.controller');
const { requireAuth }  = require('../middleware/auth');
const { logActivity }  = require('../middleware/activityLogger');

router.use(requireAuth);
router.get('/', logActivity('Page View', 'search'), searchController.index);

module.exports = router;

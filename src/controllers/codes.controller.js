/**
 * @fileoverview Codes Controller
 *
 * Handles all code snippet CRUD operations.
 * Ports mycode.php — add, edit, view, delete, clone.
 *
 * Security: Ownership is verified on every mutating operation
 * (edit, update, delete, clone) before any DB write.
 *
 * @module controllers/codes
 */

'use strict';

const { body, validationResult } = require('express-validator');
const Code       = require('../models/Code');
const Language   = require('../models/Language');
const langDetect = require('../services/language-detect.service');
const achievementService = require('../services/achievement.service');

/** Build a merged, sorted list of all supported language names. */
function getAllLanguages(dbLanguages) {
  const supported = langDetect.getSupportedLanguages();
  const dbNames   = new Set(dbLanguages.map((l) => l.name));
  return [...new Set([...supported, ...dbNames])].sort();
}

// ── Validation ────────────────────────────────────────────────────────────────

const codeRules = [
  body('title').trim().isLength({ min: 1, max: 100 }).withMessage('Title is required (max 100 chars).'),
  body('language').trim().notEmpty().withMessage('Please select a language.'),
  body('code_content').trim().notEmpty().withMessage('Code content cannot be empty.'),
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Fetches a code snippet and verifies the requesting user owns it.
 * Returns null and sends 403 if ownership check fails.
 *
 * @param {number} codeId
 * @param {number} userId
 * @param {import('express').Response} res
 * @returns {Promise<Object|null>}
 */
async function verifyOwnership(codeId, userId, res) {
  const code = await Code.findById(codeId);
  if (!code) {
    res.status(404).render('errors/404', { title: 'Not Found', url: `/codes/${codeId}` });
    return null;
  }
  if (code.user_id !== userId) {
    res.status(403).render('errors/403', { title: 'Forbidden', message: 'You do not own this code snippet.' });
    return null;
  }
  return code;
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/** GET /codes/explore — Browse all public snippets from all users */
const explore = async (req, res, next) => {
  try {
    const { search, language } = req.query;
    const [codes, languages] = await Promise.all([
      Code.findPublic({ search, language }),
      Language.findAll(),
    ]);
    res.render('codes/explore', {
      title: 'Explore Public Snippets',
      codes,
      languages,
      allLanguages: getAllLanguages(languages),
      query: req.query,
    });
  } catch (err) { next(err); }
};

/** GET /codes — List all snippets with search/filter/sort */
const index = async (req, res, next) => {
  try {
    const { search, language, sort_by, sort_dir } = req.query;
    const [codes, languages] = await Promise.all([
      Code.findByUser(req.session.userId, { search, language, sortBy: sort_by, sortDir: sort_dir }),
      Language.findAll(),
    ]);
    res.render('codes/index', { title: 'My Code', codes, languages, allLanguages: getAllLanguages(languages), query: req.query });
  } catch (err) { next(err); }
};

/** GET /codes/new — Show add snippet form */
const getNew = async (req, res, next) => {
  try {
    const languages = await Language.findAll();
    res.render('codes/form', { title: 'Add New Code', code: null, languages, allLanguages: getAllLanguages(languages) });
  } catch (err) { next(err); }
};

/** POST /codes — Create a new snippet */
const create = [
  ...codeRules,
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect('/codes/new');
      }
      const { title, language, description, code_content, is_public } = req.body;
      await Code.create({
        user_id: req.session.userId, title, language,
        description: description || null,
        code_content,
        is_public: is_public === '1' ? 1 : 0,
      });

      // Evaluate snippet-related badges
      try {
        const newBadges = await achievementService.checkAndAward(req.session.userId, { event: 'snippet_created' });
        if (newBadges.length) req.flash('success', `New badge earned: ${newBadges.join(', ')}`);
      } catch (achErr) {
        console.error('[codes] achievement check failed:', achErr.message);
      }

      req.flash('success', 'Code snippet created successfully.');
      res.redirect('/codes');
    } catch (err) { next(err); }
  },
];

/** GET /codes/:id — View a single snippet (increments view count) */
const show = async (req, res, next) => {
  try {
    const code = await Code.findById(req.params.id);
    if (!code) return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    const isOwner = code.user_id === req.session.userId;
    if (!isOwner) {
      // Non-owners can only view public snippets
      if (!code.is_public) {
        return res.status(403).render('errors/403', { title: 'Forbidden', message: 'This snippet is private.' });
      }
      await Code.incrementViews(code.code_id);
    }
    res.render('codes/show', { title: code.title, code, isOwner });
  } catch (err) { next(err); }
};

/** GET /codes/:id/edit — Show edit form (owner only) */
const getEdit = async (req, res, next) => {
  try {
    const code = await verifyOwnership(req.params.id, req.session.userId, res);
    if (!code) return;
    const languages = await Language.findAll();
    res.render('codes/form', { title: `Edit: ${code.title}`, code, languages, allLanguages: getAllLanguages(languages) });
  } catch (err) { next(err); }
};

/** POST /codes/:id — Update a snippet (owner only) */
const update = [
  ...codeRules,
  async (req, res, next) => {
    try {
      const code = await verifyOwnership(req.params.id, req.session.userId, res);
      if (!code) return;
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect(`/codes/${code.code_id}/edit`);
      }
      const { title, language, description, code_content, is_public } = req.body;
      await Code.update(code.code_id, { title, language, description: description || null, code_content, is_public: is_public === '1' ? 1 : 0 });
      req.flash('success', 'Code snippet updated.');
      res.redirect(`/codes/${code.code_id}`);
    } catch (err) { next(err); }
  },
];

/** POST /codes/:id/delete — Delete a snippet (owner only) */
const deleteCode = async (req, res, next) => {
  try {
    const code = await verifyOwnership(req.params.id, req.session.userId, res);
    if (!code) return;
    await Code.delete(code.code_id);
    req.flash('success', 'Code snippet deleted.');
    res.redirect('/codes');
  } catch (err) { next(err); }
};

/** POST /codes/:id/clone — Clone a snippet for the current user (own or public) */
const clone = async (req, res, next) => {
  try {
    const code = await Code.findById(req.params.id);
    if (!code) return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    // Only allow clone if the user owns it OR it's public
    if (code.user_id !== req.session.userId && !code.is_public) {
      return res.status(403).render('errors/403', { title: 'Forbidden', message: 'You cannot clone a private snippet.' });
    }
    const [newId] = await Code.clone(code, req.session.userId);
    req.flash('success', `"${code.title}" cloned successfully.`);
    res.redirect(`/codes/${newId}/edit`);
  } catch (err) { next(err); }
};

module.exports = { index, explore, getNew, create, show, getEdit, update, delete: deleteCode, clone };

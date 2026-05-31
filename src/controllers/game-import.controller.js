'use strict';

/**
 * @fileoverview Admin-facing Codeforces import controller.
 *
 * Lets an admin search Codeforces problems, import one with AI-generated
 * + Judge0-validated test cases, preview the draft, and publish.
 *
 * All routes here are mounted under /admin and protected by adminAuth.
 *
 * @module controllers/
 */

const db                    = require('../config/database');
const cfService             = require('../services/codeforces.service');
const csesService           = require('../services/cses.service');
const validatorService      = require('../services/question-validator.service');
// Code execution: swapped from JDoodle to Judge0 CE — no daily quota cap.
// jdoodle.service.js remains in the tree as a paid fallback.
const jdoodle               = require('../services/judge0.service');

const POINTS_BY_DIFFICULTY = { easy: 100, medium: 200, hard: 300 };

function parseRating(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

/** GET /admin/game/import — Search/import form */
const showImport = async (req, res, next) => {
  try {
    res.render('admin/game-import', {
      title:        'Admin — Import from Codeforces',
      tableName:    null,
      tables:       [],   // sidebar uses tables from the parent admin layout context where available
      query:        { topic: '', minRating: '', maxRating: '', count: 10 },
      results:      null,
      languages:    jdoodle.getSupportedLanguages(),
      adminTables:  adminTablesList(),
    });
  } catch (err) { next(err); }
};

/** POST /admin/game/import/search — Performs CF search */
const searchImport = async (req, res, next) => {
  try {
    const topic     = (req.body.topic || '').trim();
    const minRating = parseRating(req.body.minRating);
    const maxRating = parseRating(req.body.maxRating);
    const count     = Math.max(1, Math.min(50, parseInt(req.body.count, 10) || 10));

    const tags = topic ? topic.split(',').map((s) => s.trim()).filter(Boolean) : [];

    let results = [];
    let searchError = null;
    try {
      results = await cfService.searchProblems({ tags, minRating, maxRating, count });
    } catch (err) {
      searchError = err.message || 'Codeforces search failed.';
      console.error('[game-import] CF search failed:', searchError);
    }

    res.render('admin/game-import', {
      title:        'Admin — Import from Codeforces',
      tableName:    null,
      tables:       [],
      query:        { topic, minRating: minRating || '', maxRating: maxRating || '', count },
      results,
      searchError,
      languages:    jdoodle.getSupportedLanguages(),
      adminTables:  adminTablesList(),
    });
  } catch (err) { next(err); }
};

/** POST /admin/game/import/fetch — Pull statement, validate via AI, save draft */
const fetchAndImport = async (req, res, next) => {
  try {
    const contestId = parseInt(req.body.contestId, 10);
    const index     = (req.body.index || '').trim();
    const language  = (req.body.language || 'python').trim().toLowerCase();
    const cfId      = (req.body.cfId || cfService.cfIdFor(contestId, index)).trim();

    if (!contestId || !index) {
      req.flash('error', 'Missing contest id or problem index.');
      return res.redirect('/admin/game/import');
    }

    // Duplicate guard
    const existing = await db('game_questions').where('codeforces_id', cfId).first();
    if (existing) {
      req.flash('error', `That problem (${cfId}) has already been imported.`);
      return res.redirect('/admin/game/import');
    }

    // 1. Scrape the statement
    let problem;
    try {
      problem = await cfService.fetchProblemStatement(contestId, index);
    } catch (err) {
      req.flash('error', err.message);
      return res.redirect('/admin/game/import');
    }
    if (!problem) {
      req.flash('error', 'Page was fetched but the problem-statement element could not be parsed.');
      return res.redirect('/admin/game/import');
    }

    // Decorate with title for the AI prompt
    problem.title = req.body.title || `${cfId} — Codeforces`;

    // 2. AI-generate solution + test cases, then run them through JDoodle
    const validation = await validatorService.generateAndValidate(problem, language);
    if (!validation.success) {
      req.flash('error', `Import aborted: ${validation.error || 'unknown validation error.'} Nothing was saved — check the server log for the AI's solution and per-test details.`);
      return res.redirect('/admin/game/import');
    }

    // Codeforces problems are algorithmic puzzles end-to-end — even rating-800
    // ones assume the solver is comfortable with stdin/stdout, loops, and basic
    // data structures. They belong in the hard section; easy/medium are
    // reserved for simpler exercises (linked lists, basic syntax, etc.).
    const difficulty = 'hard';
    const points     = POINTS_BY_DIFFICULTY[difficulty] || 300;

    const fullDescription = [
      problem.description,
      problem.inputSpec  ? `\n\n**Input**\n${problem.inputSpec}` : '',
      problem.outputSpec ? `\n\n**Output**\n${problem.outputSpec}` : '',
    ].filter(Boolean).join('');

    const [draftId] = await db('game_questions').insert({
      title:          (req.body.title || `${cfId} — Codeforces`).slice(0, 150),
      description:    fullDescription,
      sample_input:   problem.sampleInput || null,
      sample_output:  problem.sampleOutput || null,
      test_cases:     JSON.stringify(validation.testCases),
      hints:          JSON.stringify([]),
      points,
      difficulty_level: difficulty,
      category:       (req.body.topic || 'codeforces').slice(0, 100),
      time_limit:     60,
      code_input:     '',
      status:         'draft',
      source:         'codeforces',
      codeforces_id:  cfId,
    });

    req.flash('success', `Question imported and validated — ${validation.passedCount} usable test cases (sample matched ground truth). Review and publish below.`);
    res.redirect(`/admin/game/draft/${draftId}`);
  } catch (err) { next(err); }
};

/** GET /admin/game/cses — Browse CSES problems by section */
const showCsesImport = async (req, res, next) => {
  try {
    let sections = [];
    let listError = null;
    try {
      sections = await csesService.listProblems();
    } catch (err) {
      listError = err.message || 'CSES list fetch failed.';
      console.error('[cses-import] list failed:', listError);
    }
    res.render('admin/game-cses', {
      title:       'Admin — Import from CSES (Beginner / Intermediate)',
      tableName:   null,
      tables:      [],
      sections,
      listError,
      languages:   jdoodle.getSupportedLanguages(),
      adminTables: adminTablesList(),
    });
  } catch (err) { next(err); }
};

/** POST /admin/game/cses/fetch — Scrape CSES problem, validate via AI+JDoodle, save draft */
const fetchAndImportCses = async (req, res, next) => {
  try {
    const id          = parseInt(req.body.id, 10);
    const sectionName = (req.body.section || '').trim();
    const language    = (req.body.language || 'python').trim().toLowerCase();

    if (!id || !sectionName) {
      req.flash('error', 'Missing CSES problem id or section.');
      return res.redirect('/admin/game/cses');
    }

    const section = csesService.SECTIONS[sectionName];
    if (!section) {
      req.flash('error', `Unsupported CSES section: ${sectionName}`);
      return res.redirect('/admin/game/cses');
    }

    const csesId = csesService.csesIdFor(id);
    const existing = await db('game_questions').where('codeforces_id', csesId).first();
    if (existing) {
      req.flash('error', `That problem (${csesId}) has already been imported.`);
      return res.redirect('/admin/game/cses');
    }

    let problem;
    try {
      problem = await csesService.fetchProblem(id);
    } catch (err) {
      req.flash('error', err.message);
      return res.redirect('/admin/game/cses');
    }
    if (!problem) {
      req.flash('error', 'CSES page fetched but the problem statement could not be parsed.');
      return res.redirect('/admin/game/cses');
    }

    // Reuse the Codeforces validator path — it asks the AI for a reference
    // solution + 5 test cases against the scraped problem, then runs them
    // through JDoodle. The scraped sample is pinned as test 1 (ground truth);
    // the validator accepts the import if sample passes AND ≥3 cases overall
    // are usable (solution ran without error).
    const validation = await validatorService.generateAndValidate(problem, language);
    if (!validation.success) {
      req.flash('error', `Import aborted: ${validation.error || 'unknown validation error.'} Nothing was saved — check the server log for the AI's solution and per-test details.`);
      return res.redirect('/admin/game/cses');
    }

    const points = POINTS_BY_DIFFICULTY[section.difficulty] || 100;

    const fullDescription = [
      problem.description,
      problem.inputSpec   ? `\n\n**Input**\n${problem.inputSpec}`             : '',
      problem.outputSpec  ? `\n\n**Output**\n${problem.outputSpec}`           : '',
      problem.constraints ? `\n\n**Constraints**\n${problem.constraints}`     : '',
    ].filter(Boolean).join('');

    const [draftId] = await db('game_questions').insert({
      title:            (req.body.title || problem.title || `CSES ${id}`).slice(0, 150),
      description:      fullDescription,
      sample_input:     problem.sampleInput  || null,
      sample_output:    problem.sampleOutput || null,
      test_cases:       JSON.stringify(validation.testCases),
      hints:            JSON.stringify([]),
      points,
      difficulty_level: section.difficulty,
      category:         sectionName.slice(0, 100),
      time_limit:       60,
      code_input:       '',
      status:           'draft',
      source:           'cses',
      codeforces_id:    csesId,
    });

    req.flash('success', `CSES problem imported and validated — ${validation.passedCount} usable test cases (sample matched ground truth). Review and publish below.`);
    res.redirect(`/admin/game/draft/${draftId}`);
  } catch (err) { next(err); }
};

/** GET /admin/game/cses/preview/:id — JSON problem statement for in-app modal */
const previewCsesProblem = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, error: 'Missing problem id.' });
    let problem;
    try {
      problem = await csesService.fetchProblem(id);
    } catch (err) {
      return res.status(502).json({ success: false, error: err.message });
    }
    if (!problem) {
      return res.status(502).json({ success: false, error: 'Page was fetched but the problem statement could not be parsed.' });
    }
    res.json({ success: true, problem });
  } catch (err) { next(err); }
};

/** GET /admin/game/draft/:id — Preview an imported draft */
const showDraft = async (req, res, next) => {
  try {
    const q = await db('game_questions').where('question_id', req.params.id).first();
    if (!q) {
      req.flash('error', 'Draft question not found.');
      return res.redirect('/admin/game/drafts');
    }
    try { q.test_cases = typeof q.test_cases === 'string' ? JSON.parse(q.test_cases) : (q.test_cases || []); }
    catch (_) { q.test_cases = []; }

    res.render('admin/game-draft', {
      title:       `Admin — Draft: ${q.title}`,
      tables:      [],
      tableName:   null,
      adminTables: adminTablesList(),
      question:    q,
    });
  } catch (err) { next(err); }
};

/** POST /admin/game/draft/:id/publish — Make draft live */
const publishDraft = async (req, res, next) => {
  try {
    const q = await db('game_questions').where('question_id', req.params.id).first();
    if (!q) {
      req.flash('error', 'Draft question not found.');
      return res.redirect('/admin/game/drafts');
    }
    await db('game_questions').where('question_id', q.question_id).update({ status: 'active' });
    req.flash('success', `Question "${q.title}" published and now live.`);
    res.redirect('/admin/game_questions');
  } catch (err) { next(err); }
};

/** POST /admin/game/draft/:id/discard — Delete the draft */
const discardDraft = async (req, res, next) => {
  try {
    const q = await db('game_questions').where('question_id', req.params.id).first();
    if (!q) {
      req.flash('error', 'Draft question not found.');
      return res.redirect('/admin/game/drafts');
    }
    if (q.status !== 'draft') {
      req.flash('error', 'Only draft questions can be discarded.');
      return res.redirect('/admin/game/drafts');
    }
    await db('game_questions').where('question_id', q.question_id).delete();
    req.flash('success', 'Draft discarded.');
    res.redirect('/admin/game/import');
  } catch (err) { next(err); }
};

/** GET /admin/game/import/preview/:contestId/:index — JSON problem statement for in-app modal */
const previewProblem = async (req, res, next) => {
  try {
    const contestId = parseInt(req.params.contestId, 10);
    const index     = String(req.params.index || '').trim();
    if (!contestId || !index) {
      return res.status(400).json({ success: false, error: 'Missing contest id or problem index.' });
    }
    let problem;
    try {
      problem = await cfService.fetchProblemStatement(contestId, index);
    } catch (err) {
      return res.status(502).json({ success: false, error: err.message });
    }
    if (!problem) {
      return res.status(502).json({ success: false, error: 'Page was fetched but the problem-statement element could not be parsed.' });
    }
    res.json({ success: true, problem });
  } catch (err) { next(err); }
};

/** GET /admin/game/drafts — List all drafts pending review */
const listDrafts = async (req, res, next) => {
  try {
    const drafts = await db('game_questions')
      .where('status', 'draft')
      .orderBy('created_at', 'desc');
    res.render('admin/game-drafts', {
      title:       'Admin — Pending Drafts',
      tables:      [],
      tableName:   null,
      adminTables: adminTablesList(),
      drafts,
    });
  } catch (err) { next(err); }
};

// Static list of admin tables, mirrors TABLE_WHITELIST keys in admin.controller.js,
// so the sidebar links in the import views can navigate back into the standard CRUD.
function adminTablesList() {
  return [
    'users', 'codes', 'code_reviews', 'game_questions',
    'game_attempts', 'user_achievements', 'languages', 'activity_log',
  ];
}

module.exports = {
  showImport,
  searchImport,
  fetchAndImport,
  previewProblem,
  showDraft,
  publishDraft,
  discardDraft,
  listDrafts,
  showCsesImport,
  fetchAndImportCses,
  previewCsesProblem,
};

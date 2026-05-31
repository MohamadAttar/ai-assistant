/**
 * @fileoverview Game Controller
 *
 * Handles the coding challenge game engine — question listing,
 * challenge start, code submission via JDoodle, scoring, and leaderboard.
 * Ports game.php with REAL code execution (replacing naive pattern matching).
 *
 * @module controllers/game
 */

'use strict';

const GameQuestion      = require('../models/GameQuestion');
const GameAttempt       = require('../models/GameAttempt');
const User              = require('../models/User');
// Code execution: swapped from JDoodle to Judge0 CE — no daily quota cap and
// modern runtimes. jdoodle.service.js stays in the tree as a paid fallback.
const jdoodle           = require('../services/judge0.service');
const achievementService = require('../services/achievement.service');
const db                = require('../config/database');

/** GET /game — Challenge list with filters */
const index = async (req, res, next) => {
  try {
    const { difficulty, category, search } = req.query;
    const [questions, categories] = await Promise.all([
      GameQuestion.findAll({ difficulty, category, search }),
      GameQuestion.getCategories(),
    ]);

    // For admins, surface a quick badge showing how many drafts are pending review
    let draftCount = 0;
    if (req.session.role === 'admin') {
      try {
        const [{ count }] = await db('game_questions').where('status', 'draft').count('question_id as count');
        draftCount = parseInt(count, 10) || 0;
      } catch (_) { /* schema may not have status yet */ }
    }

    res.render('game/index', {
      title: 'Coding Challenges',
      questions, categories, query: req.query, draftCount,
    });
  } catch (err) { next(err); }
};

/** GET /game/leaderboard — Top players by points */
const leaderboard = async (req, res, next) => {
  try {
    const isAdmin = req.session.role === 'admin';
    const leaders = await GameAttempt.getLeaderboard(20, { includeAdmins: isAdmin });
    res.render('game/leaderboard', { title: 'Leaderboard', leaders });
  } catch (err) { next(err); }
};

/** GET /game/:id/start — Show challenge detail and code editor */
const start = async (req, res, next) => {
  try {
    const question = await GameQuestion.findById(req.params.id);
    if (!question || (question.status && question.status !== 'active')) {
      return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    }

    // Parse JSON columns (mysql2 may return as string)
    question.test_cases = typeof question.test_cases === 'string' ? JSON.parse(question.test_cases) : question.test_cases;
    question.hints      = typeof question.hints === 'string' ? JSON.parse(question.hints) : (question.hints || []);

    const [alreadySolved, fastestSolvers] = await Promise.all([
      GameAttempt.hasUserSolved(req.session.userId, question.question_id),
      GameAttempt.getFastestSolvers(question.question_id, 5),
    ]);
    const languages = jdoodle.getSupportedLanguages();

    res.render('game/start', {
      title: question.title,
      question,
      alreadySolved,
      languages,
      fastestSolvers,
    });
  } catch (err) { next(err); }
};

/**
 * POST /game/:id/submit — Evaluate submitted code via JDoodle.
 *
 * Flow:
 *  1. Fetch question + parse test_cases JSON
 *  2. Run code against each test case via jdoodle.executeWithTestCases()
 *  3. Calculate score (proportional to passed tests)
 *  4. Record attempt in game_attempts
 *  5. If correct and first solve: update user stats + check achievements
 *  6. Update question attempt counters
 *  7. Respond with JSON result (AJAX endpoint)
 */
const submit = async (req, res, next) => {
  try {
    const { code, language } = req.body;
    const userId             = req.session.userId;
    // Number of hints the user revealed during the attempt (0+)
    const rawHints           = parseInt(req.body.hints_used, 10);
    const hintsUsed          = Number.isFinite(rawHints) && rawHints > 0 ? rawHints : 0;
    // Stopwatch seconds sent by the client. Cap at 24h to guard against
    // bogus values from a browser that's been open all weekend.
    const rawElapsed         = parseInt(req.body.elapsed_seconds, 10);
    const elapsedSeconds     = Number.isFinite(rawElapsed) && rawElapsed >= 0
      ? Math.min(rawElapsed, 86400) : null;

    if (!code || !language) {
      return res.status(400).json({ success: false, error: 'Code and language are required.' });
    }

    const question = await GameQuestion.findById(req.params.id);
    if (!question) return res.status(404).json({ success: false, error: 'Question not found.' });

    const testCases = typeof question.test_cases === 'string'
      ? JSON.parse(question.test_cases)
      : question.test_cases;

    // ── Run code against all test cases via JDoodle ──────────────────────────
    const evalResult = await jdoodle.executeWithTestCases(code, language, testCases);
    const isCorrect  = evalResult.allPassed;
    const baseScore  = isCorrect
      ? question.points
      : Math.floor(question.points * (evalResult.passedTests / evalResult.totalTests));

    // Deduct 15% of question.points per hint used (cap at total hints available, min 0)
    const totalHintsAvailable = Array.isArray(question.hints) ? question.hints.length
      : (typeof question.hints === 'string' ? (JSON.parse(question.hints || '[]') || []).length : 0);
    const cappedHints  = Math.min(hintsUsed, totalHintsAvailable);
    const hintPenalty  = Math.floor(question.points * 0.15 * cappedHints);
    const score        = Math.max(0, baseScore - hintPenalty);

    // ── Record attempt ────────────────────────────────────────────────────────
    const attemptNumber = await GameAttempt.getAttemptNumber(userId, question.question_id);
    await GameAttempt.create({
      user_id:            userId,
      question_id:        question.question_id,
      code_submitted:     code,
      score,
      status:             isCorrect ? 'correct' : 'incorrect',
      passed_tests:       evalResult.passedTests,
      total_tests:        evalResult.totalTests,
      execution_time:     evalResult.totalExecutionTime,
      memory_used:        evalResult.maxMemory,
      attempt_number:     attemptNumber,
      hints_used:         cappedHints,
      solve_time_seconds: elapsedSeconds,
    });

    // ── Award points + check achievements (first solve only) ─────────────────
    let newBadges = [];
    const solveContext = isCorrect ? {
      event: 'challenge_solved',
      solve: {
        allTestsPassed: evalResult.allPassed,
        hintsUsed:      cappedHints,
        executionTime:  evalResult.totalExecutionTime,
      },
    } : { event: 'challenge_attempt' };
    const wasAlreadySolved = await GameAttempt.hasUserSolved(userId, question.question_id);
    // Note: the attempt above is already inserted, so hasUserSolved now returns true.
    // We check if attemptNumber === 1 AND isCorrect to mean "first correct solve".
    if (isCorrect && attemptNumber === 1) {
      await User.incrementSolveStats(userId, score);
      newBadges = await achievementService.checkAndAward(userId, solveContext);
    } else if (isCorrect && !wasAlreadySolved) {
      // Correct but not first attempt — still award points once
      await User.incrementSolveStats(userId, score);
      newBadges = await achievementService.checkAndAward(userId, solveContext);
    } else if (isCorrect) {
      // Already solved before — re-evaluate performance badges only
      newBadges = await achievementService.checkAndAward(userId, solveContext);
    }

    // Update question counters
    await GameQuestion.updateAttemptStats(question.question_id, isCorrect);

    // ── Return JSON result to the client ──────────────────────────────────────
    res.json({
      success:      true,
      correct:      isCorrect,
      score,
      passedTests:  evalResult.passedTests,
      totalTests:   evalResult.totalTests,
      details:      evalResult.details,
      newBadges,
    });

  } catch (err) { next(err); }
};

module.exports = { index, leaderboard, start, submit };

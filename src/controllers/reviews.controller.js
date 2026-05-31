/**
 * @fileoverview Reviews Controller
 *
 * Handles AI code review submission and review history.
 * Ports code_review.php and review_history.php.
 *
 * @module controllers/reviews
 */

'use strict';

const { body, validationResult } = require('express-validator');
const { marked }  = require('marked');
const CodeReview  = require('../models/CodeReview');
const Language    = require('../models/Language');
const aiService   = require('../services/ai-review.service');
const langDetect  = require('../services/language-detect.service');
const achievementService = require('../services/achievement.service');

// Configure marked for safe, clean output
marked.setOptions({
  breaks: true,
  gfm: true,
});

// ── Handlers ──────────────────────────────────────────────────────────────────

/** GET /reviews — Review history list with filters */
const index = async (req, res, next) => {
  try {
    const { language, status } = req.query;
    const [reviews, languages] = await Promise.all([
      CodeReview.findByUser(req.session.userId, { language, status }),
      Language.findAll(),
    ]);
    // Build full language list for the filter dropdown
    const supported = langDetect.getSupportedLanguages();
    const dbNames   = new Set(languages.map((l) => l.name));
    const allNames  = [...new Set([...supported, ...dbNames])].sort();
    res.render('reviews/index', { title: 'Review History', reviews, languages, allLanguages: allNames, query: req.query });
  } catch (err) { next(err); }
};

/** GET /reviews/new — Code review submission form */
const getNew = async (req, res, next) => {
  try {
    const languages = await Language.findAll();
    // Merge DB languages with the full supported list from detector
    const supported = langDetect.getSupportedLanguages();
    const dbNames   = new Set(languages.map((l) => l.name));
    const allNames  = [...new Set([...supported, ...dbNames])].sort();
    res.render('reviews/new', { title: 'New Code Review', languages, allLanguages: allNames });
  } catch (err) { next(err); }
};

/** POST /reviews — Submit code to AI, store result */
const create = [
  body('language').notEmpty().withMessage('Please select a language.'),
  body('code_input').trim().notEmpty().withMessage('Code cannot be empty.'),
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        req.flash('error', errors.array().map((e) => e.msg).join(' '));
        return res.redirect('/reviews/new');
      }

      const { language, code_input, code_id } = req.body;

      // Check if the skip_mismatch flag is set (user confirmed mismatch)
      if (!req.body.skip_mismatch) {
        const langCheck = langDetect.validateLanguage(code_input, language);
        if (!langCheck.match) {
          req.flash('error', langCheck.message);
          return res.redirect('/reviews/new');
        }
      }

      // Call the AI review service
      const result = await aiService.reviewCode(code_input, language);
      if (!result.success) {
        req.flash('error', `AI review failed: ${result.error}`);
        return res.redirect('/reviews/new');
      }

      const [reviewId] = await CodeReview.create({
        user_id:       req.session.userId,
        code_id:       code_id || null,
        language,
        code_input,
        ai_feedback:   result.feedback,
        rating:        result.rating,
        review_status: 'completed',
      });

      // Evaluate review-related badges
      try {
        const newBadges = await achievementService.checkAndAward(req.session.userId, { event: 'review_created' });
        if (newBadges.length) req.flash('success', `New badge earned: ${newBadges.join(', ')}`);
      } catch (achErr) {
        console.error('[reviews] achievement check failed:', achErr.message);
      }

      res.redirect(`/reviews/${reviewId}`);
    } catch (err) { next(err); }
  },
];

/** GET /reviews/:id — View a single review result */
const show = async (req, res, next) => {
  try {
    const review = await CodeReview.findById(req.params.id);
    if (!review) return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    if (review.user_id !== req.session.userId) return res.status(403).render('errors/403', { title: 'Forbidden', message: 'Access denied.' });
    // Convert stored markdown feedback to HTML for rendering
    review.ai_feedback_html = marked.parse(review.ai_feedback || '');
    res.render('reviews/show', { title: 'Review Result', review });
  } catch (err) { next(err); }
};

/** POST /reviews/:id/rate — Update user's rating for a review */
const rate = async (req, res, next) => {
  try {
    const review = await CodeReview.findById(req.params.id);
    if (!review || review.user_id !== req.session.userId) return res.status(403).json({ success: false, error: 'Forbidden' });
    const rating = parseInt(req.body.rating, 10);
    if (rating < 1 || rating > 10) return res.status(400).json({ success: false, error: 'Rating must be 1-10.' });
    await CodeReview.updateRating(review.review_id, rating);
    res.json({ success: true });
  } catch (err) { next(err); }
};

/** POST /reviews/:id/delete — Delete a review (owner only) */
const deleteReview = async (req, res, next) => {
  try {
    const review = await CodeReview.findById(req.params.id);
    if (!review || review.user_id !== req.session.userId) {
      req.flash('error', 'Review not found or access denied.');
      return res.redirect('/reviews');
    }
    await CodeReview.delete(review.review_id);
    req.flash('success', 'Review deleted.');
    res.redirect('/reviews');
  } catch (err) { next(err); }
};

module.exports = { index, getNew, create, show, rate, delete: deleteReview };

'use strict';

/**
 * @fileoverview Global Search Controller
 *
 * Searches across all major content types for a logged-in user:
 *   - User's own code snippets (by title)
 *   - Public code snippets from all users (by title)
 *   - Game questions (by title and description)
 *   - Lectures (by title and description, active only)
 *   - User's own code reviews (by language)
 *
 * Each category returns at most 5 results.
 *
 * @module controllers/search
 */

const db = require('../config/database');

const PER_CATEGORY_LIMIT = 5;

/** GET /search?q=term — Render grouped results page */
const index = async (req, res, next) => {
  try {
    const rawQuery = (req.query.q || '').trim();
    if (!rawQuery) {
      return res.render('search/results', {
        title: 'Search',
        query: '',
        results: { mySnippets: [], publicSnippets: [], questions: [], lectures: [], reviews: [] },
      });
    }

    const like = `%${rawQuery}%`;
    const userId = req.session.userId;

    const [mySnippets, publicSnippets, questions, lectures, reviews] = await Promise.all([
      db('codes')
        .where('user_id', userId)
        .andWhere('title', 'like', like)
        .orderBy('created_at', 'desc')
        .limit(PER_CATEGORY_LIMIT),
      db('codes')
        .leftJoin('users', 'codes.user_id', 'users.user_id')
        .where('codes.is_public', 1)
        .andWhere('codes.title', 'like', like)
        .select('codes.code_id', 'codes.title', 'codes.language', 'users.full_name as owner_name')
        .orderBy('codes.created_at', 'desc')
        .limit(PER_CATEGORY_LIMIT),
      db('game_questions')
        .where(function () {
          this.where('status', 'active').orWhereNull('status');
        })
        .andWhere(function () {
          this.where('title', 'like', like).orWhere('description', 'like', like);
        })
        .select('question_id', 'title', 'difficulty_level', 'category', 'points')
        .orderBy('points', 'asc')
        .limit(PER_CATEGORY_LIMIT),
      db('lectures')
        .where('is_active', 1)
        .andWhere(function () {
          this.where('title', 'like', like).orWhere('description', 'like', like);
        })
        .select('id', 'title', 'description', 'icon', 'color')
        .orderBy('created_at', 'desc')
        .limit(PER_CATEGORY_LIMIT),
      db('code_reviews')
        .where('user_id', userId)
        .andWhere('language', 'like', like)
        .select('review_id', 'language', 'review_status', 'created_at')
        .orderBy('created_at', 'desc')
        .limit(PER_CATEGORY_LIMIT),
    ]);

    res.render('search/results', {
      title: `Search: ${rawQuery}`,
      query: rawQuery,
      results: { mySnippets, publicSnippets, questions, lectures, reviews },
    });
  } catch (err) { next(err); }
};

module.exports = { index };

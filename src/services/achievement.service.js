'use strict';
const db = require('../config/database');

const BADGE_CATALOG = [
  // Solve count badges
  { type: 'first_solve',    name: 'First Blood',     description: 'Solve your first challenge',         icon: 'fas fa-flag',         color: '#ff6b6b', target: 1,   category: 'solves' },
  { type: 'ten_solves',     name: 'Getting Started', description: 'Solve 10 challenges',                icon: 'fas fa-fire',         color: '#ffa726', target: 10,  category: 'solves' },
  { type: 'fifty_solves',   name: 'Problem Solver',  description: 'Solve 50 challenges',                icon: 'fas fa-trophy',       color: '#66bb6a', target: 50,  category: 'solves' },
  { type: 'hundred_solves', name: 'Code Master',     description: 'Solve 100 challenges',               icon: 'fas fa-crown',        color: '#ab47bc', target: 100, category: 'solves' },
  // Streak badges
  { type: 'streak_3',       name: 'On a Roll',       description: 'Maintain a 3-day solve streak',      icon: 'fas fa-bolt',         color: '#42a5f5', target: 3,   category: 'streak' },
  { type: 'streak_7',       name: 'Unstoppable',     description: 'Maintain a 7-day solve streak',      icon: 'fas fa-meteor',       color: '#ef5350', target: 7,   category: 'streak' },
  // Review badges (counted from code_reviews)
  { type: 'first_review',   name: 'Code Critic',     description: 'Submit your first AI code review',   icon: 'fas fa-search',       color: '#26c6da', target: 1,   category: 'reviews' },
  { type: 'ten_reviews',    name: 'Review Addict',   description: 'Submit 10 AI code reviews',          icon: 'fas fa-comments',     color: '#00897b', target: 10,  category: 'reviews' },
  // Snippet badges (counted from codes)
  { type: 'first_snippet',  name: 'Snippet Saver',   description: 'Save your first code snippet',       icon: 'fas fa-save',         color: '#9ccc65', target: 1,   category: 'snippets' },
  { type: 'twenty_snippets', name: 'Code Hoarder',   description: 'Save 20 code snippets',              icon: 'fas fa-database',     color: '#558b2f', target: 20,  category: 'snippets' },
  // Performance badges (event-driven, evaluated when a solve happens)
  { type: 'perfect_score',  name: 'Flawless',        description: 'Get 100% on a challenge with no hints used', icon: 'fas fa-gem', color: '#f06292', target: 1, category: 'performance' },
  { type: 'speed_demon',    name: 'Speed Demon',     description: 'Solve a challenge in under 30 seconds', icon: 'fas fa-tachometer-alt', color: '#ff7043', target: 1, category: 'performance' },
];

async function awardBadge(userId, badge, progress) {
  const existing = await db('user_achievements').where({ user_id: userId, badge_type: badge.type }).first();
  if (existing && existing.is_earned) return false;
  const data = { progress, progress_target: badge.target, is_earned: true, earned_date: db.fn.now() };
  if (existing) await db('user_achievements').where({ user_id: userId, badge_type: badge.type }).update(data);
  else await db('user_achievements').insert({ user_id: userId, badge_type: badge.type, badge_name: badge.name, badge_description: badge.description, badge_icon: badge.icon, badge_color: badge.color, ...data });
  return true;
}

async function updateProgress(userId, badge, progress) {
  const existing = await db('user_achievements').where({ user_id: userId, badge_type: badge.type }).first();
  if (existing) await db('user_achievements').where({ user_id: userId, badge_type: badge.type }).update({ progress });
  else await db('user_achievements').insert({ user_id: userId, badge_type: badge.type, badge_name: badge.name, badge_description: badge.description, badge_icon: badge.icon, badge_color: badge.color, progress, progress_target: badge.target, is_earned: false });
}

/**
 * Evaluates all applicable badges for the user and awards any newly earned.
 * Pass `context` to enable event-triggered evaluation (reviews, snippets, performance).
 *
 * @param {number} userId
 * @param {Object} [context]
 * @param {string} [context.event] - 'review_created' | 'snippet_created' | 'challenge_solved'
 * @param {Object} [context.solve] - For 'challenge_solved': { allTestsPassed, hintsUsed, executionTime }
 * @returns {Promise<string[]>} Names of newly awarded badges
 */
async function checkAndAward(userId, context = {}) {
  const user = await db('users').where('user_id', userId).select('total_solved', 'current_streak').first();
  if (!user) return [];

  // Counts from related tables — evaluated lazily, only when needed
  let reviewCount  = null;
  let snippetCount = null;

  const newBadges = [];

  for (const badge of BADGE_CATALOG) {
    let curr;
    let shouldAward = false;
    let shouldTrack = true;

    if (badge.category === 'solves') {
      curr = user.total_solved;
      shouldAward = curr >= badge.target;
    } else if (badge.category === 'streak') {
      curr = user.current_streak;
      shouldAward = curr >= badge.target;
    } else if (badge.category === 'reviews') {
      if (reviewCount === null) {
        const [row] = await db('code_reviews').where('user_id', userId).count('review_id as count');
        reviewCount = parseInt(row.count, 10) || 0;
      }
      curr = reviewCount;
      shouldAward = curr >= badge.target;
    } else if (badge.category === 'snippets') {
      if (snippetCount === null) {
        const [row] = await db('codes').where('user_id', userId).count('code_id as count');
        snippetCount = parseInt(row.count, 10) || 0;
      }
      curr = snippetCount;
      shouldAward = curr >= badge.target;
    } else if (badge.category === 'performance') {
      // Only evaluate on a challenge_solved event
      if (context.event !== 'challenge_solved' || !context.solve) {
        shouldTrack = false;
      } else {
        const s = context.solve;
        if (badge.type === 'perfect_score') {
          shouldAward = !!s.allTestsPassed && (s.hintsUsed || 0) === 0;
        } else if (badge.type === 'speed_demon') {
          shouldAward = !!s.allTestsPassed && typeof s.executionTime === 'number' && s.executionTime > 0 && s.executionTime < 30;
        }
        curr = shouldAward ? 1 : 0;
      }
    }

    if (shouldAward) {
      if (await awardBadge(userId, badge, curr)) newBadges.push(badge.name);
    } else if (shouldTrack && typeof curr === 'number') {
      await updateProgress(userId, badge, curr);
    }
  }
  return newBadges;
}

async function getUserBadges(userId) {
  return db('user_achievements').where('user_id', userId).orderBy('is_earned', 'desc').orderBy('earned_date', 'desc');
}

module.exports = { checkAndAward, awardBadge, getUserBadges, BADGE_CATALOG };

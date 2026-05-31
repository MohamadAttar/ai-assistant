'use strict';

/**
 * Streak reminder service — finds users with an active streak who haven't
 * solved any challenge today and emails them a "your streak is at risk"
 * reminder. Intended to be triggered once per day (cron / scheduler).
 */

const db           = require('../config/database');
const emailService = require('./email.service');

/**
 * Sends a reminder email to one user.
 * Pure wrapper around emailService — kept exported so it can be reused
 * for ad-hoc test sends.
 *
 * @param {Object} user - { user_id, full_name, email, current_streak }
 * @returns {Promise<{success:boolean, error?:string}>}
 */
async function sendStreakReminder(user) {
  if (!user || !user.email) return { success: false, error: 'No email on user.' };
  return emailService.sendStreakReminderEmail(user.email, user.full_name, user.current_streak || 0);
}

/**
 * Finds users with current_streak >= 1 who have not solved a challenge today,
 * and emails each one a reminder. Returns summary stats.
 *
 * @returns {Promise<{checked:number, sent:number, failed:number, skipped:number, details:Array}>}
 */
async function sendDailyStreakReminders() {
  const summary = { checked: 0, sent: 0, failed: 0, skipped: 0, details: [] };

  const users = await db('users')
    .where('current_streak', '>=', 1)
    .select('user_id', 'full_name', 'email', 'current_streak');

  // MySQL DATE() compares date portion only — works across the user's day.
  for (const user of users) {
    summary.checked += 1;
    try {
      const [{ count }] = await db('game_attempts')
        .where({ user_id: user.user_id, status: 'correct' })
        .andWhereRaw('DATE(attempt_time) = CURRENT_DATE()')
        .count('attempt_id as count');

      if (parseInt(count, 10) > 0) {
        summary.skipped += 1;
        summary.details.push({ user_id: user.user_id, status: 'skipped', reason: 'already solved today' });
        continue;
      }

      const result = await sendStreakReminder(user);
      if (result.success) {
        summary.sent += 1;
        summary.details.push({ user_id: user.user_id, status: 'sent' });
      } else {
        summary.failed += 1;
        summary.details.push({ user_id: user.user_id, status: 'failed', error: result.error });
      }
    } catch (err) {
      summary.failed += 1;
      summary.details.push({ user_id: user.user_id, status: 'failed', error: err.message });
    }
  }

  return summary;
}

module.exports = { sendStreakReminder, sendDailyStreakReminders };

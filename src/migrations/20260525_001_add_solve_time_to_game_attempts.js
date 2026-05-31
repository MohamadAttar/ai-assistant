'use strict';

/**
 * Adds `solve_time_seconds` to game_attempts — the wall-clock seconds
 * between opening the challenge and clicking Submit, sent from the
 * client-side stopwatch. Used by the per-question fastest-solvers list.
 *
 * Distinct from `execution_time` (JDoodle CPU time for one run).
 */

exports.up = async function (knex) {
  const has = await knex.schema.hasColumn('game_attempts', 'solve_time_seconds');
  if (!has) {
    await knex.schema.alterTable('game_attempts', (t) => {
      t.integer('solve_time_seconds').unsigned().nullable().after('memory_used');
    });
  }
};

exports.down = async function (knex) {
  const has = await knex.schema.hasColumn('game_attempts', 'solve_time_seconds');
  if (has) {
    await knex.schema.alterTable('game_attempts', (t) => {
      t.dropColumn('solve_time_seconds');
    });
  }
};

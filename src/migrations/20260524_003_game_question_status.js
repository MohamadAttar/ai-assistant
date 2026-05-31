'use strict';

exports.up = async function (knex) {
  const hasStatus     = await knex.schema.hasColumn('game_questions', 'status');
  const hasSource     = await knex.schema.hasColumn('game_questions', 'source');
  const hasCfId       = await knex.schema.hasColumn('game_questions', 'codeforces_id');

  await knex.schema.alterTable('game_questions', (t) => {
    if (!hasStatus) t.enu('status', ['active', 'draft']).defaultTo('active').after('total_attempts');
    if (!hasSource) t.string('source', 50).defaultTo('manual').after('status');
    if (!hasCfId)   t.string('codeforces_id', 20).nullable().after('source');
  });

  // Backfill existing rows
  if (!hasStatus) await knex('game_questions').whereNull('status').update({ status: 'active' });
  if (!hasSource) await knex('game_questions').whereNull('source').update({ source: 'manual' });
};

exports.down = async function (knex) {
  const hasCfId   = await knex.schema.hasColumn('game_questions', 'codeforces_id');
  const hasSource = await knex.schema.hasColumn('game_questions', 'source');
  const hasStatus = await knex.schema.hasColumn('game_questions', 'status');
  await knex.schema.alterTable('game_questions', (t) => {
    if (hasCfId)   t.dropColumn('codeforces_id');
    if (hasSource) t.dropColumn('source');
    if (hasStatus) t.dropColumn('status');
  });
};

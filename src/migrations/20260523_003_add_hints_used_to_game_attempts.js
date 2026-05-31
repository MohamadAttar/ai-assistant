'use strict';

exports.up = async function (knex) {
  const hasColumn = await knex.schema.hasColumn('game_attempts', 'hints_used');
  if (!hasColumn) {
    await knex.schema.alterTable('game_attempts', (t) => {
      t.integer('hints_used').unsigned().defaultTo(0).after('attempt_number');
    });
  }
};

exports.down = async function (knex) {
  const hasColumn = await knex.schema.hasColumn('game_attempts', 'hints_used');
  if (hasColumn) {
    await knex.schema.alterTable('game_attempts', (t) => {
      t.dropColumn('hints_used');
    });
  }
};

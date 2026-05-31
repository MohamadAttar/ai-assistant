'use strict';

exports.up = async function (knex) {
  const exists = await knex.schema.hasTable('lecture_qa_history');
  if (exists) return;
  await knex.schema.createTable('lecture_qa_history', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.integer('lecture_id').unsigned().notNullable();
    t.text('question').notNullable();
    t.specificType('answer', 'LONGTEXT').notNullable();
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'lecture_id']);
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
    t.foreign('lecture_id').references('id').inTable('lectures').onDelete('CASCADE');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('lecture_qa_history');
};

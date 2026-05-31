'use strict';

exports.up = async function (knex) {
  const exists = await knex.schema.hasTable('password_resets');
  if (exists) return;
  await knex.schema.createTable('password_resets', (t) => {
    t.increments('id').primary();
    t.string('email', 100).notNullable();
    t.string('token', 64).notNullable();
    t.datetime('expires_at').notNullable();
    t.boolean('used').defaultTo(false);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index('email');
    t.index('token');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('password_resets');
};

'use strict';

exports.up = async function (knex) {
  await knex.schema.createTable('lectures', (t) => {
    t.increments('id').primary();
    t.string('title', 255).notNullable();
    t.text('description');
    t.string('icon', 100).defaultTo('fa-book');
    t.string('color', 7).defaultTo('#6C63FF');
    t.integer('created_by').unsigned().nullable();
    t.boolean('is_active').defaultTo(true);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index('is_active');
    t.foreign('created_by').references('user_id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('lecture_sources', (t) => {
    t.increments('id').primary();
    t.integer('lecture_id').unsigned().notNullable();
    t.string('filename', 255).notNullable();
    t.string('filepath', 500).notNullable();
    t.integer('file_size').unsigned().defaultTo(0);
    t.specificType('extracted_text', 'LONGTEXT');
    t.integer('uploaded_by').unsigned().nullable();
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index('lecture_id');
    t.foreign('lecture_id').references('id').inTable('lectures').onDelete('CASCADE');
    t.foreign('uploaded_by').references('user_id').inTable('users').onDelete('SET NULL');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('lecture_sources');
  await knex.schema.dropTableIfExists('lectures');
};

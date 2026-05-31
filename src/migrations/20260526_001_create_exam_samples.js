'use strict';

/**
 * Exam Hub: admin-uploaded sample midterms / finals that students use
 * to generate AI-driven practice questions.
 *
 *   exam_samples           — one row per sample exam (midterm / final / etc.)
 *   exam_sample_sources    — uploaded PDF/DOCX/etc. files attached to a sample
 *   exam_generated_papers  — cached AI-generated practice question sets
 */
exports.up = async function (knex) {
  await knex.schema.createTable('exam_samples', (t) => {
    t.increments('id').primary();
    t.string('title', 255).notNullable();
    t.text('description');
    t.enu('exam_type', ['midterm', 'final', 'quiz', 'other']).defaultTo('midterm');
    t.string('subject', 120).nullable();
    t.string('icon', 100).defaultTo('fa-file-signature');
    t.string('color', 7).defaultTo('#F59E0B');
    t.integer('created_by').unsigned().nullable();
    t.boolean('is_active').defaultTo(true);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index('is_active');
    t.index('exam_type');
    t.foreign('created_by').references('user_id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('exam_sample_sources', (t) => {
    t.increments('id').primary();
    t.integer('exam_sample_id').unsigned().notNullable();
    t.string('filename', 255).notNullable();
    t.string('filepath', 500).notNullable();
    t.integer('file_size').unsigned().defaultTo(0);
    t.specificType('extracted_text', 'LONGTEXT');
    t.integer('uploaded_by').unsigned().nullable();
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index('exam_sample_id');
    t.foreign('exam_sample_id').references('id').inTable('exam_samples').onDelete('CASCADE');
    t.foreign('uploaded_by').references('user_id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('exam_generated_papers', (t) => {
    t.increments('id').primary();
    t.integer('exam_sample_id').unsigned().notNullable();
    t.integer('user_id').unsigned().notNullable();
    t.specificType('questions_json', 'LONGTEXT'); // serialized practice paper
    t.integer('question_count').unsigned().defaultTo(0);
    t.enu('difficulty', ['easy', 'medium', 'hard', 'mixed']).defaultTo('mixed');
    t.string('focus_topic', 255).nullable();
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'exam_sample_id']);
    t.foreign('exam_sample_id').references('id').inTable('exam_samples').onDelete('CASCADE');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('exam_generated_papers');
  await knex.schema.dropTableIfExists('exam_sample_sources');
  await knex.schema.dropTableIfExists('exam_samples');
};

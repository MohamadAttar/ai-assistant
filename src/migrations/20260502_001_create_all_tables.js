'use strict';

exports.up = async function (knex) {
  await knex.schema.createTable('users', (t) => {
    t.increments('user_id').primary();
    t.string('full_name', 100).notNullable();
    t.string('email', 100).notNullable();
    t.string('password', 255).notNullable();
    t.enu('role', ['member', 'admin']).defaultTo('member');
    t.integer('total_points').unsigned().defaultTo(0);
    t.integer('total_solved').unsigned().defaultTo(0);
    t.integer('current_streak').unsigned().defaultTo(0);
    t.integer('best_streak').unsigned().defaultTo(0);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.unique('email');
  });
  await knex.schema.createTable('languages', (t) => {
    t.increments('language_id').primary();
    t.string('name', 50).notNullable();
    t.text('description');
    t.unique('name');
  });
  await knex.schema.createTable('codes', (t) => {
    t.increments('code_id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.string('title', 100).notNullable();
    t.string('language', 50).notNullable();
    t.text('description');
    t.specificType('code_content', 'LONGTEXT').notNullable();
    t.boolean('is_public').defaultTo(false);
    t.integer('views').unsigned().defaultTo(0);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index('user_id'); t.index('language');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
  });
  await knex.schema.createTable('code_reviews', (t) => {
    t.increments('review_id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.integer('code_id').unsigned().nullable();
    t.string('language', 50).notNullable();
    t.specificType('code_input', 'LONGTEXT').notNullable();
    t.specificType('ai_feedback', 'LONGTEXT').notNullable();
    t.integer('rating').nullable();
    t.enu('review_status', ['pending', 'completed', 'archived']).defaultTo('completed');
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index('user_id'); t.index('code_id'); t.index('review_status');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
    t.foreign('code_id').references('code_id').inTable('codes').onDelete('SET NULL');
  });
  await knex.schema.createTable('game_questions', (t) => {
    t.increments('question_id').primary();
    t.string('title', 150).notNullable();
    t.text('description').notNullable();
    t.text('sample_input'); t.text('sample_output');
    t.json('test_cases').notNullable(); t.json('hints');
    t.integer('points').unsigned().defaultTo(100);
    t.enu('difficulty_level', ['easy', 'medium', 'hard']).defaultTo('medium');
    t.string('category', 100); t.integer('time_limit').unsigned().defaultTo(60);
    t.specificType('code_input', 'LONGTEXT');
    t.integer('successful_attempts').unsigned().defaultTo(0);
    t.integer('total_attempts').unsigned().defaultTo(0);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  });
  await knex.schema.createTable('game_attempts', (t) => {
    t.increments('attempt_id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.integer('question_id').unsigned().notNullable();
    t.specificType('code_submitted', 'LONGTEXT').notNullable();
    t.integer('score').unsigned().defaultTo(0);
    t.enu('status', ['correct', 'incorrect']).defaultTo('incorrect');
    t.integer('passed_tests').unsigned().defaultTo(0);
    t.integer('total_tests').unsigned().defaultTo(0);
    t.decimal('execution_time', 10, 3).defaultTo(0.000);
    t.integer('memory_used').unsigned().defaultTo(0);
    t.integer('attempt_number').unsigned().defaultTo(1);
    t.datetime('attempt_time').defaultTo(knex.fn.now());
    t.index('user_id'); t.index('question_id');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
    t.foreign('question_id').references('question_id').inTable('game_questions').onDelete('CASCADE');
  });
  await knex.schema.createTable('user_achievements', (t) => {
    t.increments('achievement_id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.string('badge_type', 100).notNullable();
    t.string('badge_name', 150).notNullable();
    t.text('badge_description');
    t.string('badge_icon', 100); t.string('badge_color', 7).defaultTo('#6366f1');
    t.integer('progress').unsigned().defaultTo(0);
    t.integer('progress_target').unsigned().defaultTo(100);
    t.boolean('is_earned').defaultTo(false);
    t.datetime('earned_date').nullable();
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.datetime('updated_at').defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.unique(['user_id', 'badge_type'], { indexName: 'unique_badge' });
    t.index('user_id'); t.index('badge_type'); t.index('is_earned');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
  });
  await knex.schema.createTable('activity_log', (t) => {
    t.increments('log_id').primary();
    t.integer('user_id').unsigned().notNullable();
    t.string('action', 255).notNullable();
    t.string('page_name', 100);
    t.specificType('details', 'LONGTEXT');
    t.string('ip_address', 45);
    t.datetime('created_at').defaultTo(knex.fn.now());
    t.index('user_id'); t.index('created_at');
    t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('activity_log');
  await knex.schema.dropTableIfExists('user_achievements');
  await knex.schema.dropTableIfExists('game_attempts');
  await knex.schema.dropTableIfExists('game_questions');
  await knex.schema.dropTableIfExists('code_reviews');
  await knex.schema.dropTableIfExists('codes');
  await knex.schema.dropTableIfExists('languages');
  await knex.schema.dropTableIfExists('users');
};

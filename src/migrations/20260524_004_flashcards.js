'use strict';

exports.up = async function (knex) {
  const hasDecks = await knex.schema.hasTable('flashcard_decks');
  if (!hasDecks) {
    await knex.schema.createTable('flashcard_decks', (t) => {
      t.increments('id').primary();
      t.integer('user_id').unsigned().notNullable();
      t.integer('lecture_id').unsigned().notNullable();
      t.integer('card_count').unsigned().defaultTo(0);
      t.datetime('generated_at').defaultTo(knex.fn.now());
      t.unique(['user_id', 'lecture_id'], { indexName: 'unique_user_lecture_deck' });
      t.index('user_id');
      t.index('lecture_id');
      t.foreign('user_id').references('user_id').inTable('users').onDelete('CASCADE');
      t.foreign('lecture_id').references('id').inTable('lectures').onDelete('CASCADE');
    });
  }

  const hasCards = await knex.schema.hasTable('flashcards');
  if (!hasCards) {
    await knex.schema.createTable('flashcards', (t) => {
      t.increments('id').primary();
      t.integer('deck_id').unsigned().notNullable();
      t.text('front').notNullable();
      t.text('back').notNullable();
      t.boolean('mastered').defaultTo(false);
      t.integer('position').unsigned().defaultTo(0);
      t.datetime('created_at').defaultTo(knex.fn.now());
      t.index('deck_id');
      t.foreign('deck_id').references('id').inTable('flashcard_decks').onDelete('CASCADE');
    });
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('flashcards');
  await knex.schema.dropTableIfExists('flashcard_decks');
};

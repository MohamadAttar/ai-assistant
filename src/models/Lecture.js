'use strict';

const db = require('../config/database');

const TABLE = 'lectures';

const Lecture = {
  findAll() {
    return db(TABLE)
      .leftJoin('lecture_sources', 'lectures.id', 'lecture_sources.lecture_id')
      .select(
        'lectures.*',
        db.raw('COUNT(lecture_sources.id) as source_count'),
      )
      .groupBy('lectures.id')
      .orderBy('lectures.created_at', 'desc');
  },

  findActive() {
    return db(TABLE)
      .leftJoin('lecture_sources', 'lectures.id', 'lecture_sources.lecture_id')
      .where('lectures.is_active', true)
      .select(
        'lectures.*',
        db.raw('COUNT(lecture_sources.id) as source_count'),
      )
      .groupBy('lectures.id')
      .orderBy('lectures.created_at', 'desc');
  },

  findById(id) {
    return db(TABLE).where('id', id).first();
  },

  async findByIdWithSources(id) {
    const lecture = await db(TABLE).where('id', id).first();
    if (!lecture) return null;
    lecture.sources = await db('lecture_sources')
      .where('lecture_id', id)
      .select(
        'id', 'filename', 'filepath', 'file_size', 'created_at',
        db.raw('CHAR_LENGTH(COALESCE(extracted_text, "")) as extracted_chars'),
      )
      .orderBy('created_at', 'asc');
    return lecture;
  },

  create(data) {
    return db(TABLE).insert(data);
  },

  update(id, data) {
    return db(TABLE).where('id', id).update(data);
  },

  delete(id) {
    return db(TABLE).where('id', id).delete();
  },
};

module.exports = Lecture;

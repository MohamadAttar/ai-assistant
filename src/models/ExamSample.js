'use strict';

const db = require('../config/database');

const TABLE   = 'exam_samples';
const SOURCES = 'exam_sample_sources';

const ExamSample = {
  findAll() {
    return db(TABLE)
      .leftJoin(SOURCES, `${TABLE}.id`, `${SOURCES}.exam_sample_id`)
      .select(
        `${TABLE}.*`,
        db.raw(`COUNT(${SOURCES}.id) as source_count`),
      )
      .groupBy(`${TABLE}.id`)
      .orderBy(`${TABLE}.created_at`, 'desc');
  },

  findActive() {
    return db(TABLE)
      .leftJoin(SOURCES, `${TABLE}.id`, `${SOURCES}.exam_sample_id`)
      .where(`${TABLE}.is_active`, true)
      .select(
        `${TABLE}.*`,
        db.raw(`COUNT(${SOURCES}.id) as source_count`),
      )
      .groupBy(`${TABLE}.id`)
      .orderBy(`${TABLE}.created_at`, 'desc');
  },

  findById(id) {
    return db(TABLE).where('id', id).first();
  },

  async findByIdWithSources(id) {
    const sample = await db(TABLE).where('id', id).first();
    if (!sample) return null;
    sample.sources = await db(SOURCES)
      .where('exam_sample_id', id)
      .select(
        'id', 'filename', 'filepath', 'file_size', 'created_at',
        db.raw('CHAR_LENGTH(COALESCE(extracted_text, "")) as extracted_chars'),
      )
      .orderBy('created_at', 'asc');
    return sample;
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

const ExamSampleSource = {
  create(data) {
    return db(SOURCES).insert(data);
  },

  findById(id) {
    return db(SOURCES).where('id', id).first();
  },

  findBySampleId(sampleId) {
    return db(SOURCES).where('exam_sample_id', sampleId).orderBy('created_at', 'asc');
  },

  delete(id) {
    return db(SOURCES).where('id', id).delete();
  },
};

module.exports = { ExamSample, ExamSampleSource };

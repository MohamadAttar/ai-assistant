'use strict';

const db = require('../config/database');

const TABLE = 'lecture_sources';

const LectureSource = {
  create(data) {
    return db(TABLE).insert(data);
  },

  findById(id) {
    return db(TABLE).where('id', id).first();
  },

  findByLectureId(lectureId) {
    return db(TABLE)
      .where('lecture_id', lectureId)
      .select('id', 'filename', 'filepath', 'file_size', 'created_at')
      .orderBy('created_at', 'asc');
  },

  delete(id) {
    return db(TABLE).where('id', id).delete();
  },

  async getTextForLecture(lectureId) {
    const rows = await db(TABLE)
      .where('lecture_id', lectureId)
      .select('filename', 'extracted_text')
      .orderBy('created_at', 'asc');

    return rows
      .filter((r) => r.extracted_text && r.extracted_text.trim())
      .map((r) => `=== Source: ${r.filename} ===\n${r.extracted_text}`)
      .join('\n\n');
  },
};

module.exports = LectureSource;

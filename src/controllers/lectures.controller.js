'use strict';

const fs            = require('fs');
const os            = require('os');
const path          = require('path');
const { execSync }  = require('child_process');
const { parseOffice } = require('officeparser');
const db            = require('../config/database');
const { marked }    = require('marked');

const Lecture       = require('../models/Lecture');
const LectureSource = require('../models/LectureSource');
const lectureAi     = require('../services/lecture-ai.service');

marked.setOptions({ breaks: true, gfm: true });

// --- Helpers ---

function tryLibreOfficeToText(absPath) {
  const tmpDir = os.tmpdir();
  try {
    execSync(`soffice --headless --convert-to txt "${absPath}" --outdir "${tmpDir}"`, {
      stdio: ['ignore', 'ignore', 'ignore'],
      timeout: 30000,
    });
    const baseNoExt = path.basename(absPath, path.extname(absPath));
    const txtPath   = path.join(tmpDir, `${baseNoExt}.txt`);
    if (!fs.existsSync(txtPath)) return '';
    const text = fs.readFileSync(txtPath, 'utf8');
    try { fs.unlinkSync(txtPath); } catch (_) {}
    return (text || '').trim();
  } catch (_err) {
    return '';
  }
}

/**
 * Normalize whatever `officeparser` returns into a plain string.
 * officeparser v7 returns an object with `.toText()`; v6 returned a string.
 * Calling `.trim()` on the v7 object throws, silently producing empty text.
 */
function officeParserResultToString(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  if (typeof result.toText === 'function') return result.toText() || '';
  if (typeof result.content === 'string')  return result.content;
  return '';
}

async function extractTextFromFile(absPath) {
  const ext = path.extname(absPath).toLowerCase();

  if (ext === '.txt' || ext === '.md') {
    return fs.readFileSync(absPath, 'utf8').trim();
  }

  if (ext === '.ppt') {
    let pptText = '';
    try { pptText = officeParserResultToString(await parseOffice(absPath)).trim(); } catch (_) {}
    if (!pptText) pptText = tryLibreOfficeToText(absPath);
    return pptText || '';
  }

  const result = await parseOffice(absPath);
  return officeParserResultToString(result).trim();
}

function iconForFilename(filename) {
  const ext = (filename.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  switch (ext) {
    case 'pdf':                            return { icon: 'fa-file-pdf',        color: '#dc3545' };
    case 'docx': case 'doc': case 'odt':  return { icon: 'fa-file-word',       color: '#2b579a' };
    case 'pptx': case 'ppt': case 'odp':  return { icon: 'fa-file-powerpoint', color: '#d24726' };
    case 'xlsx': case 'xls': case 'ods':  return { icon: 'fa-file-excel',      color: '#107c41' };
    case 'txt': case 'md':                return { icon: 'fa-file-lines',       color: '#6c757d' };
    default:                              return { icon: 'fa-file',             color: '#6c757d' };
  }
}

async function extractAndStorePdf(file, lectureId, userId) {
  let extractedText = '';
  let extractError  = null;
  try {
    extractedText = await extractTextFromFile(file.path);
  } catch (err) {
    extractError = err.message || String(err);
    console.error('[lectures] file parse failed for', file.originalname, ':', extractError);
  }

  const relPath = path.posix.join('uploads', 'lectures', path.basename(file.path));
  await LectureSource.create({
    lecture_id:     lectureId,
    filename:       file.originalname,
    filepath:       relPath,
    file_size:      file.size,
    extracted_text: extractedText,
    uploaded_by:    userId,
  });

  const ext = path.extname(file.originalname).toLowerCase();
  return { chars: extractedText.length, error: extractError, filename: file.originalname, ext };
}

function failHintFor(filename, ext) {
  if (ext === '.ppt')  return `Could not extract text from "${filename}". Old .ppt format has limited support -- please convert to .pptx and re-upload.`;
  if (ext === '.pdf')  return `Could not extract text from "${filename}". Likely a scanned image PDF -- run OCR on it first, then re-upload.`;
  return `Could not extract text from "${filename}". Try re-uploading or converting to PDF or DOCX.`;
}

function buildUploadFlash(results) {
  if (!results.length) return null;
  const ok   = results.filter((r) => r.chars > 0);
  const fail = results.filter((r) => r.chars === 0);
  const parts = [];
  if (ok.length) {
    parts.push(`${ok.length} file${ok.length === 1 ? '' : 's'} processed (${ok.reduce((s, r) => s + r.chars, 0).toLocaleString()} chars extracted).`);
  }
  if (fail.length) {
    parts.push(fail.map((r) => failHintFor(r.filename, r.ext || path.extname(r.filename).toLowerCase())).join(' '));
  }
  return { success: ok.length > 0 && fail.length === 0, message: parts.join(' ') };
}

function safeUnlink(absPath) {
  try { if (fs.existsSync(absPath)) fs.unlinkSync(absPath); }
  catch (err) { console.error('[lectures] unlink failed:', err.message); }
}

function sourceAbsolutePath(filepath) {
  return path.join(__dirname, '..', '..', 'public', filepath.replace(/^\/+/, ''));
}

async function loadLectureText(lectureId) {
  const rows = await db('lecture_sources')
    .where('lecture_id', lectureId)
    .select('id', 'filename', 'filepath', 'extracted_text')
    .orderBy('created_at', 'asc');

  for (const r of rows) {
    if (r.extracted_text && r.extracted_text.trim()) continue;
    const absPath = sourceAbsolutePath(r.filepath);
    if (!fs.existsSync(absPath)) continue;
    try {
      const text = await extractTextFromFile(absPath);
      if (text.length > 0) {
        await db('lecture_sources').where('id', r.id).update({ extracted_text: text });
        r.extracted_text = text;
        console.log('[lectures] auto-recovered text for source', r.id, '(', text.length, 'chars)');
      }
    } catch (err) {
      console.error('[lectures] auto-recover failed for', r.filename, ':', err.message);
    }
  }

  return rows
    .filter((r) => r.extracted_text && r.extracted_text.trim())
    .map((r) => `=== Source: ${r.filename} ===\n${r.extracted_text}`)
    .join('\n\n');
}

// --- Student-facing handlers ---

const index = async (req, res, next) => {
  try {
    const lectures = await Lecture.findActive();
    if (req.session.userId && lectures.length) {
      const deckRows = await db('flashcard_decks')
        .where('user_id', req.session.userId)
        .whereIn('lecture_id', lectures.map((l) => l.id))
        .select('lecture_id', 'card_count');
      const byLecture = new Map(deckRows.map((r) => [r.lecture_id, r.card_count]));
      lectures.forEach((l) => { l.deck_card_count = byLecture.get(l.id) || 0; });
    }
    res.render('lectures/index', { title: 'Lectures', lectures });
  } catch (err) { next(err); }
};

const show = async (req, res, next) => {
  try {
    const lecture = await Lecture.findByIdWithSources(req.params.id);
    if (!lecture || !lecture.is_active) {
      return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    }
    res.render('lectures/show', { title: lecture.title, lecture });
  } catch (err) { next(err); }
};

const ask = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture || !lecture.is_active) return res.status(404).json({ success: false, error: 'Lecture not found.' });
    const question = (req.body.question || '').trim();
    if (!question) return res.status(400).json({ success: false, error: 'Please enter a question.' });
    const lectureText = await loadLectureText(lecture.id);
    if (!lectureText) return res.json({ success: false, error: 'No lecture material has been uploaded yet.' });
    const result = await lectureAi.askQuestion(question, lectureText);
    if (!result.success) return res.json(result);
    try {
      await db('lecture_qa_history').insert({ user_id: req.session.userId, lecture_id: lecture.id, question, answer: result.answer });
    } catch (saveErr) { console.error('[lectures] Q&A save failed:', saveErr.message); }
    return res.json({ success: true, answer: result.answer, answerHtml: marked.parse(result.answer), model: result.model });
  } catch (err) { next(err); }
};

const history = async (req, res, next) => {
  try {
    const lectureId = parseInt(req.params.id, 10);
    if (!Number.isFinite(lectureId)) return res.status(400).json({ success: false, error: 'Invalid lecture id.' });
    const rows = await db('lecture_qa_history')
      .where({ user_id: req.session.userId, lecture_id: lectureId })
      .orderBy('created_at', 'desc').limit(20)
      .select('id', 'question', 'answer', 'created_at');
    res.json({ success: true, items: rows.map((r) => ({ ...r, answerHtml: marked.parse(r.answer || '') })) });
  } catch (err) { next(err); }
};

const summary = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture || !lecture.is_active) return res.status(404).json({ success: false, error: 'Lecture not found.' });
    const lectureText = await loadLectureText(lecture.id);
    if (!lectureText) return res.json({ success: false, error: 'No lecture material has been uploaded yet.' });
    const result = await lectureAi.generateSummary(lectureText, (req.body.topic || '').trim());
    if (!result.success) return res.json(result);
    return res.json({ success: true, summary: result.summary, summaryHtml: marked.parse(result.summary), model: result.model });
  } catch (err) { next(err); }
};

const quiz = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture || !lecture.is_active) return res.status(404).json({ success: false, error: 'Lecture not found.' });
    const lectureText = await loadLectureText(lecture.id);
    if (!lectureText) return res.json({ success: false, error: 'No lecture material has been uploaded yet.' });
    const result = await lectureAi.generateQuiz(lectureText, parseInt(req.body.count, 10) || 5);
    if (!result.success) return res.json(result);
    return res.json({ success: true, quiz: result.quiz, model: result.model });
  } catch (err) { next(err); }
};

// --- Flashcards ---

async function findOrCreateDeck(userId, lectureId) {
  const existing = await db('flashcard_decks').where({ user_id: userId, lecture_id: lectureId }).first();
  if (existing) return existing;
  const [id] = await db('flashcard_decks').insert({ user_id: userId, lecture_id: lectureId, card_count: 0 });
  return db('flashcard_decks').where({ id }).first();
}

const generateFlashcardsHandler = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture || !lecture.is_active) return res.status(404).json({ success: false, error: 'Lecture not found.' });
    const lectureText = await loadLectureText(lecture.id);
    if (!lectureText) return res.json({ success: false, error: 'No lecture material has been uploaded yet.' });
    const result = await lectureAi.generateFlashcards(lectureText, parseInt(req.body.count, 10) || 15);
    if (!result.success) return res.json(result);
    const deck = await findOrCreateDeck(req.session.userId, lecture.id);
    await db('flashcards').where({ deck_id: deck.id }).delete();
    const rows = result.cards.map((c, i) => ({ deck_id: deck.id, front: c.front, back: c.back, mastered: false, position: i }));
    if (rows.length) await db('flashcards').insert(rows);
    await db('flashcard_decks').where({ id: deck.id }).update({ card_count: rows.length, generated_at: db.fn.now() });
    const cards = await db('flashcards').where({ deck_id: deck.id }).orderBy('position', 'asc');
    return res.json({ success: true, deckId: deck.id, cards });
  } catch (err) { next(err); }
};

const getFlashcardsHandler = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture) return res.status(404).json({ success: false, error: 'Lecture not found.' });
    const deck = await db('flashcard_decks').where({ user_id: req.session.userId, lecture_id: lecture.id }).first();
    if (!deck) return res.json({ success: true, deck: null, cards: [] });
    const cards = await db('flashcards').where({ deck_id: deck.id }).orderBy('position', 'asc');
    return res.json({ success: true, deck: { id: deck.id, card_count: deck.card_count, generated_at: deck.generated_at }, cards });
  } catch (err) { next(err); }
};

const masterFlashcardHandler = async (req, res, next) => {
  try {
    const lectureId = parseInt(req.params.id, 10);
    const cardId    = parseInt(req.params.cardId, 10);
    if (!Number.isFinite(lectureId) || !Number.isFinite(cardId)) return res.status(400).json({ success: false, error: 'Bad parameters.' });
    const row = await db('flashcards')
      .join('flashcard_decks', 'flashcards.deck_id', 'flashcard_decks.id')
      .where('flashcards.id', cardId)
      .andWhere('flashcard_decks.user_id', req.session.userId)
      .andWhere('flashcard_decks.lecture_id', lectureId)
      .select('flashcards.id', 'flashcards.mastered').first();
    if (!row) return res.status(404).json({ success: false, error: 'Flashcard not found.' });
    let newValue;
    if (typeof req.body.mastered !== 'undefined') {
      newValue = req.body.mastered === true || req.body.mastered === 'true' || req.body.mastered === 1 || req.body.mastered === '1';
    } else {
      newValue = !row.mastered;
    }
    await db('flashcards').where({ id: cardId }).update({ mastered: newValue });
    return res.json({ success: true, mastered: newValue });
  } catch (err) { next(err); }
};

// --- Admin handlers ---

const adminIndex = async (req, res, next) => {
  try {
    const lectures = await Lecture.findAll();
    res.render('lectures/admin/manage', { title: 'Manage Lectures', lectures });
  } catch (err) { next(err); }
};

const adminNew = (req, res) => res.render('lectures/admin/form', { title: 'New Lecture', lecture: null, sources: [] });

const adminCreate = async (req, res, next) => {
  try {
    const { title, description, icon, color, is_active } = req.body;
    if (!title || !title.trim()) {
      req.flash('error', 'Title is required.');
      if (req.files) req.files.forEach((f) => safeUnlink(f.path));
      return res.redirect('/lectures/admin/new');
    }
    const [lectureId] = await Lecture.create({
      title: title.trim(), description: (description || '').trim() || null,
      icon: (icon || 'fa-book').trim(), color: (color || '#6C63FF').trim(),
      is_active: is_active === '1' || is_active === 'on' ? 1 : 0, created_by: req.session.userId,
    });
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStorePdf(file, lectureId, req.session.userId)); }
        catch (err) { console.error('[lectures] upload error:', err.message); }
      }
    }
    req.flash('success', `Lecture "${title.trim()}" created.`);
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    res.redirect(`/lectures/admin/${lectureId}/edit`);
  } catch (err) { next(err); }
};

const adminEdit = async (req, res, next) => {
  try {
    const lecture = await Lecture.findByIdWithSources(req.params.id);
    if (!lecture) { req.flash('error', 'Lecture not found.'); return res.redirect('/lectures/admin/manage'); }
    res.render('lectures/admin/form', { title: `Edit: ${lecture.title}`, lecture, sources: lecture.sources });
  } catch (err) { next(err); }
};

const adminUpdate = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture) { req.flash('error', 'Lecture not found.'); return res.redirect('/lectures/admin/manage'); }
    const { title, description, icon, color, is_active } = req.body;
    await Lecture.update(lecture.id, {
      title: (title || '').trim() || lecture.title, description: (description || '').trim() || null,
      icon: (icon || 'fa-book').trim(), color: (color || '#6C63FF').trim(),
      is_active: is_active === '1' || is_active === 'on' ? 1 : 0,
    });
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStorePdf(file, lecture.id, req.session.userId)); }
        catch (err) { console.error('[lectures] upload error:', err.message); }
      }
    }
    req.flash('success', 'Lecture updated.');
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    res.redirect(`/lectures/admin/${lecture.id}/edit`);
  } catch (err) { next(err); }
};

const adminDelete = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture) { req.flash('error', 'Lecture not found.'); return res.redirect('/lectures/admin/manage'); }
    const sources = await LectureSource.findByLectureId(lecture.id);
    await Lecture.delete(lecture.id);
    sources.forEach((s) => safeUnlink(sourceAbsolutePath(s.filepath)));
    req.flash('success', `Lecture "${lecture.title}" deleted.`);
    res.redirect('/lectures/admin/manage');
  } catch (err) { next(err); }
};

const adminUploadSource = async (req, res, next) => {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture) { req.flash('error', 'Lecture not found.'); return res.redirect('/lectures/admin/manage'); }
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStorePdf(file, lecture.id, req.session.userId)); }
        catch (err) { console.error('[lectures] upload error:', err.message); }
      }
    }
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    else req.flash('error', 'No files were uploaded.');
    res.redirect(`/lectures/admin/${lecture.id}/edit`);
  } catch (err) { next(err); }
};

const adminDeleteSource = async (req, res, next) => {
  try {
    const src = await LectureSource.findById(req.params.sourceId);
    if (!src) { req.flash('error', 'Source not found.'); return res.redirect('/lectures/admin/manage'); }
    await LectureSource.delete(src.id);
    safeUnlink(sourceAbsolutePath(src.filepath));
    req.flash('success', `Source "${src.filename}" deleted.`);
    res.redirect(`/lectures/admin/${src.lecture_id}/edit`);
  } catch (err) { next(err); }
};

const adminReextractSource = async (req, res, next) => {
  try {
    const src = await LectureSource.findById(req.params.sourceId);
    if (!src) { req.flash('error', 'Source not found.'); return res.redirect('/lectures/admin/manage'); }
    const absPath = sourceAbsolutePath(src.filepath);
    if (!fs.existsSync(absPath)) {
      req.flash('error', `File missing on disk: ${src.filename}`);
      return res.redirect(`/lectures/admin/${src.lecture_id}/edit`);
    }
    try {
      const text = await extractTextFromFile(absPath);
      await db('lecture_sources').where('id', src.id).update({ extracted_text: text });
      if (text.length > 0) {
        req.flash('success', `Re-extracted ${text.length.toLocaleString()} chars from "${src.filename}".`);
      } else {
        req.flash('error', failHintFor(src.filename, path.extname(src.filename).toLowerCase()));
      }
    } catch (err) {
      req.flash('error', `Failed to re-extract "${src.filename}": ${err.message}`);
    }
    res.redirect(`/lectures/admin/${src.lecture_id}/edit`);
  } catch (err) { next(err); }
};

module.exports = {
  index, show, ask, history, summary, quiz,
  generateFlashcards: generateFlashcardsHandler,
  getFlashcards:      getFlashcardsHandler,
  masterFlashcard:    masterFlashcardHandler,
  adminIndex, adminNew, adminCreate, adminEdit, adminUpdate, adminDelete,
  adminUploadSource, adminDeleteSource, adminReextractSource,
};

/**
 * @fileoverview Exam Hub Controller
 *
 * The Exam Hub lets admins upload sample midterm / final exams. Students
 * then ask the AI to generate fresh practice questions in the same style.
 *
 * Mirrors the structure of lectures.controller.js so admins get a familiar
 * upload/manage flow, but the student-facing UI is intentionally distinct.
 *
 * @module controllers/exams
 */

'use strict';

const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { execSync }    = require('child_process');
const { parseOffice } = require('officeparser');

const db                          = require('../config/database');
const { ExamSample, ExamSampleSource } = require('../models/ExamSample');
const examAi                      = require('../services/exam-ai.service');
const examPdf                     = require('../services/exam-pdf.service');

// ── Text extraction (lifted from lectures.controller.js so the two stay decoupled) ─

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
  } catch (_err) { return ''; }
}

/**
 * Normalize whatever `officeparser` returns into a plain string.
 *
 * Background: officeparser v7 changed its return shape — it now resolves to
 * a structured result object that exposes `.toText()` for plain text, instead
 * of returning a string directly like v6 did. Older code that did
 * `(await parseOffice(path)).trim()` ends up calling `.trim()` on an object
 * and throwing, which is why DOCX/PDF uploads silently extracted 0 chars.
 */
function officeParserResultToString(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;             // v6 / fallback
  if (typeof result.toText === 'function') return result.toText() || '';  // v7
  if (typeof result.content === 'string')  return result.content;        // edge case
  return '';
}

async function extractTextFromFile(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ext === '.txt' || ext === '.md') return fs.readFileSync(absPath, 'utf8').trim();
  if (ext === '.ppt') {
    let pptText = '';
    try { pptText = officeParserResultToString(await parseOffice(absPath)).trim(); } catch (_) {}
    if (!pptText) pptText = tryLibreOfficeToText(absPath);
    return pptText || '';
  }
  const result = await parseOffice(absPath);
  return officeParserResultToString(result).trim();
}

function safeUnlink(absPath) {
  try { if (fs.existsSync(absPath)) fs.unlinkSync(absPath); }
  catch (err) { console.error('[exams] unlink failed:', err.message); }
}

function sourceAbsolutePath(filepath) {
  return path.join(__dirname, '..', '..', 'public', filepath.replace(/^\/+/, ''));
}

async function extractAndStoreSource(file, sampleId, userId) {
  let extractedText = '';
  let extractError  = null;
  try { extractedText = await extractTextFromFile(file.path); }
  catch (err) {
    extractError = err.message || String(err);
    console.error('[exams] file parse failed for', file.originalname, ':', extractError);
  }
  const relPath = path.posix.join('uploads', 'exams', path.basename(file.path));
  await ExamSampleSource.create({
    exam_sample_id: sampleId,
    filename:       file.originalname,
    filepath:       relPath,
    file_size:      file.size,
    extracted_text: extractedText,
    uploaded_by:    userId,
  });
  return { chars: extractedText.length, error: extractError, filename: file.originalname };
}

function failHintFor(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.ppt')  return `Could not extract text from "${filename}". Old .ppt format has limited support — convert to .pptx and re-upload.`;
  if (ext === '.pdf')  return `Could not extract text from "${filename}". Likely a scanned image PDF — run OCR on it first.`;
  return `Could not extract text from "${filename}". Try converting to PDF or DOCX.`;
}

function buildUploadFlash(results) {
  if (!results.length) return null;
  const ok   = results.filter((r) => r.chars > 0);
  const fail = results.filter((r) => r.chars === 0);
  const parts = [];
  if (ok.length) {
    parts.push(`${ok.length} file${ok.length === 1 ? '' : 's'} processed (${ok.reduce((s, r) => s + r.chars, 0).toLocaleString()} chars extracted).`);
  }
  if (fail.length) parts.push(fail.map((r) => failHintFor(r.filename)).join(' '));
  return { success: ok.length > 0 && fail.length === 0, message: parts.join(' ') };
}

async function loadSampleText(sampleId) {
  const rows = await db('exam_sample_sources')
    .where('exam_sample_id', sampleId)
    .select('id', 'filename', 'filepath', 'extracted_text')
    .orderBy('created_at', 'asc');

  for (const r of rows) {
    if (r.extracted_text && r.extracted_text.trim()) continue;
    const absPath = sourceAbsolutePath(r.filepath);
    if (!fs.existsSync(absPath)) continue;
    try {
      const text = await extractTextFromFile(absPath);
      if (text.length > 0) {
        await db('exam_sample_sources').where('id', r.id).update({ extracted_text: text });
        r.extracted_text = text;
      }
    } catch (err) {
      console.error('[exams] auto-recover failed for', r.filename, ':', err.message);
    }
  }

  return rows
    .filter((r) => r.extracted_text && r.extracted_text.trim())
    .map((r) => `=== Sample file: ${r.filename} ===\n${r.extracted_text}`)
    .join('\n\n');
}

// ── Student-facing handlers ───────────────────────────────────────────────────

const index = async (req, res, next) => {
  try {
    const samples = await ExamSample.findActive();
    // Group by exam_type for the hub display
    const grouped = { midterm: [], final: [], quiz: [], other: [] };
    samples.forEach((s) => { (grouped[s.exam_type] || grouped.other).push(s); });
    res.render('exams/index', { title: 'Exam Hub', samples, grouped });
  } catch (err) { next(err); }
};

const show = async (req, res, next) => {
  try {
    const sample = await ExamSample.findByIdWithSources(req.params.id);
    if (!sample || !sample.is_active) {
      return res.status(404).render('errors/404', { title: 'Not Found', url: req.originalUrl });
    }
    // Prior generated papers by this user for this sample
    const recentPapers = await db('exam_generated_papers')
      .where({ user_id: req.session.userId, exam_sample_id: sample.id })
      .orderBy('created_at', 'desc')
      .limit(5)
      .select('id', 'question_count', 'difficulty', 'focus_topic', 'created_at');
    res.render('exams/show', { title: sample.title, sample, recentPapers });
  } catch (err) { next(err); }
};

const generate = async (req, res, next) => {
  try {
    const sample = await ExamSample.findById(req.params.id);
    if (!sample || !sample.is_active) {
      return res.status(404).json({ success: false, error: 'Sample exam not found.' });
    }
    const sampleText = await loadSampleText(sample.id);
    if (!sampleText) {
      return res.json({ success: false, error: 'The admin has not uploaded any source material for this sample yet.' });
    }

    const opts = {
      count:      parseInt(req.body.count, 10) || 10,
      difficulty: req.body.difficulty || 'mixed',
      examType:   sample.exam_type || 'midterm',
      focusTopic: (req.body.focus_topic || '').trim(),
    };

    const result = await examAi.generatePracticePaper(sampleText, opts);
    if (!result.success) return res.json(result);

    // Persist the paper so the student can revisit it
    try {
      const [paperId] = await db('exam_generated_papers').insert({
        exam_sample_id: sample.id,
        user_id:        req.session.userId,
        questions_json: JSON.stringify(result.questions),
        question_count: result.questions.length,
        difficulty:     opts.difficulty,
        focus_topic:    opts.focusTopic || null,
      });
      return res.json({ success: true, paperId, questions: result.questions, model: result.model });
    } catch (saveErr) {
      console.error('[exams] paper save failed:', saveErr.message);
      // Still return the paper to the client even if persistence failed
      return res.json({ success: true, paperId: null, questions: result.questions, model: result.model });
    }
  } catch (err) { next(err); }
};

const getPaper = async (req, res, next) => {
  try {
    const paper = await db('exam_generated_papers')
      .where({ id: req.params.paperId, user_id: req.session.userId })
      .first();
    if (!paper) return res.status(404).json({ success: false, error: 'Paper not found.' });
    let questions = [];
    try { questions = JSON.parse(paper.questions_json || '[]'); } catch (_) { questions = []; }
    return res.json({
      success: true,
      paper: {
        id: paper.id,
        difficulty: paper.difficulty,
        focusTopic: paper.focus_topic,
        createdAt:  paper.created_at,
      },
      questions,
    });
  } catch (err) { next(err); }
};

/**
 * GET /exams/papers/:paperId/pdf
 *
 * Streams the generated paper as a properly-formatted exam PDF
 * (mimicking the structure of an actual exam paper). The student can
 * choose to include the answer key with ?answers=1 (default) or hide
 * it with ?answers=0 to get a blank-form version to fill in.
 */
const downloadPaperPdf = async (req, res, next) => {
  try {
    const paper = await db('exam_generated_papers')
      .where({ id: req.params.paperId, user_id: req.session.userId })
      .first();
    if (!paper) {
      req.flash('error', 'Paper not found.');
      return res.redirect('/exams');
    }
    const sample = await ExamSample.findById(paper.exam_sample_id);
    if (!sample) {
      req.flash('error', 'The underlying exam sample no longer exists.');
      return res.redirect('/exams');
    }

    let questions = [];
    try { questions = JSON.parse(paper.questions_json || '[]'); } catch (_) { questions = []; }
    if (!questions.length) {
      req.flash('error', 'This paper has no questions to render.');
      return res.redirect(`/exams/${sample.id}`);
    }

    const includeAnswers = req.query.answers !== '0';
    const pdf = await examPdf.renderPaperPdf({ sample, paper, questions, includeAnswers });

    const safeName = (sample.title || 'practice-paper')
      .replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 80);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeName}-paper-${paper.id}.pdf"`,
      'Content-Length': pdf.length,
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  } catch (err) {
    console.error('[exams] PDF render failed:', err);
    next(err);
  }
};

// ── Admin handlers ────────────────────────────────────────────────────────────

const adminIndex = async (req, res, next) => {
  try {
    const samples = await ExamSample.findAll();
    res.render('exams/admin/manage', { title: 'Manage Exam Samples', samples });
  } catch (err) { next(err); }
};

const adminNew = (req, res) =>
  res.render('exams/admin/form', { title: 'New Exam Sample', sample: null, sources: [] });

const adminCreate = async (req, res, next) => {
  try {
    const { title, description, exam_type, subject, icon, color, is_active } = req.body;
    if (!title || !title.trim()) {
      req.flash('error', 'Title is required.');
      if (req.files) req.files.forEach((f) => safeUnlink(f.path));
      return res.redirect('/exams/admin/new');
    }
    const [sampleId] = await ExamSample.create({
      title:        title.trim(),
      description:  (description || '').trim() || null,
      exam_type:    ['midterm', 'final', 'quiz', 'other'].includes(exam_type) ? exam_type : 'midterm',
      subject:      (subject || '').trim() || null,
      icon:         (icon || 'fa-file-signature').trim(),
      color:        (color || '#F59E0B').trim(),
      is_active:    is_active === '1' || is_active === 'on' ? 1 : 0,
      created_by:   req.session.userId,
    });
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStoreSource(file, sampleId, req.session.userId)); }
        catch (err) { console.error('[exams] upload error:', err.message); }
      }
    }
    req.flash('success', `Exam sample "${title.trim()}" created.`);
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    res.redirect(`/exams/admin/${sampleId}/edit`);
  } catch (err) { next(err); }
};

const adminEdit = async (req, res, next) => {
  try {
    const sample = await ExamSample.findByIdWithSources(req.params.id);
    if (!sample) { req.flash('error', 'Exam sample not found.'); return res.redirect('/exams/admin/manage'); }
    res.render('exams/admin/form', { title: `Edit: ${sample.title}`, sample, sources: sample.sources });
  } catch (err) { next(err); }
};

const adminUpdate = async (req, res, next) => {
  try {
    const sample = await ExamSample.findById(req.params.id);
    if (!sample) { req.flash('error', 'Exam sample not found.'); return res.redirect('/exams/admin/manage'); }
    const { title, description, exam_type, subject, icon, color, is_active } = req.body;
    await ExamSample.update(sample.id, {
      title:       (title || '').trim() || sample.title,
      description: (description || '').trim() || null,
      exam_type:   ['midterm', 'final', 'quiz', 'other'].includes(exam_type) ? exam_type : sample.exam_type,
      subject:     (subject || '').trim() || null,
      icon:        (icon || 'fa-file-signature').trim(),
      color:       (color || '#F59E0B').trim(),
      is_active:   is_active === '1' || is_active === 'on' ? 1 : 0,
    });
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStoreSource(file, sample.id, req.session.userId)); }
        catch (err) { console.error('[exams] upload error:', err.message); }
      }
    }
    req.flash('success', 'Exam sample updated.');
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    res.redirect(`/exams/admin/${sample.id}/edit`);
  } catch (err) { next(err); }
};

const adminDelete = async (req, res, next) => {
  try {
    const sample = await ExamSample.findById(req.params.id);
    if (!sample) { req.flash('error', 'Exam sample not found.'); return res.redirect('/exams/admin/manage'); }
    const sources = await ExamSampleSource.findBySampleId(sample.id);
    await ExamSample.delete(sample.id);
    sources.forEach((s) => safeUnlink(sourceAbsolutePath(s.filepath)));
    req.flash('success', `Exam sample "${sample.title}" deleted.`);
    res.redirect('/exams/admin/manage');
  } catch (err) { next(err); }
};

const adminUploadSource = async (req, res, next) => {
  try {
    const sample = await ExamSample.findById(req.params.id);
    if (!sample) { req.flash('error', 'Exam sample not found.'); return res.redirect('/exams/admin/manage'); }
    const results = [];
    if (req.files && req.files.length) {
      for (const file of req.files) {
        try { results.push(await extractAndStoreSource(file, sample.id, req.session.userId)); }
        catch (err) { console.error('[exams] upload error:', err.message); }
      }
    }
    const flash = buildUploadFlash(results);
    if (flash) req.flash(flash.success ? 'success' : 'error', flash.message);
    else req.flash('error', 'No files were uploaded.');
    res.redirect(`/exams/admin/${sample.id}/edit`);
  } catch (err) { next(err); }
};

const adminDeleteSource = async (req, res, next) => {
  try {
    const src = await ExamSampleSource.findById(req.params.sourceId);
    if (!src) { req.flash('error', 'Source not found.'); return res.redirect('/exams/admin/manage'); }
    await ExamSampleSource.delete(src.id);
    safeUnlink(sourceAbsolutePath(src.filepath));
    req.flash('success', `Source "${src.filename}" deleted.`);
    res.redirect(`/exams/admin/${src.exam_sample_id}/edit`);
  } catch (err) { next(err); }
};

module.exports = {
  index, show, generate, getPaper, downloadPaperPdf,
  adminIndex, adminNew, adminCreate, adminEdit, adminUpdate, adminDelete,
  adminUploadSource, adminDeleteSource,
};

/**
 * @fileoverview Exam Hub PDF Renderer
 *
 * Converts an AI-generated practice paper (already stored in
 * exam_generated_papers as JSON) into a polished, printable PDF that
 * mimics the structure of a typical university exam paper:
 *
 *   ┌─────────────────────────────────────────────────────────┐
 *   │  Department header + Course / Title / Date              │
 *   │  Student-fillable fields (name, ID, …)                  │
 *   │  Instructions block                                     │
 *   │  ── MCQ section ──                                      │
 *   │  Numbered questions w/ A/B/C/D options                  │
 *   │  ── Short answer section ──                             │
 *   │  Numbered questions w/ blank answer space               │
 *   │  ── Long answer / code sections ──                      │
 *   │  Answer key (last page, optional)                       │
 *   └─────────────────────────────────────────────────────────┘
 *
 * Uses puppeteer (already in package.json) to render an HTML template
 * to PDF. Single shared browser instance reused across requests for
 * performance, similar to codeforces.service.js.
 *
 * @module services/exam-pdf
 */

'use strict';

// ── Lazy puppeteer load ──────────────────────────────────────────────────────
let puppeteer = null;
function getPuppeteer() {
  if (!puppeteer) {
    try { puppeteer = require('puppeteer'); }
    catch (err) {
      throw new Error('Puppeteer is not installed. Run: npm install puppeteer');
    }
  }
  return puppeteer;
}

let _browserPromise = null;
async function getBrowser() {
  if (!_browserPromise) {
    const pptr = getPuppeteer();
    _browserPromise = pptr.launch({
      headless: true,
      // Generous launch timeout — first cold launch on Windows can be slow
      // while Chromium initializes its profile, especially with antivirus.
      timeout: 90000,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    }).catch((err) => {
      _browserPromise = null;
      throw err;
    });
  }
  return _browserPromise;
}

async function shutdown() {
  if (_browserPromise) {
    try {
      const b = await _browserPromise;
      await b.close();
    } catch (_) { /* ignore */ }
    _browserPromise = null;
  }
}

// ── HTML template helpers ────────────────────────────────────────────────────

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function preserveLinebreaks(s) {
  // Escape, then turn newlines into <br> so multi-line questions render.
  return escapeHtml(s).replace(/\r?\n/g, '<br>');
}

function groupByType(questions) {
  const groups = { mcq: [], short: [], long: [], code: [] };
  questions.forEach((q) => {
    const t = (q.type || 'short').toLowerCase();
    (groups[t] || groups.short).push(q);
  });
  return groups;
}

function totalMarks(questions) {
  return questions.reduce((s, q) => s + (parseInt(q.marks, 10) || 0), 0);
}

/**
 * Renders the HTML body that puppeteer turns into a PDF.
 *
 * @param {Object} ctx
 * @param {Object} ctx.sample   exam_samples row (title, exam_type, subject, …)
 * @param {Object} ctx.paper    exam_generated_papers row (difficulty, focus_topic, created_at)
 * @param {Array}  ctx.questions normalized question list from exam-ai.service
 * @param {boolean} [ctx.includeAnswers=true]  append answer key at the end
 */
function buildHtml(ctx) {
  const { sample, paper, questions } = ctx;
  const includeAnswers = ctx.includeAnswers !== false;

  const groups = groupByType(questions);
  const total  = totalMarks(questions);
  const today  = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const examType = (sample.exam_type || 'midterm').toUpperCase();

  const sectionsHtml = [];
  let qNum = 0;

  // ── MCQ section ───────────────────────────────────────────────────────────
  if (groups.mcq.length) {
    const marks = totalMarks(groups.mcq);
    const items = groups.mcq.map((q) => {
      qNum += 1;
      const optsHtml = (q.options || []).map((opt) =>
        `<div class="opt">${escapeHtml(opt)}</div>`
      ).join('');
      return `
        <div class="q">
          <div class="q-head">
            <span class="q-num">${qNum}.</span>
            <span class="q-marks">[${q.marks || 1} mark${(q.marks || 1) === 1 ? '' : 's'}]</span>
          </div>
          <div class="q-body">${preserveLinebreaks(q.question)}</div>
          <div class="opts">${optsHtml}</div>
        </div>`;
    }).join('');
    sectionsHtml.push(`
      <section class="section">
        <h2 class="section-title">Part I · Multiple Choice <span class="section-marks">(${marks} marks)</span></h2>
        <p class="section-instr">Circle the letter of the best answer for each question.</p>
        ${items}
      </section>`);
  }

  // ── Short answer ───────────────────────────────────────────────────────────
  if (groups.short.length) {
    const marks = totalMarks(groups.short);
    const items = groups.short.map((q) => {
      qNum += 1;
      return `
        <div class="q">
          <div class="q-head">
            <span class="q-num">${qNum}.</span>
            <span class="q-marks">[${q.marks || 5} marks]</span>
          </div>
          <div class="q-body">${preserveLinebreaks(q.question)}</div>
          <div class="answer-lines short"></div>
        </div>`;
    }).join('');
    sectionsHtml.push(`
      <section class="section">
        <h2 class="section-title">Part II · Short Answer <span class="section-marks">(${marks} marks)</span></h2>
        <p class="section-instr">Answer each question in 1-3 sentences.</p>
        ${items}
      </section>`);
  }

  // ── Long answer ────────────────────────────────────────────────────────────
  if (groups.long.length) {
    const marks = totalMarks(groups.long);
    const items = groups.long.map((q) => {
      qNum += 1;
      return `
        <div class="q">
          <div class="q-head">
            <span class="q-num">${qNum}.</span>
            <span class="q-marks">[${q.marks || 10} marks]</span>
          </div>
          <div class="q-body">${preserveLinebreaks(q.question)}</div>
          <div class="answer-lines long"></div>
        </div>`;
    }).join('');
    sectionsHtml.push(`
      <section class="section">
        <h2 class="section-title">Part III · Long Answer <span class="section-marks">(${marks} marks)</span></h2>
        <p class="section-instr">Show all work clearly. Partial credit will be given.</p>
        ${items}
      </section>`);
  }

  // ── Code / Programming ─────────────────────────────────────────────────────
  if (groups.code.length) {
    const marks = totalMarks(groups.code);
    const items = groups.code.map((q) => {
      qNum += 1;
      return `
        <div class="q">
          <div class="q-head">
            <span class="q-num">${qNum}.</span>
            <span class="q-marks">[${q.marks || 10} marks]</span>
          </div>
          <div class="q-body">${preserveLinebreaks(q.question)}</div>
          <div class="answer-code"></div>
        </div>`;
    }).join('');
    sectionsHtml.push(`
      <section class="section">
        <h2 class="section-title">Part IV · Programming <span class="section-marks">(${marks} marks)</span></h2>
        <p class="section-instr">Write your code in the box provided. Indentation matters.</p>
        ${items}
      </section>`);
  }

  // ── Answer key ─────────────────────────────────────────────────────────────
  let answerKey = '';
  if (includeAnswers) {
    let aNum = 0;
    const keyItems = questions.map((q) => {
      aNum += 1;
      let body;
      if (q.type === 'mcq') {
        body = `<strong>${escapeHtml(q.correct || '?')}</strong>`;
        if (q.answer) body += ` — <span class="ak-explain">${preserveLinebreaks(q.answer)}</span>`;
      } else {
        body = q.answer ? `<span class="ak-explain">${preserveLinebreaks(q.answer)}</span>` : '<em>Open-ended — see rubric.</em>';
      }
      return `<div class="ak-item"><span class="ak-num">${aNum}.</span> ${body}</div>`;
    }).join('');
    answerKey = `
      <section class="section page-break">
        <h2 class="section-title">Answer Key · For Instructor / Self-Check Only</h2>
        <p class="section-instr"><em>Do not distribute to students before the exam.</em></p>
        <div class="ak-grid">${keyItems}</div>
      </section>`;
  }

  // Subject / focus chips
  const chips = [];
  if (sample.subject)    chips.push(`<span class="chip">${escapeHtml(sample.subject)}</span>`);
  if (paper.difficulty)  chips.push(`<span class="chip chip-amber">Difficulty: ${escapeHtml(paper.difficulty)}</span>`);
  if (paper.focus_topic) chips.push(`<span class="chip chip-cyan">Focus: ${escapeHtml(paper.focus_topic)}</span>`);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(sample.title)} — Practice Paper</title>
<style>
  @page { size: A4; margin: 18mm 16mm 22mm 16mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Georgia', 'Times New Roman', serif;
    color: #111;
    font-size: 11.5pt;
    line-height: 1.5;
    margin: 0;
  }

  /* ── Header / cover block ─────────────────────────────────── */
  .header {
    border-bottom: 3px double #111;
    padding-bottom: 12px;
    margin-bottom: 14px;
  }
  .header .dept {
    font-size: 10pt;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #555;
    margin-bottom: 4px;
  }
  .header h1 {
    font-size: 20pt;
    margin: 0 0 4px 0;
    letter-spacing: -0.01em;
  }
  .header .exam-type-tag {
    display: inline-block;
    background: #111;
    color: #fff;
    font-size: 9pt;
    letter-spacing: 0.18em;
    padding: 3px 9px;
    border-radius: 3px;
    margin-right: 8px;
  }
  .header .meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 18px;
    font-size: 10pt;
    color: #333;
    margin-top: 8px;
  }
  .header .meta-row strong { color: #111; }

  .chips { margin-top: 10px; }
  .chip {
    display: inline-block;
    background: #f3f3f3;
    border: 1px solid #ddd;
    padding: 2px 8px;
    margin-right: 6px;
    font-size: 9pt;
    border-radius: 3px;
  }
  .chip-amber { background: #fff8e1; border-color: #ffd54f; }
  .chip-cyan  { background: #e0f7fa; border-color: #80deea; }

  /* ── Student info table ───────────────────────────────────── */
  .student-info {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 14px;
    font-size: 10pt;
  }
  .student-info td {
    border: 1px solid #999;
    padding: 6px 8px;
    width: 25%;
  }
  .student-info td.label { background: #f7f7f7; font-weight: 600; width: 14%; }

  /* ── Instructions box ─────────────────────────────────────── */
  .instructions {
    border: 1px solid #999;
    background: #fafafa;
    padding: 10px 14px;
    font-size: 10pt;
    line-height: 1.55;
    margin-bottom: 18px;
  }
  .instructions h3 {
    margin: 0 0 6px 0;
    font-size: 11pt;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .instructions ul { margin: 4px 0; padding-left: 20px; }

  /* ── Sections ─────────────────────────────────────────────── */
  .section {
    margin-bottom: 18px;
    page-break-inside: auto;
  }
  .section-title {
    font-size: 13pt;
    border-bottom: 2px solid #111;
    padding-bottom: 4px;
    margin: 0 0 4px 0;
  }
  .section-marks {
    font-size: 10pt;
    font-weight: normal;
    color: #555;
    float: right;
  }
  .section-instr {
    font-size: 9.5pt;
    font-style: italic;
    color: #555;
    margin: 0 0 12px 0;
  }

  /* ── Questions ────────────────────────────────────────────── */
  .q {
    margin-bottom: 14px;
    page-break-inside: avoid;
  }
  .q-head {
    display: flex;
    justify-content: space-between;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .q-num { font-weight: 700; }
  .q-marks { font-size: 9.5pt; color: #555; font-weight: 500; }
  .q-body {
    margin-bottom: 6px;
    text-align: justify;
  }

  /* MCQ options */
  .opts { margin-left: 24px; }
  .opt {
    margin-bottom: 3px;
    font-size: 11pt;
  }

  /* Answer lines */
  .answer-lines {
    background-image: linear-gradient(transparent calc(100% - 1px), #999 1px);
    background-size: 100% 28px;
  }
  .answer-lines.short { height: 84px; }   /* 3 lines */
  .answer-lines.long  { height: 196px; }  /* 7 lines */

  /* Code box */
  .answer-code {
    border: 1px solid #999;
    background:
      repeating-linear-gradient(
        to right,
        transparent 0 39px,
        #eee 39px 40px
      ),
      #fafafa;
    height: 170px;
    margin-top: 4px;
  }

  /* ── Answer key page ──────────────────────────────────────── */
  .page-break { page-break-before: always; }
  .ak-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 18px;
    font-size: 10pt;
  }
  .ak-item { padding: 3px 0; border-bottom: 1px dotted #ccc; }
  .ak-num { font-weight: 700; margin-right: 4px; }
  .ak-explain { color: #444; }
</style>
</head>
<body>

<div class="header">
  <div class="dept">University Practice Paper · Generated by AI Assistant</div>
  <h1>
    <span class="exam-type-tag">${examType}</span>
    ${escapeHtml(sample.title)}
  </h1>
  <div class="meta-row">
    <span><strong>Date:</strong> ${today}</span>
    <span><strong>Total marks:</strong> ${total}</span>
    <span><strong>Questions:</strong> ${questions.length}</span>
    <span><strong>Suggested duration:</strong> ${Math.max(30, Math.min(180, questions.length * 6))} minutes</span>
  </div>
  ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
</div>

<table class="student-info">
  <tr>
    <td class="label">Name</td><td></td>
    <td class="label">Student ID</td><td></td>
  </tr>
  <tr>
    <td class="label">Section</td><td></td>
    <td class="label">Signature</td><td></td>
  </tr>
</table>

<div class="instructions">
  <h3>Instructions</h3>
  <ul>
    <li>Read every question carefully before answering.</li>
    <li>Write clearly. Illegible answers will not be graded.</li>
    <li>Calculators are <strong>not</strong> allowed unless stated otherwise.</li>
    <li>No external documents or electronic devices.</li>
    <li>The marks for each question are indicated in <strong>[brackets]</strong>.</li>
  </ul>
</div>

${sectionsHtml.join('\n')}

${answerKey}

</body>
</html>`;
}

/**
 * Public API — renders a paper to PDF and returns a Buffer.
 *
 * @param {Object} ctx see buildHtml
 * @returns {Promise<Buffer>}
 */
async function renderPaperPdf(ctx) {
  const html = buildHtml(ctx);
  const browser = await getBrowser();
  const page    = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    await page.emulateMediaType('print');
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '18mm', right: '16mm', bottom: '22mm', left: '16mm' },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `
        <div style="width:100%;font-size:8pt;color:#777;padding:0 16mm;display:flex;justify-content:space-between;">
          <span>${escapeHtml(ctx.sample.title)}</span>
          <span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span>
        </div>`,
    });
    return pdf;
  } finally {
    try { await page.close(); } catch (_) { /* ignore */ }
  }
}

module.exports = { renderPaperPdf, shutdown };

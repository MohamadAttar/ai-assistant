'use strict';

/**
 * CSES Problem Set scraper.
 *
 * Source: https://cses.fi/problemset/ — a free educational judge curated by
 * Antti Laaksonen (author of Competitive Programmer's Handbook). Problems are
 * organized by topic and well-written, which fixes the "AI-generated questions
 * are logically weak" problem of the previous starter flow.
 *
 * Unlike Codeforces, CSES has no Cloudflare challenge — plain axios works.
 * Two CSES quirks the parser handles:
 *   1. Sub-sections inside .md use <h1 id="input"> (not h3), so the splitter
 *      keys off the id attribute.
 *   2. Math is rendered client-side by KaTeX from <span class="math math-*">
 *      elements that contain raw LaTeX (\le, \ge, \cdot, etc.). We don't run
 *      JS, so we substitute the common LaTeX commands for their unicode
 *      equivalents before saving.
 *
 * Public surface:
 *   - listProblems()           → grouped beginner/intermediate sections
 *   - fetchProblem(id)         → {title, description, inputSpec, outputSpec, constraints, sampleInput, sampleOutput}
 *   - csesIdFor(id)            → 'cses-<id>' (stored in codeforces_id for uniqueness)
 *   - SECTIONS                 → curated section → {difficulty, points} map
 */

const axios = require('axios');
const { parse: parseHTML } = require('node-html-parser');
const db = require('../config/database');

const BASE = 'https://cses.fi';
const TIMEOUT = 20000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Beginner / intermediate sections only. CSES's harder tracks (Graph / DP /
// Range Queries / Tree / Geometry / Advanced) are intentionally excluded —
// admins should pull those from Codeforces for the hard tier. Keep this map
// in sync with the actual <h2> headings on https://cses.fi/problemset/list/.
const SECTIONS = {
  'Introductory Problems':   { difficulty: 'easy',   points: 100 },
  'Sorting and Searching':   { difficulty: 'medium', points: 200 },
  'Mathematics':             { difficulty: 'medium', points: 200 },
  'Bitwise Operations':      { difficulty: 'medium', points: 200 },
  'Sliding Window Problems': { difficulty: 'medium', points: 200 },
};

function csesIdFor(id) { return 'cses-' + String(id); }

// LaTeX-to-unicode substitutions for the math markup. CSES leaves raw LaTeX
// inside <span class="math math-*"> for KaTeX to render in the browser; we
// strip the markers and rewrite the most common commands so the saved text is
// readable. Anything we don't translate stays as-is — that's fine for rare
// symbols since the description is still understandable.
const LATEX_REPLACEMENTS = [
  [/\\le\b/g,         '≤'],
  [/\\ge\b/g,         '≥'],
  [/\\ne\b/g,         '≠'],
  [/\\leq\b/g,        '≤'],
  [/\\geq\b/g,        '≥'],
  [/\\neq\b/g,        '≠'],
  [/\\cdot\b/g,       '·'],
  [/\\times\b/g,      '×'],
  [/\\div\b/g,        '÷'],
  [/\\pm\b/g,         '±'],
  [/\\rightarrow\b/g, '→'],
  [/\\leftarrow\b/g,  '←'],
  [/\\Rightarrow\b/g, '⇒'],
  [/\\Leftarrow\b/g,  '⇐'],
  [/\\to\b/g,         '→'],
  [/\\dots\b/g,       '…'],
  [/\\ldots\b/g,      '…'],
  [/\\cdots\b/g,      '⋯'],
  [/\\infty\b/g,      '∞'],
  [/\\sum\b/g,        'Σ'],
  [/\\prod\b/g,       '∏'],
  [/\\alpha\b/g,      'α'],
  [/\\beta\b/g,       'β'],
  [/\\gamma\b/g,      'γ'],
  [/\\pi\b/g,         'π'],
  [/\\sqrt\b/g,       '√'],
  [/\\mod\b/g,        'mod'],
  [/\\bmod\b/g,       'mod'],
  [/\\left/g,         ''],
  [/\\right/g,        ''],
  [/\\,/g,            ' '],
  [/\\;/g,            ' '],
  [/\\!/g,            ''],
  [/\\\\/g,           ' '],
  [/\\text\{([^}]*)\}/g, '$1'],
];

function rewriteLatex(s) {
  if (!s) return '';
  let t = String(s);
  for (const [re, rep] of LATEX_REPLACEMENTS) t = t.replace(re, rep);
  // Collapse leftover braces around single tokens: {n} → n
  t = t.replace(/\{([^{}]*)\}/g, '$1');
  return t;
}

function cleanInline(s) {
  return rewriteLatex(String(s || '')).replace(/\s+/g, ' ').trim();
}

function decodeEntities(s) {
  if (!s) return '';
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

/**
 * Scrape the problem set list, return only the beginner/intermediate sections
 * we care about, with each problem annotated with imported=true/false so the
 * view can grey out already-imported ones.
 */
async function listProblems() {
  let html;
  try {
    const res = await axios.get(`${BASE}/problemset/list/`, {
      timeout: TIMEOUT,
      headers: { 'User-Agent': UA, Accept: 'text/html' },
    });
    html = res.data;
  } catch (err) {
    throw new Error(`CSES list fetch failed: ${err.message}`);
  }

  const root = parseHTML(html);
  const content = root.querySelector('.content');
  if (!content) throw new Error('CSES list page: .content not found');

  const sections = [];
  let current = null;

  for (const child of content.childNodes) {
    if (!child.tagName) continue;
    const tag = String(child.tagName).toLowerCase();
    if (tag === 'h2') {
      const name = cleanInline(child.text || '');
      if (SECTIONS[name]) {
        current = { name, ...SECTIONS[name], problems: [] };
        sections.push(current);
      } else {
        current = null;
      }
    } else if (tag === 'ul' && current) {
      const cls = (child.getAttribute && child.getAttribute('class')) || '';
      if (!cls.includes('task-list')) continue;
      const items = child.querySelectorAll('li.task');
      for (const item of items) {
        const link = item.querySelector('a');
        if (!link) continue;
        const href = link.getAttribute('href') || '';
        const m = href.match(/\/problemset\/task\/(\d+)/);
        if (!m) continue;
        const id = parseInt(m[1], 10);
        current.problems.push({
          id,
          name:  cleanInline(link.text || ''),
          cfId:  csesIdFor(id),
        });
      }
    }
  }

  // De-dupe against previously imported (stored in codeforces_id column)
  const allIds = sections.flatMap((s) => s.problems.map((p) => p.cfId));
  const existing = allIds.length
    ? await db('game_questions').whereIn('codeforces_id', allIds).select('codeforces_id')
    : [];
  const existingSet = new Set(existing.map((r) => r.codeforces_id));
  for (const sec of sections) {
    for (const p of sec.problems) p.imported = existingSet.has(p.cfId);
  }
  return sections;
}

/**
 * Walk the .md content and split by h1 sub-headings using their id attribute
 * ("input", "output", "constraints", "example"). Anything before the first
 * h1 is the problem description.
 *
 * Returns the raw node groups; the caller turns them into text.
 */
function splitMdBySections(md) {
  const groups = { description: [], input: [], output: [], constraints: [], example: [] };
  let current = 'description';
  for (const child of md.childNodes) {
    if (!child.tagName) continue;
    const tag = String(child.tagName).toLowerCase();
    // CSES uses <h1 id="input"> for sub-sections, not h3. The h1 at the very
    // top of the page (title) is outside .md, so any h1 we see here is a
    // sub-heading.
    if (tag === 'h1') {
      const id = (child.getAttribute && child.getAttribute('id')) || '';
      current = groups[id] !== undefined ? id : null;
      continue;
    }
    if (!current) continue;
    groups[current].push(child);
  }
  return groups;
}

function nodesToText(nodes) {
  return nodes.map((n) => cleanInline(decodeEntities(n.text || ''))).filter(Boolean).join('\n\n');
}

/**
 * Walk the Example group: it's a flat sequence of <p>Input:</p><pre>...</pre>
 * <p>Output:</p><pre>...</pre>. Match each <p> label to the <pre> that
 * follows it. Some problems have multiple example pairs — we keep the first.
 */
function extractExample(nodes) {
  let sampleInput = '', sampleOutput = '';
  let mode = null;
  for (const node of nodes) {
    const tag = String(node.tagName || '').toLowerCase();
    if (tag === 'p') {
      const label = cleanInline(node.text || '').toLowerCase();
      if (label.startsWith('input'))  mode = 'input';
      else if (label.startsWith('output')) mode = 'output';
      else mode = null;
    } else if (tag === 'pre') {
      const raw = decodeEntities(node.text || '').replace(/^\n+|\n+$/g, '');
      if (mode === 'input' && !sampleInput)  sampleInput = raw;
      else if (mode === 'output' && !sampleOutput) sampleOutput = raw;
    }
  }
  return { sampleInput, sampleOutput };
}

/**
 * Fetch one CSES problem page and return its structured statement.
 * Returns null if the page is reachable but the content can't be parsed.
 */
async function fetchProblem(id) {
  const url = `${BASE}/problemset/task/${id}/`;
  let html;
  try {
    const res = await axios.get(url, {
      timeout: TIMEOUT,
      headers: { 'User-Agent': UA, Accept: 'text/html' },
    });
    html = res.data;
  } catch (err) {
    throw new Error(`CSES problem fetch failed (${id}): ${err.message}`);
  }

  const root = parseHTML(html);

  // Title h1 lives in the breadcrumb header, before .content-wrapper. The
  // first h1 in document order is the page title.
  const titleEl = root.querySelector('h1');
  const title = titleEl ? cleanInline(titleEl.text) : `CSES ${id}`;

  const content = root.querySelector('.content-wrapper .content') || root.querySelector('.content');
  if (!content) return null;
  const md = content.querySelector('.md');
  if (!md) return null;

  const groups = splitMdBySections(md);
  const description = nodesToText(groups.description);
  const inputSpec   = nodesToText(groups.input);
  const outputSpec  = nodesToText(groups.output);
  const constraints = nodesToText(groups.constraints);
  const { sampleInput, sampleOutput } = extractExample(groups.example);

  if (!description) return null;
  return { title, description, inputSpec, outputSpec, constraints, sampleInput, sampleOutput };
}

module.exports = {
  listProblems,
  fetchProblem,
  csesIdFor,
  SECTIONS,
};

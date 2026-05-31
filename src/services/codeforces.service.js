'use strict';

/**
 * Codeforces API + scraper service.
 *
 * Codeforces' public API (no key required) gives metadata for every problem.
 * The full problem statement is on the HTML page — but Codeforces fronts those
 * pages with Cloudflare's JS challenge, so a plain HTTP fetch returns a 403
 * challenge page. We use a headless Chromium (puppeteer) for the HTML pages,
 * which executes the challenge JS like a real browser. The API endpoint stays
 * on axios — it isn't CF-protected.
 *
 * Public surface:
 *   - searchProblems({ tags, minRating, maxRating, count })
 *   - fetchProblemStatement(contestId, index)
 *   - cfIdFor(contestId, index)
 *   - difficultyFromRating(rating)
 *   - shutdown()  — closes the shared browser, call from server shutdown hooks
 */

const axios = require('axios');
const { parse: parseHTML } = require('node-html-parser');
const db = require('../config/database');

// Lazy-required so the app still starts even if puppeteer/Chromium isn't installed yet.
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

const API_BASE = 'https://codeforces.com/api';
const WEB_BASE = 'https://codeforces.com';
const API_TIMEOUT  = 30000;  // 30s — CF API returns a large ~4MB JSON payload
const HTML_TIMEOUT = 20000;  // 20s — problem page HTML

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function difficultyFromRating(rating) {
  if (!rating) return 'medium';
  if (rating <= 1000) return 'easy';
  if (rating <= 1500) return 'medium';
  return 'hard';
}

function cfIdFor(contestId, index) {
  return String(contestId) + String(index);
}

/**
 * @param {Object} opts
 * @param {string[]} [opts.tags]      Optional Codeforces tags (e.g. ['dp', 'greedy'])
 * @param {number}   [opts.minRating] Optional minimum Codeforces rating
 * @param {number}   [opts.maxRating] Optional maximum Codeforces rating
 * @param {number}   [opts.count=20]  Max results to return
 * @returns {Promise<Array<{contestId, index, name, rating, difficulty, tags, cfId}>>}
 */
async function searchProblems({ tags, minRating, maxRating, count = 20 } = {}) {
  const url = `${API_BASE}/problemset.problems`;
  const params = {};
  if (Array.isArray(tags) && tags.length) params.tags = tags.join(';');

  let response;
  try {
    response = await axios.get(url, {
      params,
      timeout: API_TIMEOUT,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
  } catch (err) {
    if (err.code === 'ECONNABORTED') throw new Error('Codeforces API timed out.');
    // Codeforces returns the real reason in the response body (e.g. invalid tag name).
    // Surface it instead of just "Request failed with status code 400".
    const body = err.response && err.response.data;
    const cfMsg = body && (body.comment || body.message);
    if (cfMsg) throw new Error(`Codeforces API: ${cfMsg}`);
    throw new Error(`Codeforces API failed: ${err.message}`);
  }

  if (!response.data || response.data.status !== 'OK' || !response.data.result) {
    throw new Error('Codeforces API returned an unexpected response.');
  }

  const allProblems = response.data.result.problems || [];

  // Apply rating window
  const filtered = allProblems.filter((p) => {
    if (typeof p.rating !== 'number') return false; // skip un-rated
    if (minRating && p.rating < minRating) return false;
    if (maxRating && p.rating > maxRating) return false;
    return true;
  });

  // De-dupe against already-imported questions
  const candidateIds = filtered.map((p) => cfIdFor(p.contestId, p.index));
  const existingRows = candidateIds.length
    ? await db('game_questions').whereIn('codeforces_id', candidateIds).select('codeforces_id')
    : [];
  const existingSet = new Set(existingRows.map((r) => r.codeforces_id));

  const out = [];
  for (const p of filtered) {
    if (out.length >= count) break;
    const cfId = cfIdFor(p.contestId, p.index);
    if (existingSet.has(cfId)) continue;
    out.push({
      contestId:  p.contestId,
      index:      p.index,
      name:       p.name,
      rating:     p.rating,
      difficulty: difficultyFromRating(p.rating),
      tags:       Array.isArray(p.tags) ? p.tags : [],
      cfId,
    });
  }
  return out;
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

// Strip Codeforces' math markers ($$$x$$$ / $$x$$) so they don't appear as
// literal text. Preserves paragraph breaks (\n\n).
function stripMathMarkers(s) {
  if (!s) return '';
  let t = decodeEntities(s);
  t = t.replace(/\$\$\$([\s\S]*?)\$\$\$/g, '$1');
  t = t.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
  return t.trim();
}

// Collapse a paragraph's inline whitespace, decode entities, and strip
// Codeforces' math markers. Use for single-line text only — destroys newlines.
function cleanInline(s) {
  if (!s) return '';
  return stripMathMarkers(s).replace(/\s+/g, ' ').trim();
}

function textOf(node) {
  if (!node) return '';
  return cleanInline(String(node.text || node.innerText || ''));
}

// Walk a section's direct children and join each block-level child as its
// own paragraph (separated by a blank line). Skips .section-title headings.
function collectParagraphs(node) {
  if (!node) return '';
  const paras = [];
  for (const child of node.childNodes) {
    const cls = (child.getAttribute && child.getAttribute('class')) || '';
    if (cls.includes('section-title')) continue;
    const t = cleanInline(child.text || '');
    if (t) paras.push(t);
  }
  return paras.join('\n\n').trim();
}

// Extract sample input/output text from a <pre>. Handles modern Codeforces
// (each line in <div class="test-example-line">) and legacy (raw text with
// embedded newlines or <br>) layouts.
function extractSample(preNode) {
  if (!preNode) return '';
  const lines = preNode.querySelectorAll('.test-example-line');
  if (lines && lines.length) {
    return lines.map((l) => decodeEntities(l.text || '').trim()).join('\n').trim();
  }
  const raw = (preNode.innerHTML || preNode.text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(raw).replace(/^\n+|\n+$/g, '').trim();
}

/**
 * Scrapes the problem page and returns the structured statement.
 * Returns null on any failure — caller is expected to handle that.
 *
 * @param {number|string} contestId
 * @param {string} index
 * @returns {Promise<{description, inputSpec, outputSpec, sampleInput, sampleOutput}|null>}
 */
// Shared headless browser instance. First fetchProblemStatement() launches it,
// subsequent calls reuse the same browser. Call shutdown() to close.
let _browserPromise = null;
async function getBrowser() {
  if (!_browserPromise) {
    const pptr = getPuppeteer();
    _browserPromise = pptr.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled'],
    }).catch((err) => {
      _browserPromise = null; // allow retry on next call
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

async function fetchProblemStatement(contestId, index) {
  const urls = [
    `${WEB_BASE}/problemset/problem/${contestId}/${index}`,
    `${WEB_BASE}/contest/${contestId}/problem/${index}`,
  ];

  let browser;
  try { browser = await getBrowser(); }
  catch (err) { throw new Error(`Could not launch headless browser: ${err.message}`); }

  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.setViewport({ width: 1280, height: 800 });

  // Block MathJax from loading. Codeforces uses it to render math in the
  // browser, but it injects multiple duplicate spans per formula (rendered +
  // assistive + preview) which all end up in the extracted text. Without
  // MathJax, the DOM keeps clean $$$source$$$ literals that our regex strips.
  // Cloudflare's challenge JS is served from a different host and still runs.
  let interceptionOn = false;
  try { await page.setRequestInterception(true); interceptionOn = true; } catch (_) { /* not supported, fall through */ }
  const onRequest = (req) => {
    try {
      const u = req.url().toLowerCase();
      if (u.includes('mathjax')) { req.abort().catch(() => null); return; }
      req.continue().catch(() => null);
    } catch (_) { try { req.continue(); } catch (_) {} }
  };
  if (interceptionOn) page.on('request', onRequest);

  const attempts = [];
  let extracted = null;
  try {
    for (const url of urls) {
      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: HTML_TIMEOUT });
        const status = response ? response.status() : 0;
        const found = await page.waitForSelector('.problem-statement', { timeout: 10000 }).then(() => true).catch(() => false);

        if (!found) {
          const body = await page.content();
          const isCloudflare = /Just a moment|cf-browser-verification|challenge-platform|cf_chl_/i.test(body);
          attempts.push({ url, status, size: body.length, hasMarker: false, cloudflare: isCloudflare });
          continue;
        }

        // Extract structured text inside the browser. Since MathJax is blocked,
        // textContent gives us the raw $$$source$$$ markers (which we strip
        // post-extraction) without any duplicated rendered output.
        const data = await page.evaluate(() => {
          function clean(s) {
            return (s || '')
              .replace(/ /g, ' ')
              .replace(/[ \t]+/g, ' ')
              .replace(/[ \t]+\n/g, '\n')
              .replace(/\n[ \t]+/g, '\n')
              .replace(/\n{3,}/g, '\n\n')
              .trim();
          }
          function paragraphsOf(el) {
            if (!el) return '';
            const parts = [];
            for (const child of el.children) {
              if (child.classList && child.classList.contains('section-title')) continue;
              const t = clean(child.textContent || '');
              if (t) parts.push(t);
            }
            if (parts.length) return parts.join('\n\n');
            return clean(el.textContent || '');
          }
          function sampleOf(preEl) {
            if (!preEl) return '';
            const lines = preEl.querySelectorAll('.test-example-line');
            if (lines.length) {
              return Array.from(lines).map((l) => (l.textContent || '').trim()).join('\n').trim();
            }
            return (preEl.textContent || '').replace(/^\n+|\n+$/g, '').trim();
          }

          const s = document.querySelector('.problem-statement');
          if (!s) return null;

          const header = s.querySelector('.header');
          const titleEl = header && header.querySelector('.title');
          const title = titleEl ? clean(titleEl.textContent) : '';

          const descParts = [];
          for (const child of s.children) {
            const cls = child.className || '';
            if (cls.includes('header')) continue;
            if (cls.includes('input-specification')) continue;
            if (cls.includes('output-specification')) continue;
            if (cls.includes('sample-tests')) continue;
            if (cls.includes('note')) continue;
            // Walk inner <p> children to preserve paragraph breaks; otherwise
            // treat the whole child as one paragraph.
            const ps = child.querySelectorAll(':scope > p');
            if (ps && ps.length) {
              for (const p of ps) {
                const t = clean(p.textContent || '');
                if (t) descParts.push(t);
              }
            } else {
              const t = clean(child.textContent || '');
              if (t) descParts.push(t);
            }
          }

          const inputSpec  = paragraphsOf(s.querySelector('.input-specification')).replace(/^Input\s*/i, '').trim();
          const outputSpec = paragraphsOf(s.querySelector('.output-specification')).replace(/^Output\s*/i, '').trim();

          let sampleInput = '', sampleOutput = '';
          const sampleTests = s.querySelector('.sample-tests');
          if (sampleTests) {
            sampleInput  = sampleOf(sampleTests.querySelector('.input pre'));
            sampleOutput = sampleOf(sampleTests.querySelector('.output pre'));
          }

          return { title, descParts, inputSpec, outputSpec, sampleInput, sampleOutput };
        });

        attempts.push({ url, status, size: 0, hasMarker: true, cloudflare: false });
        if (data && (data.descParts.length || data.inputSpec || data.outputSpec)) {
          extracted = data;
          break;
        }
      } catch (err) {
        attempts.push({ url, error: err.message });
      }
    }
  } finally {
    if (interceptionOn) page.off('request', onRequest);
    await page.close().catch(() => null);
  }

  if (!extracted) {
    const detail = attempts.map((a) => {
      if (a.error) return `${a.url} → ${a.error}`;
      let note = '';
      if (a.cloudflare) note = ' (Cloudflare challenge page)';
      else if (!a.hasMarker) note = ' (no problem-statement element in response)';
      return `${a.url} → HTTP ${a.status}${note}`;
    }).join(' | ');
    console.error('[codeforces] fetchProblemStatement failed:', detail);
    const e = new Error(`Codeforces scrape failed. ${detail}`);
    e.attempts = attempts;
    throw e;
  }

  // Final cleanup pass — strip any leftover $$$math$$$ markers (in case
  // MathJax didn't finish rendering before our extraction). Preserves
  // paragraph breaks since extracted text already has the right structure.
  const description = [extracted.title, stripMathMarkers(extracted.descParts.join('\n\n'))].filter(Boolean).join('\n\n').trim();

  if (!description) return null;
  return {
    description,
    inputSpec:    stripMathMarkers(extracted.inputSpec),
    outputSpec:   stripMathMarkers(extracted.outputSpec),
    sampleInput:  extracted.sampleInput,
    sampleOutput: extracted.sampleOutput,
  };
}

module.exports = {
  searchProblems,
  fetchProblemStatement,
  cfIdFor,
  difficultyFromRating,
  shutdown,
};

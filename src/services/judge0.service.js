'use strict';

/**
 * Judge0 CE code-execution service — public instance at https://ce.judge0.com.
 *
 * Why Judge0 instead of JDoodle:
 *   - No daily quota (JDoodle's free tier is 20 runs/day, exhausts after ~4
 *     question imports at 5 test cases each).
 *   - No API key required for the public CE instance.
 *   - Modern runtimes: Node.js 22, Python 3.13, GCC 14, JDK 17, Go 1.23, etc.
 *
 * Why not Piston (the obvious alternative): the emkc.org public instance went
 * whitelist-only on 2026-02-15 and now returns 401 for /execute without
 * approval. Judge0 CE is the next-most-stable free option.
 *
 * Public surface matches jdoodle.service.js exactly so callers can swap the
 * require() line without other changes:
 *   - executeCode(code, language, stdin, timeout)
 *   - executeWithTestCases(code, language, testCases)
 *   - getSupportedLanguages()
 *   - resolveLanguage(lang)
 *   - normalizeOutput(s)
 */

const axios = require('axios');

const JUDGE0_URL = 'https://ce.judge0.com';
const HTTP_TIMEOUT_MS  = 45000;  // wait=true synchronous submission can take 20-40s for compiled langs
const REQUEST_SPACING_MS = 300;  // ce.judge0.com soft-throttles; serialize to be polite

// Map our internal language IDs → Judge0 language_id. Versions picked are the
// newest available as of 2026-05 (queried from /languages); if Judge0 retires
// a version we'll get a clean error and can update this map.
const LANGUAGE_MAP = {
  python:     109,   // Python 3.13.2
  javascript: 102,   // Node.js 22.08.0 — real Node, not Deno
  java:        91,   // OpenJDK 17.0.6
  cpp:        105,   // C++ (GCC 14.1.0)
  c_plus:     105,
  go:         107,   // Go 1.23.5
  rust:       108,   // Rust 1.85.0
  ruby:        72,   // Ruby 2.7.0
  php:         98,   // PHP 8.3.11
  csharp:      51,   // C# (Mono 6.6.0)
  c_hash:      51,
  kotlin:     111,   // Kotlin 2.1.10
  swift:       83,   // Swift 5.2.3
  typescript: 101,   // TypeScript 5.6.2
};

function resolveLanguage(lang) {
  const key = String(lang || '').toLowerCase().trim();
  return LANGUAGE_MAP[key];   // returns numeric id or undefined
}

// ── Request spacing ─────────────────────────────────────────────────────────
// ce.judge0.com is the free public instance and tends to throttle aggressive
// bursts. Serialize requests with a 300ms floor — five test cases per import
// take ~1.5s of throttling overhead, totally fine.
let _lastRequestAt = 0;
async function throttle() {
  const elapsed = Date.now() - _lastRequestAt;
  if (elapsed < REQUEST_SPACING_MS) {
    await new Promise((r) => setTimeout(r, REQUEST_SPACING_MS - elapsed));
  }
  _lastRequestAt = Date.now();
}

// ── Output normalization ────────────────────────────────────────────────────
// Identical to jdoodle.service.js: strips trailing whitespace per line,
// CRLF→LF, trims leading/trailing blank lines. Catches the common spurious
// mismatches (Python's print adds \n, AI test cases sometimes have trailing
// spaces, some compilers return CRLF on Windows hosts).
function normalizeOutput(s) {
  return String(s || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

// Judge0 status IDs (from https://ce.judge0.com/statuses):
//   1 In Queue          2 Processing
//   3 Accepted          4 Wrong Answer
//   5 Time Limit Exceeded
//   6 Compilation Error
//   7-12 Runtime Error variants (SIGSEGV, SIGXFSZ, SIGFPE, SIGABRT, NZEC, other signals)
//   13 Internal Error  14 Exec Format Error
const STATUS = {
  IN_QUEUE: 1, PROCESSING: 2,
  ACCEPTED: 3, WRONG_ANSWER: 4,
  TIME_LIMIT: 5, COMPILE_ERROR: 6,
  RUNTIME_SIGSEGV: 7, RUNTIME_SIGXFSZ: 8, RUNTIME_SIGFPE: 9,
  RUNTIME_SIGABRT: 10, RUNTIME_NZEC: 11, RUNTIME_OTHER: 12,
  INTERNAL: 13, EXEC_FORMAT: 14,
};

// ── Core execute ────────────────────────────────────────────────────────────
async function executeCode(code, language, stdin = '', timeout = HTTP_TIMEOUT_MS) {
  const langId = resolveLanguage(language);
  if (!langId) {
    return { success: false, error: `Judge0 has no mapping for language: ${language}` };
  }

  await throttle();

  try {
    // wait=true makes Judge0 hold the connection until execution finishes —
    // saves us from polling /submissions/:token/. base64_encoded=false so we
    // can send / receive plain strings.
    const { data } = await axios.post(
      `${JUDGE0_URL}/submissions/?base64_encoded=false&wait=true`,
      {
        source_code: code,
        language_id: langId,
        stdin,
        cpu_time_limit: 10,        // seconds — generous for our use
        wall_time_limit: 15,
        memory_limit:    256000,   // KB (256 MB)
      },
      { timeout, headers: { 'Content-Type': 'application/json' } },
    );

    const statusId = data.status && data.status.id;
    const stdout   = data.stdout || '';
    const stderr   = data.stderr || '';
    const compile  = data.compile_output || '';

    if (statusId === STATUS.COMPILE_ERROR) {
      return { success: false, compilationError: (compile || stderr || 'Compilation failed').trim() };
    }
    if (statusId === STATUS.TIME_LIMIT) {
      return { success: false, error: 'Code execution timed out.' };
    }
    if (statusId === STATUS.INTERNAL || statusId === STATUS.EXEC_FORMAT) {
      return { success: false, error: `Judge0 internal error (${data.status.description || 'unknown'})` };
    }
    // Runtime errors (SIGSEGV / NZEC / etc.) — surface stderr if present
    if (statusId >= STATUS.RUNTIME_SIGSEGV && statusId <= STATUS.RUNTIME_OTHER) {
      const msg = (stderr || data.message || data.status.description || 'Runtime error').trim();
      return { success: false, error: `Runtime error: ${msg.slice(0, 500)}` };
    }
    // STATUS.ACCEPTED or STATUS.WRONG_ANSWER — both mean the program ran to
    // completion. We compare stdout to the expected output ourselves, so
    // even WRONG_ANSWER is a "successful execution" from our perspective.
    if (statusId === STATUS.ACCEPTED || statusId === STATUS.WRONG_ANSWER) {
      return {
        success: true,
        output:  stdout.trim(),
        memory:  data.memory || null,
        cpuTime: data.time   || null,
      };
    }

    // Anything else (still in queue/processing — shouldn't happen with wait=true)
    return { success: false, error: `Judge0 unexpected status: ${data.status && data.status.description}` };
  } catch (err) {
    if (err.code === 'ECONNABORTED') return { success: false, error: 'Code execution timed out.' };
    if (err.response) {
      const status = err.response.status;
      if (status === 429) {
        return { success: false, rateLimited: true, error: 'Judge0 rate-limited — try again in a moment.' };
      }
      const body = err.response.data;
      const detail = body && (body.error || body.message);
      return { success: false, error: `Judge0 API error (HTTP ${status})${detail ? ': ' + detail : ''}` };
    }
    return { success: false, error: `Failed to connect to Judge0: ${err.message}` };
  }
}

// ── Multi-test runner ───────────────────────────────────────────────────────
async function executeWithTestCases(code, language, testCases) {
  const details = []; let passed = 0, totalTime = 0, maxMem = 0;
  let rateLimited = false;

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    let r = await executeCode(code, language, tc.input || '');

    // On rate-limit, wait a bit and retry once. Judge0's throttling is short-
    // term (per-second), not a daily cap like JDoodle.
    if (r.rateLimited) {
      await new Promise((res) => setTimeout(res, 1500));
      r = await executeCode(code, language, tc.input || '');
    }

    if (r.rateLimited) {
      // Still throttled — bail and mark the rest as skipped so the caller can
      // surface a clean "try again shortly" message.
      rateLimited = true;
      for (let j = i; j < testCases.length; j++) {
        details.push({
          testNumber:     j + 1,
          input:          testCases[j].input || '',
          expectedOutput: normalizeOutput(testCases[j].expected_output),
          actualOutput:   '',
          passed:         false,
          error:          'Judge0 rate-limited — could not validate.',
          skipped:        true,
        });
      }
      break;
    }

    const exp = normalizeOutput(tc.expected_output);
    const act = r.success ? normalizeOutput(r.output) : '';
    const ok  = r.success && act === exp;
    if (ok) passed++;
    if (r.cpuTime) totalTime += parseFloat(r.cpuTime) || 0;
    if (r.memory)  { const m = parseInt(r.memory, 10) || 0; if (m > maxMem) maxMem = m; }
    details.push({
      testNumber:     i + 1,
      input:          tc.input || '',
      expectedOutput: exp,
      actualOutput:   act,
      passed:         ok,
      error:          r.error || r.compilationError || null,
    });
  }

  return {
    passedTests:        passed,
    totalTests:         testCases.length,
    allPassed:          passed === testCases.length,
    details,
    rateLimited,
    totalExecutionTime: Math.round(totalTime * 1000) / 1000,
    maxMemory:          maxMem,
  };
}

// User-facing language picker. Order = display order in dropdowns. Python
// first because it's the safest default for AI-generated reference solutions.
function getSupportedLanguages() {
  return [
    { value: 'python',     label: 'Python 3' },
    { value: 'javascript', label: 'JavaScript (Node.js)' },
    { value: 'java',       label: 'Java' },
    { value: 'cpp',        label: 'C++' },
    { value: 'go',         label: 'Go' },
    { value: 'rust',       label: 'Rust' },
    { value: 'csharp',     label: 'C#' },
    { value: 'ruby',       label: 'Ruby' },
    { value: 'php',        label: 'PHP' },
    { value: 'kotlin',     label: 'Kotlin' },
    { value: 'swift',      label: 'Swift' },
    { value: 'typescript', label: 'TypeScript' },
  ];
}

module.exports = {
  executeCode,
  executeWithTestCases,
  getSupportedLanguages,
  resolveLanguage,
  normalizeOutput,
  LANGUAGE_MAP,
};

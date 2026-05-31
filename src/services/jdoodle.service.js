'use strict';
const axios  = require('axios');
const config = require('../config/env');

const JDOODLE_URL = 'https://api.jdoodle.com/v1/execute';
const LANGUAGE_MAP = { javascript: 'nodejs', python: 'python3', java: 'java', c_plus: 'cpp', cpp: 'cpp', php: 'php', ruby: 'ruby', go: 'go', csharp: 'csharp', c_hash: 'csharp', rust: 'rust', swift: 'swift', kotlin: 'kotlin', sql: 'sql' };
const VERSION_MAP  = { nodejs: '0', python3: '3', java: '0', cpp: '0', php: '0', ruby: '0', go: '0', csharp: '0', rust: '0', swift: '0', kotlin: '0', sql: '0' };

function resolveLanguage(lang) { return LANGUAGE_MAP[lang.toLowerCase().trim()] || lang; }

// Friendly error for JDoodle's daily quota exhaustion. Free tier is 20
// credits/day; most languages cost 1 credit per run. Hitting this is a config
// problem, not a solution problem, and we surface it as such so admins don't
// chase phantom bugs in the AI's reference solution.
const QUOTA_MESSAGE = "JDoodle daily quota exhausted (free tier = 20 runs/day). Wait for the quota to reset or set paid JDoodle credentials in .env. The AI's reference solution was not validated against test cases.";

async function executeCode(code, language, stdin = '', timeout = 30000) {
  if (!config.jdoodle.clientId || !config.jdoodle.clientSecret) return { success: false, error: 'JDoodle API credentials not configured. Set JDOODLE_CLIENT_ID and JDOODLE_CLIENT_SECRET in .env' };
  const jLang = resolveLanguage(language);
  try {
    const { data } = await axios.post(JDOODLE_URL, { clientId: config.jdoodle.clientId, clientSecret: config.jdoodle.clientSecret, script: code, stdin, language: jLang, versionIndex: VERSION_MAP[jLang] || '0', compileOnly: false }, { headers: { 'Content-Type': 'application/json' }, timeout });
    if (data.error) return { success: false, error: data.error };
    if (data.compilationStatus && data.compilationStatus !== 0) return { success: false, compilationError: data.output || 'Compilation failed' };
    return { success: true, output: (data.output || '').trim(), memory: data.memory || null, cpuTime: data.cpuTime || null };
  } catch (err) {
    if (err.code === 'ECONNABORTED') return { success: false, error: 'Code execution timed out.' };
    if (err.response) {
      const status = err.response.status;
      // 429 = rate-limited; some plans also use 401/402 for billing/quota
      // issues. Flag all three explicitly so callers can branch on it.
      if (status === 429 || status === 402) {
        return { success: false, rateLimited: true, error: QUOTA_MESSAGE };
      }
      return { success: false, error: `JDoodle API error (HTTP ${status})` };
    }
    return { success: false, error: `Failed to connect to JDoodle: ${err.message}` };
  }
}

// Normalize stdout for comparison. Strips trailing whitespace per line,
// collapses CRLF → LF, and trims leading/trailing blank lines. Catches the
// common spurious mismatches (Python's print adds \n, JDoodle sometimes
// returns CRLF, AI test cases occasionally have trailing spaces).
function normalizeOutput(s) {
  return String(s || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

async function executeWithTestCases(code, language, testCases) {
  const details = []; let passed = 0, totalTime = 0, maxMem = 0;
  let rateLimited = false;
  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const r  = await executeCode(code, language, tc.input || '');
    // If JDoodle is out of credits, don't burn the remaining quota on tests
    // that will all fail the same way. Bail out and let the caller surface a
    // quota error instead of a per-test "API error" parade.
    if (r.rateLimited) {
      rateLimited = true;
      for (let j = i; j < testCases.length; j++) {
        details.push({
          testNumber:     j + 1,
          input:          testCases[j].input || '',
          expectedOutput: normalizeOutput(testCases[j].expected_output),
          actualOutput:   '',
          passed:         false,
          error:          QUOTA_MESSAGE,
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
    details.push({ testNumber: i + 1, input: tc.input || '', expectedOutput: exp, actualOutput: act, passed: ok, error: r.error || r.compilationError || null });
  }
  return { passedTests: passed, totalTests: testCases.length, allPassed: passed === testCases.length, details, rateLimited, totalExecutionTime: Math.round(totalTime * 1000) / 1000, maxMemory: maxMem };
}

function getSupportedLanguages() {
  return [{ value: 'javascript', label: 'JavaScript (Node.js)' }, { value: 'python', label: 'Python 3' }, { value: 'java', label: 'Java' }, { value: 'cpp', label: 'C++' }, { value: 'php', label: 'PHP' }, { value: 'ruby', label: 'Ruby' }, { value: 'go', label: 'Go' }, { value: 'csharp', label: 'C#' }, { value: 'rust', label: 'Rust' }, { value: 'swift', label: 'Swift' }, { value: 'kotlin', label: 'Kotlin' }];
}

module.exports = { executeCode, executeWithTestCases, getSupportedLanguages, resolveLanguage, normalizeOutput, LANGUAGE_MAP };

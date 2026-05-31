'use strict';

/**
 * Question validator service.
 *
 * Given a problem statement + a target language, asks the AI for:
 *   1. A reference solution
 *   2. 5 test cases (input + expected_output)
 * Then runs that solution against each test case via JDoodle and reports how
 * many passed. The question is considered "validated" if at least 3 of 5
 * test cases produce the expected output.
 */

const axios   = require('axios');
const config  = require('../config/env');
// Code execution: swapped from JDoodle to Judge0 CE — no daily quota cap.
// Local variable name kept as `jdoodle` to avoid touching every call site;
// jdoodle.service.js stays in the tree as a paid-plan fallback.
const jdoodle = require('./judge0.service');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

// OpenRouter free-tier models, ordered by how reliably they return non-empty
// JSON for code-generation prompts. List taken from the live /api/v1/models
// endpoint — IDs go stale every few months, so re-check periodically.
// Reasoning/thinking models are intentionally excluded — they tend to wrap
// the JSON in <thinking> tags that confuse the parser.
const MODELS = [
  'qwen/qwen3-coder:free',                       // code-tuned, large context
  'openai/gpt-oss-120b:free',                    // big OpenAI OSS
  'meta-llama/llama-3.3-70b-instruct:free',     // proven, prone to 429
  'qwen/qwen3-next-80b-a3b-instruct:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'nousresearch/hermes-3-llama-3.1-405b:free',
  'z-ai/glm-4.5-air:free',
  'google/gemma-4-31b-it:free',
  'openai/gpt-oss-20b:free',
  'openrouter/free',                             // managed routing — last resort
];

const MIN_PASSING = 3;
const TARGET_CASES = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractJson(text) {
  if (!text) return null;
  // ```json … ``` fenced block
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch (_) { /* fall through */ }
  }
  // Try the outermost {...}
  const first = text.indexOf('{');
  const last  = text.lastIndexOf('}');
  if (first !== -1 && last > first) {
    try { return JSON.parse(text.slice(first, last + 1)); } catch (_) { /* fall through */ }
  }
  try { return JSON.parse(text); } catch (_) { return null; }
}

async function callOpenRouter({ system, user, model, timeout, maxTokens, temperature }) {
  const { data } = await axios.post(OPENROUTER_URL, {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user',   content: user },
    ],
    max_tokens: maxTokens,
    temperature,
  }, {
    headers: {
      Authorization: `Bearer ${config.openrouter.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': config.server.baseUrl,
      'X-Title': 'AI Assistant Question Validator',
    },
    timeout,
  });
  const choice = data && data.choices && data.choices[0];
  const content = choice && choice.message && choice.message.content;
  if (!content || !String(content).trim()) {
    const refusal = choice && choice.message && choice.message.refusal;
    return { success: false, error: refusal ? `model refused: ${refusal}` : 'empty content', retryable: true };
  }
  return { success: true, content, model };
}

async function runWithFallback({ system, user, maxTokens = 2500, temperature = 0.2, timeout = 90000 }) {
  if (!config.openrouter.apiKey) {
    return { success: false, error: 'OpenRouter API key not configured. Set OPENROUTER_API_KEY in .env' };
  }
  const failures = []; // { model, error } per attempt — surfaced to the user if every model fails
  for (const model of MODELS) {
    // Retry once per model for transient issues (empty content, brief rate-limit).
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const r = await callOpenRouter({ system, user, model, timeout, maxTokens, temperature });
        if (r.success) return r;
        failures.push({ model, error: r.error });
        console.warn(`[validator] ${model} attempt ${attempt}: ${r.error}`);
        if (!r.retryable) break;            // permanent — move to next model
        if (attempt === 1) await sleep(1500);
      } catch (err) {
        const status = err.response && err.response.status;
        if (err.code === 'ECONNABORTED') {
          failures.push({ model, error: 'timed out' });
          break; // try next model
        }
        if (status === 429) {
          // Free-tier rate-limits typically need 30-60s to clear — way longer
          // than we can stall a request. Skip straight to the next model.
          failures.push({ model, error: 'rate-limited (429)' });
          break;
        }
        if (status === 404) {
          failures.push({ model, error: 'not available (404)' });
          break;
        }
        const apiMsg = err.response && err.response.data && err.response.data.error && err.response.data.error.message;
        failures.push({ model, error: `HTTP ${status || '?'}${apiMsg ? ': ' + apiMsg : err.message ? ': ' + err.message : ''}` });
        console.warn(`[validator] ${model} attempt ${attempt} error:`, apiMsg || err.message);
        break; // try next model
      }
    }
  }
  // Compact summary of what every model said — much more useful than one error.
  const summary = failures.map((f) => `${f.model.split('/').pop()}: ${f.error}`).join('; ');
  return { success: false, error: `All AI models unavailable. ${summary}` };
}

function buildPrompt(problemData, language) {
  const sample = (problemData.sampleInput || problemData.sampleOutput)
    ? `\n\nSAMPLE INPUT:\n${problemData.sampleInput || ''}\n\nSAMPLE OUTPUT:\n${problemData.sampleOutput || ''}`
    : '';

  const system = [
    `You are a competitive-programming expert who writes correct, tested ${language} reference solutions.`,
    'You will be given a problem statement. Respond with valid JSON ONLY (no surrounding prose, no markdown fences).',
    'JSON shape (exactly):',
    '{',
    '  "solution": "<full ' + language + ' source code that reads from stdin and writes to stdout>",',
    `  "testCases": [ { "input": "...", "expected_output": "..." }, ... exactly ${TARGET_CASES} items ]`,
    '}',
    'Rules:',
    `- Generate exactly ${TARGET_CASES} test cases covering: the sample case, a minimum-size case, a small typical case, a slightly larger case, and a boundary case.`,
    '- Keep inputs SMALL — under ~50 numbers / under ~20 characters of string input. The reference solution will be re-run on JDoodle so giant inputs cause timeouts.',
    '- Each test case input MUST be raw stdin content (newlines included as actual \\n), no commentary.',
    '- Each expected_output MUST be the exact stdout the reference solution should produce, trimmed of trailing newline.',
    '- The reference solution must be self-contained, compile/run without external files, read from stdin, and write to stdout.',
    '- Do NOT include explanations, comments outside the code, or markdown fences. Only the JSON object.',
  ].join('\n');

  const user = `Problem title: ${problemData.title || '(unnamed)'}\n\nPROBLEM DESCRIPTION:\n${problemData.description || ''}\n\nINPUT SPECIFICATION:\n${problemData.inputSpec || '(not provided)'}\n\nOUTPUT SPECIFICATION:\n${problemData.outputSpec || '(not provided)'}${sample}\n\nReturn the JSON now.`;

  return { system, user };
}

/**
 * Generate a reference solution + test cases via AI, then run the solution
 * against each test case via JDoodle. Returns which test cases passed.
 *
 * @param {Object} problemData {title, description, inputSpec, outputSpec, sampleInput, sampleOutput}
 * @param {string} language    The target language (e.g. 'python', 'cpp', 'javascript')
 */
async function generateAndValidate(problemData, language) {
  if (!problemData || !problemData.description) {
    return { success: false, error: 'Missing problem description.', passedCount: 0, totalCount: 0, testCases: [] };
  }

  const { system, user } = buildPrompt(problemData, language);
  const aiResult = await runWithFallback({ system, user, maxTokens: 3500, temperature: 0.2, timeout: 90000 });
  if (!aiResult.success) {
    return { success: false, error: aiResult.error, passedCount: 0, totalCount: 0, testCases: [] };
  }

  const parsed = extractJson(aiResult.content);
  if (!parsed || typeof parsed !== 'object' || !parsed.solution || !Array.isArray(parsed.testCases)) {
    return {
      success: false,
      error: 'AI did not return a valid {solution, testCases} JSON object. Try again.',
      passedCount: 0,
      totalCount: 0,
      testCases: [],
    };
  }

  const solution = String(parsed.solution).trim();
  const aiCases = parsed.testCases
    .filter((c) => c && typeof c.input === 'string' && typeof c.expected_output === 'string');

  // Anchor validation with the scraped sample case (ground truth). The AI's
  // own expected_output values are computed mentally and frequently wrong even
  // when the solution is right; pinning the sample as test 1 means a failure
  // there is definitive proof the AI solution is broken. We then top up with
  // AI-generated cases up to TARGET_CASES total.
  const samplePresent = !!(problemData.sampleInput || problemData.sampleOutput);
  const sampleCase = samplePresent
    ? { input: problemData.sampleInput || '', expected_output: problemData.sampleOutput || '', source: 'cses-sample' }
    : null;

  const cases = sampleCase
    ? [sampleCase, ...aiCases].slice(0, TARGET_CASES)
    : aiCases.slice(0, TARGET_CASES);

  if (cases.length === 0) {
    return { success: false, error: 'AI returned no test cases.', passedCount: 0, totalCount: 0, testCases: [], solution };
  }

  // Run the reference solution against each test case via JDoodle
  let runResult;
  try {
    runResult = await jdoodle.executeWithTestCases(solution, language, cases);
  } catch (err) {
    return {
      success: false,
      error: `JDoodle execution failed: ${err.message}`,
      passedCount: 0,
      totalCount: cases.length,
      testCases: [],
      solution,
    };
  }

  // Code-execution backend is rate-limiting — don't pretend the AI's solution
  // is broken. The solution may be perfectly correct; we just couldn't run
  // it. With Judge0 CE this is short-term throttling (per-second), so a retry
  // in a moment usually works.
  if (runResult.rateLimited) {
    console.error('[validator] code executor rate-limited — could not validate "' + (problemData.title || 'untitled') + '"');
    return {
      success: false,
      rateLimited: true,
      error: 'Code-execution backend is throttling (free Judge0 CE public instance). Wait ~30 seconds and retry the import. The AI\'s reference solution wasn\'t validated.',
      passedCount: 0,
      totalCount: cases.length,
      testCases: [],
      solution,
    };
  }

  const details = runResult.details || [];

  // Sample case is the correctness anchor: it has CSES's ground-truth output,
  // so if it matches the AI solution's output, the solution is verifiably
  // correct. If it doesn't match, the solution is broken — reject regardless
  // of how many AI cases happen to pass.
  let sampleOk = true;        // true when there's no sample to check OR sample passed
  let sampleFailDetail = null;
  if (sampleCase) {
    const d = details[0];
    sampleOk = !!(d && d.passed);
    if (!sampleOk) sampleFailDetail = d;
  }

  // Build the saved test set. For the sample case we keep CSES's canonical
  // expected output. For AI-supplied cases, the AI's self-reported
  // expected_output is unreliable (the AI computes it mentally and often gets
  // it wrong even when its solution is right), so we substitute the reference
  // solution's actual output — which is by definition what the question
  // requires solvers to match. Cases where the solution errored out (compile
  // error, runtime exception, timeout) get dropped.
  const finalCases = [];
  details.forEach((d, i) => {
    const tc = cases[i];
    if (tc.source === 'cses-sample') {
      if (d.passed) finalCases.push({ input: tc.input, expected_output: tc.expected_output });
    } else if (!d.error && d.actualOutput !== undefined && d.actualOutput !== null) {
      finalCases.push({ input: tc.input, expected_output: d.actualOutput });
    }
  });

  const totalCount  = cases.length;
  const passedCount = finalCases.length;
  const ok = sampleOk && finalCases.length >= MIN_PASSING;

  // Log AI solution + per-test details server-side so the admin can diagnose
  // failures without wiring up a debug UI.
  if (!ok) {
    console.error('[validator] validation failed for problem:', problemData.title || '(no title)');
    console.error('[validator] language:', language, '— kept', passedCount, '/', totalCount, 'cases; sampleOk =', sampleOk);
    console.error('[validator] AI solution:\n' + solution);
    details.forEach((d, i) => {
      const tag = d.passed ? 'PASS' : 'FAIL';
      const src = cases[i].source === 'cses-sample' ? ' (CSES sample)' : '';
      console.error(`[validator]  test ${i + 1} ${tag}${src}`);
      if (!d.passed) {
        console.error('[validator]    input:    ' + JSON.stringify(d.input));
        console.error('[validator]    expected: ' + JSON.stringify(d.expectedOutput));
        console.error('[validator]    actual:   ' + JSON.stringify(d.actualOutput));
        if (d.error) console.error('[validator]    error:    ' + d.error);
      }
    });
  }

  // Short, admin-readable hint pointing at the most informative failure.
  let failureHint = null;
  const trunc = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; };
  if (!sampleOk && sampleFailDetail) {
    if (sampleFailDetail.error) {
      const short = String(sampleFailDetail.error).split('\n').slice(0, 2).join(' ').slice(0, 220);
      failureHint = `Sample test error: ${short}`;
    } else {
      failureHint = `Sample test: expected "${trunc(sampleFailDetail.expectedOutput, 60)}" but got "${trunc(sampleFailDetail.actualOutput, 60)}"`;
    }
  } else if (!ok) {
    const firstErr = details.find((d) => d.error);
    if (firstErr) {
      const short = String(firstErr.error).split('\n').slice(0, 2).join(' ').slice(0, 220);
      failureHint = `Test ${firstErr.testNumber} error: ${short}`;
    }
  }

  let errorMsg = null;
  if (!ok) {
    if (!sampleOk) {
      // Distinguish "solution ran but produced wrong output" (real mismatch,
      // probably needs a different language or retry) from "solution couldn't
      // be run at all" (JDoodle / compile / runtime error — don't blame the
      // AI's logic, it never executed).
      if (sampleFailDetail && sampleFailDetail.error) {
        errorMsg = `Sample case couldn't be executed. ${failureHint || ''}`.trim();
      } else {
        errorMsg = `AI's reference solution ran but its output doesn't match the scraped sample.${failureHint ? ' ' + failureHint : ''} Try a different language or retry.`;
      }
    } else {
      errorMsg = `Only ${finalCases.length}/${totalCount} test cases were usable. Need at least ${MIN_PASSING}.${failureHint ? ' ' + failureHint : ''}`;
    }
  }

  return {
    success:     ok,
    testCases:   finalCases,
    passedCount,
    totalCount,
    solution,
    failureHint,
    error:       errorMsg,
  };
}

module.exports = { generateAndValidate, MIN_PASSING, TARGET_CASES };

'use strict';
const axios  = require('axios');
const config = require('../config/env');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

/**
 * Models to try in order of quality / reliability.
 * `openrouter/free` auto-routes but can pick weak models,
 * so we prefer specific well-known models first.
 */
const MODELS = [
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'openrouter/free',
];

/** Sleep helper for retry delays */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Build the system prompt for code review.
 * Emphasises accuracy — the model must only report real issues.
 */
function buildSystemPrompt(language) {
  return [
    `You are a senior ${language} software engineer performing a thorough code review.`,
    '',
    'RULES — follow these strictly:',
    '1. **Only report issues that genuinely exist in the code.** Never fabricate, guess, or invent problems.',
    '2. Read the code character-by-character before claiming any syntax or naming issue.',
    '3. Do NOT report spacing/style issues unless they would cause a compilation or runtime error.',
    '4. Focus on issues that actually affect correctness, logic, and runtime behaviour.',
    '',
    'REVIEW STRUCTURE (use this exact Markdown format):',
    '',
    '## Code Review',
    '',
    '### Overall Assessment',
    'A brief 2-3 sentence summary of the code.',
    '',
    '### Logical Errors',
    'List any logical errors: wrong conditions, off-by-one, operator precedence, wrong variable, flawed algorithm. For each, show the problematic line, explain what is wrong, and provide the fix.',
    '',
    '### Bugs & Runtime Errors',
    'List any bugs that would cause crashes, exceptions, or wrong output at runtime.',
    '',
    '### Performance',
    'Any performance concerns (unnecessary allocations, O(n²) where O(n) is possible, etc.).',
    '',
    '### Security',
    'Any security issues (injection, hardcoded secrets, etc.). Write "No issues found." if none.',
    '',
    '### Best Practices',
    'Suggestions for cleaner, more idiomatic code.',
    '',
    '### Rating',
    'Give a final rating as: **Rating: X/10**',
    '',
    'If a section has no issues, write "No issues found." — do NOT invent problems to fill it.',
  ].join('\n');
}

/**
 * Send a single review request to OpenRouter.
 */
async function callOpenRouter(code, language, model, timeout) {
  const { data } = await axios.post(OPENROUTER_URL, {
    model,
    messages: [
      { role: 'system', content: buildSystemPrompt(language) },
      { role: 'user',   content: `Review this ${language} code:\n\`\`\`${language}\n${code}\n\`\`\`` },
    ],
    max_tokens: 2500,
    temperature: 0.2,
  }, {
    headers: {
      Authorization: `Bearer ${config.openrouter.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': config.server.baseUrl,
      'X-Title': 'AI Assistant Code Review',
    },
    timeout,
  });

  const feedback = data?.choices?.[0]?.message?.content;
  if (!feedback) return { success: false, error: 'Empty response from AI model' };
  return { success: true, feedback, model, rating: extractRating(feedback) };
}

/**
 * Review code with automatic retry & model fallback.
 *
 * On 429 (rate-limit) or 404 (model unavailable) → try the next model.
 */
async function reviewCode(code, language, options = {}) {
  if (!config.openrouter.apiKey) {
    return { success: false, error: 'OpenRouter API key not configured. Set OPENROUTER_API_KEY in .env' };
  }

  const timeout     = options.timeout || 60000;
  const modelsToTry = options.model ? [options.model] : [...MODELS];
  let lastError     = '';

  for (const model of modelsToTry) {
    try {
      const result = await callOpenRouter(code, language, model, timeout);
      if (result.success) return result;
      lastError = result.error;
    } catch (err) {
      const status = err.response?.status;

      // 429 (rate-limited) or 404 (model not found) → try next model
      if (status === 429 || status === 404) {
        lastError = status === 429 ? 'Model rate-limited' : `Model ${model} unavailable`;
        if (status === 429) await sleep(2000);
        continue;
      }

      if (err.code === 'ECONNABORTED') {
        return { success: false, error: 'AI review timed out. Please try again.' };
      }

      if (err.response) {
        const apiMsg = err.response.data?.error?.message || '';
        return { success: false, error: `OpenRouter error (HTTP ${status})${apiMsg ? ': ' + apiMsg : ''}` };
      }

      return { success: false, error: `Failed to connect to AI service: ${err.message}` };
    }
  }

  return {
    success: false,
    error: `All AI models are currently unavailable (${lastError}). Please wait a minute and try again.`,
  };
}

function extractRating(text) {
  for (const pat of [/(\d+)\s*\/\s*10/, /rating[:\s]*(\d+)/i, /(\d+)\s*out\s*of\s*10/i]) {
    const m = text.match(pat);
    if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 10) return n; }
  }
  return null;
}

module.exports = { reviewCode, extractRating };

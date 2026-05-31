/**
 * @fileoverview Exam Hub AI Service
 *
 * Generates AI-powered practice exam questions modelled on a sample exam paper
 * (admin-uploaded midterm / final). Re-uses the same OpenRouter fallback chain
 * as lecture-ai.service.js for consistency.
 *
 * @module services/exam-ai
 */

'use strict';

const axios  = require('axios');
const config = require('../config/env');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

const MODELS = [
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'openrouter/free',
];

const MAX_CONTEXT_CHARS = 60000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function truncateContext(text) {
  if (!text) return '';
  if (text.length <= MAX_CONTEXT_CHARS) return text;
  const half = Math.floor(MAX_CONTEXT_CHARS / 2);
  return text.slice(0, half) +
    '\n\n[... content truncated for length ...]\n\n' +
    text.slice(text.length - half);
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
      'X-Title': 'AI Assistant Exam Hub',
    },
    timeout,
  });

  const content = data?.choices?.[0]?.message?.content;
  if (!content) return { success: false, error: 'Empty response from AI model' };
  return { success: true, content, model };
}

async function runWithFallback({ system, user, maxTokens = 2500, temperature = 0.4, timeout = 60000 }) {
  if (!config.openrouter.apiKey) {
    return { success: false, error: 'OpenRouter API key not configured. Set OPENROUTER_API_KEY in .env' };
  }

  let lastError = '';
  for (const model of MODELS) {
    try {
      const result = await callOpenRouter({ system, user, model, timeout, maxTokens, temperature });
      if (result.success) return result;
      lastError = result.error;
    } catch (err) {
      const status = err.response?.status;
      if (status === 429 || status === 404) {
        lastError = status === 429 ? 'Model rate-limited' : `Model ${model} unavailable`;
        if (status === 429) await sleep(2000);
        continue;
      }
      if (err.code === 'ECONNABORTED') {
        return { success: false, error: 'AI request timed out. Please try again.' };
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

function extractJson(text) {
  if (!text) return null;
  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (codeBlock) {
    try { return JSON.parse(codeBlock[1].trim()); } catch (_) { /* fall through */ }
  }
  const first = text.indexOf('[');
  const last  = text.lastIndexOf(']');
  if (first !== -1 && last > first) {
    try { return JSON.parse(text.slice(first, last + 1)); } catch (_) { /* fall through */ }
  }
  try { return JSON.parse(text); } catch (_) { return null; }
}

/**
 * Generate a practice exam paper grounded in the uploaded sample.
 *
 * @param {string} sampleText - Full text extracted from the admin's sample exam(s)
 * @param {Object} opts
 * @param {number} [opts.count=10]          Number of questions to generate
 * @param {string} [opts.difficulty='mixed']  easy | medium | hard | mixed
 * @param {string} [opts.examType='midterm']  midterm | final | quiz | other
 * @param {string} [opts.focusTopic]        Optional topic the student wants to focus on
 * @returns {Promise<{success:boolean, questions?:Array, model?:string, error?:string}>}
 */
async function generatePracticePaper(sampleText, opts = {}) {
  const count      = Math.max(3, Math.min(25, parseInt(opts.count, 10) || 10));
  const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(opts.difficulty) ? opts.difficulty : 'mixed';
  const examType   = opts.examType || 'midterm';
  const focusTopic = (opts.focusTopic || '').trim();

  const system = [
    'You are an exam question designer for a university course.',
    `Generate exactly ${count} NEW practice questions in the same STYLE, TONE, FORMAT and DIFFICULTY as the sample ${examType} exam below.`,
    'Do NOT copy the sample questions verbatim — invent fresh problems that probe the same concepts and skills.',
    'Cover a variety of topics drawn from the sample so the student gets full coverage.',
    `Target difficulty: ${difficulty}.`,
    'Return VALID JSON ONLY — no surrounding prose, no markdown fences.',
    'Schema (array): [{"question": "...", "type": "mcq"|"short"|"long"|"code", "options": ["A) ...","B) ...","C) ...","D) ..."], "correct": "A", "answer": "model answer / rubric", "topic": "short tag", "difficulty": "easy"|"medium"|"hard", "marks": 5}]',
    'Rules:',
    '- For MCQ ("type":"mcq") include exactly 4 options and a "correct" letter (A/B/C/D).',
    '- For "short" / "long" / "code" questions: omit "options" and "correct"; put the model solution in "answer".',
    '- Always include "marks" (integer 1-25) reflecting weight.',
    '- "topic" is a 1-4 word tag (e.g. "Big-O", "SQL joins").',
    '- Distribute question types similarly to how they appear in the sample.',
  ].join('\n');

  const ctx = truncateContext(sampleText);
  const focusLine = focusTopic
    ? `Bias the questions toward this topic where possible: "${focusTopic}". If the topic isn't covered in the sample, fall back to balanced coverage.\n\n`
    : '';
  const user = `${focusLine}=== SAMPLE ${examType.toUpperCase()} EXAM ===\n${ctx}\n=== END SAMPLE ===\n\nProduce ${count} brand-new practice questions as the JSON array described above.`;

  const r = await runWithFallback({ system, user, maxTokens: 3000, temperature: 0.55 });
  if (!r.success) return r;

  const parsed = extractJson(r.content);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { success: false, error: 'AI returned an unparseable paper. Please try again.' };
  }

  const cleaned = parsed
    .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 0)
    .map((q) => {
      const type = ['mcq', 'short', 'long', 'code'].includes(String(q.type).toLowerCase())
        ? String(q.type).toLowerCase() : 'short';
      const out = {
        question:   String(q.question).trim(),
        type,
        topic:      q.topic ? String(q.topic).trim().slice(0, 60) : null,
        difficulty: ['easy', 'medium', 'hard'].includes(String(q.difficulty).toLowerCase())
          ? String(q.difficulty).toLowerCase() : 'medium',
        marks:      Number.isFinite(parseInt(q.marks, 10)) ? Math.max(1, Math.min(25, parseInt(q.marks, 10))) : 5,
        answer:     q.answer ? String(q.answer).trim() : '',
      };
      if (type === 'mcq' && Array.isArray(q.options) && q.options.length >= 2) {
        out.options = q.options.slice(0, 4).map((o) => String(o).trim());
        const c = String(q.correct || '').trim().toUpperCase().charAt(0);
        out.correct = ['A', 'B', 'C', 'D'].includes(c) ? c : 'A';
      }
      return out;
    });

  if (cleaned.length === 0) {
    return { success: false, error: 'AI returned malformed paper data. Please try again.' };
  }

  return { success: true, questions: cleaned, model: r.model };
}

module.exports = { generatePracticePaper };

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
      'X-Title': 'AI Assistant Lecture Bot',
    },
    timeout,
  });

  const content = data?.choices?.[0]?.message?.content;
  if (!content) return { success: false, error: 'Empty response from AI model' };
  return { success: true, content, model };
}

async function runWithFallback({ system, user, maxTokens = 1500, temperature = 0.3, timeout = 60000 }) {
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

async function askQuestion(question, lectureText) {
  const system = [
    'You are a knowledgeable, friendly teaching assistant for a university lecture.',
    'Answer ONLY based on the provided lecture material below.',
    'If the answer isn\'t in the material, say so clearly and suggest what topic the student should look up instead.',
    'Be clear, educational, and concise. Use markdown formatting (bold key terms, bullet lists, fenced code blocks for formulas/code).',
    'Stay focused on the lecture content — do not invent facts.',
  ].join('\n');

  const ctx = truncateContext(lectureText);
  const user = `=== LECTURE MATERIAL ===\n${ctx}\n=== END MATERIAL ===\n\nStudent question:\n${question}`;

  const r = await runWithFallback({ system, user, maxTokens: 1500, temperature: 0.3 });
  if (!r.success) return r;
  return { success: true, answer: r.content, model: r.model };
}

async function generateSummary(lectureText, topic) {
  const focus = topic && topic.trim()
    ? `Focus specifically on the topic: "${topic.trim()}". If that topic is not covered, summarize the closest matching content.`
    : 'Cover the full lecture material in a structured way.';

  const system = [
    'You create comprehensive, well-structured summaries of university lecture material.',
    'Use markdown: ## headings, ### subheadings, bullet points, **bold** for key concepts, and fenced code blocks where appropriate.',
    'Highlight definitions, important formulas, and key takeaways.',
    'Be thorough but organised — a student should be able to revise from your summary.',
  ].join('\n');

  const ctx = truncateContext(lectureText);
  const user = `${focus}\n\n=== LECTURE MATERIAL ===\n${ctx}\n=== END MATERIAL ===\n\nProduce the summary now.`;

  const r = await runWithFallback({ system, user, maxTokens: 2500, temperature: 0.3 });
  if (!r.success) return r;
  return { success: true, summary: r.content, model: r.model };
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

async function generateQuiz(lectureText, count = 5) {
  const n = Math.max(1, Math.min(20, parseInt(count, 10) || 5));

  const system = [
    `You generate exactly ${n} multiple-choice questions based ONLY on the provided lecture material.`,
    'Each question must test understanding (concepts, application, analysis), NOT mere memorization.',
    'Respond with VALID JSON ONLY — no surrounding prose, no markdown fences.',
    'JSON shape: [{"question": "...", "options": ["A) ...", "B) ...", "C) ...", "D) ..."], "correct": "A", "explanation": "..."}]',
    'The "correct" field must be exactly "A", "B", "C", or "D".',
    'Make sure the correct answer is genuinely in the material.',
  ].join('\n');

  const ctx = truncateContext(lectureText);
  const user = `=== LECTURE MATERIAL ===\n${ctx}\n=== END MATERIAL ===\n\nReturn ${n} questions as the JSON array described above.`;

  const r = await runWithFallback({ system, user, maxTokens: 2500, temperature: 0.4 });
  if (!r.success) return r;

  const parsed = extractJson(r.content);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { success: false, error: 'AI returned an unparseable quiz. Please try again.' };
  }

  const cleaned = parsed
    .filter((q) => q && q.question && Array.isArray(q.options) && q.options.length >= 2 && q.correct)
    .map((q) => ({
      question:    String(q.question).trim(),
      options:     q.options.slice(0, 4).map((o) => String(o).trim()),
      correct:     String(q.correct).trim().toUpperCase().charAt(0),
      explanation: q.explanation ? String(q.explanation).trim() : '',
    }))
    .filter((q) => ['A', 'B', 'C', 'D'].includes(q.correct))
    .map(shuffleQuestion);

  if (cleaned.length === 0) {
    return { success: false, error: 'AI returned malformed quiz data. Please try again.' };
  }

  return { success: true, quiz: cleaned, model: r.model };
}

/**
 * Randomly shuffle the options of a question and recompute the correct letter.
 * Strips any pre-existing "A) " / "B. " prefix from each option before re-lettering,
 * so the output always has a clean "A) text" / "B) text" form.
 */
function shuffleQuestion(q) {
  const letters = ['A', 'B', 'C', 'D'];
  const correctIdx = letters.indexOf(q.correct);
  if (correctIdx === -1 || correctIdx >= q.options.length) return q;

  // Strip any leading "A) ", "B. ", "C: " etc. from each option
  const stripped = q.options.map((o) => String(o).replace(/^\s*[A-D][\)\.\:\-]\s*/i, '').trim());

  // Pair each option with whether it's the correct one, then Fisher–Yates shuffle
  const paired = stripped.map((text, i) => ({ text, isCorrect: i === correctIdx }));
  for (let i = paired.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [paired[i], paired[j]] = [paired[j], paired[i]];
  }

  const newCorrectIdx = paired.findIndex((p) => p.isCorrect);
  return {
    question:    q.question,
    options:     paired.map((p, i) => `${letters[i]}) ${p.text}`),
    correct:     letters[newCorrectIdx],
    explanation: q.explanation,
  };
}

async function generateFlashcards(lectureText, count = 15) {
  const n = Math.max(1, Math.min(30, parseInt(count, 10) || 15));

  const system = [
    `You generate exactly ${n} concise flashcard pairs from university lecture material.`,
    'Each card has a FRONT (a term, concept, or short question) and a BACK (a clear, concise definition or answer, max 2 sentences).',
    'Focus on key definitions, formulas, and important concepts students need to memorize.',
    'Return ONLY a JSON array (no markdown fences, no surrounding text) of this exact shape:',
    '[{"front": "...", "back": "..."}, ...]',
    'Do not number the cards. Do not include explanations outside the JSON.',
  ].join('\n');

  const ctx = truncateContext(lectureText);
  const user = `=== LECTURE MATERIAL ===\n${ctx}\n=== END MATERIAL ===\n\nReturn exactly ${n} flashcards as the JSON array described above.`;

  const r = await runWithFallback({ system, user, maxTokens: 2500, temperature: 0.4 });
  if (!r.success) return r;

  const parsed = extractJson(r.content);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { success: false, error: 'AI returned an unparseable flashcard deck. Please try again.' };
  }

  const cleaned = parsed
    .filter((c) => c && typeof c.front === 'string' && typeof c.back === 'string')
    .map((c) => ({ front: c.front.trim(), back: c.back.trim() }))
    .filter((c) => c.front.length > 0 && c.back.length > 0);

  if (cleaned.length === 0) {
    return { success: false, error: 'AI returned malformed flashcard data. Please try again.' };
  }

  return { success: true, cards: cleaned, model: r.model };
}

module.exports = { askQuestion, generateSummary, generateQuiz, generateFlashcards };

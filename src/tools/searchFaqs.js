const { z } = require('zod');
const { authenticateCaller } = require('../services/authorizationService');
const { dataService } = require('../services/dataService');
const { normalizeCalendarDate } = require('../utils/dateUtils');
const { requiredNonEmptyString, parseToolArgs } = require('../utils/validation');

const searchFaqsArgsSchema = z
  .object({
    query: requiredNonEmptyString('query', 500)
  })
  .strict();

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'have', 'has', 'had', 'i', 'me', 'my', 'we', 'our',
  'you', 'your', 'they', 'their', 'it', 'its', 'this', 'that', 'these', 'those',
  'what', 'which', 'whom', 'when', 'where', 'why', 'how', 'to', 'of',
  'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into', 'about', 'if',
  'or', 'and', 'not', 'no', 'yes', 'there', 'here', 'any', 'all', 'each',
  'every', 'some', 'get', 'got', 'make', 'made', 'take', 'takes', 'many',
  'much', 'per', 'very', 'please', 'tell', 'know', 'want', 'need', 'like',
  'happen', 'happens', 'happened'
]);

const WEAK_TERMS = new Set(['long', 'often', 'time', 'times', 'day', 'days', 'policy', 'fee']);
const GENERIC_DOMAIN_TERMS = new Set(['program', 'alcovia', 'student', 'session', 'coach', 'mentor']);

const SYNONYMS = new Map([
  ['programme', 'program'],
  ['programs', 'program'],
  ['programmes', 'program'],
  ['instalments', 'installment'],
  ['instalment', 'installment'],
  ['installments', 'installment'],
  ['payment', 'pay'],
  ['payments', 'pay'],
  ['summarised', 'summarize'],
  ['summarized', 'summarize'],
  ['1-on-1', '1on1'],
  ['one-on-one', '1on1'],
  ['move', 'reschedule'],
  ['moving', 'reschedule'],
  ['moved', 'reschedule'],
  ['postpone', 'reschedule'],
  ['postponed', 'reschedule'],
  ['postponing', 'reschedule'],
  ['rescheduling', 'reschedule'],
  ['rescheduled', 'reschedule'],
  ['holiday', 'break'],
  ['holidays', 'break'],
  ['vacation', 'break'],
  ['vacations', 'break'],
  ['college', 'university'],
  ['colleges', 'university'],
  ['children', 'child'],
  ['kid', 'child'],
  ['kids', 'child'],
  ['brother', 'sibling'],
  ['brothers', 'sibling'],
  ['sister', 'sibling'],
  ['sisters', 'sibling'],
  ['siblings', 'sibling'],
  ['skip', 'miss'],
  ['skipped', 'miss'],
  ['skipping', 'miss'],
  ['absent', 'miss'],
  ['absence', 'miss'],
  ['monthly', 'month'],
  ['months', 'month'],
  ['refunds', 'refund']
]);

function stemToken(token) {
  let w = SYNONYMS.get(token) || token;
  if (w.length <= 3) {
    return w;
  }
  if (w.endsWith('ies') && w.length > 4) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3);
  } else if (w.endsWith('ed') && w.length > 4) {
    w = w.slice(0, -2);
  } else if (w.endsWith('es') && w.length > 4) {
    w = w.slice(0, -2);
  } else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) {
    w = w.slice(0, -1);
  }
  if (w.endsWith('e') && w.length > 3) {
    w = w.slice(0, -1);
  }
  return w;
}

function tokenize(text) {
  const normalized = text
    .toLowerCase()
    .replace(/one-on-one|1-on-1/g, ' 1on1 ')
    .replace(/check[-\s]?ins?/g, ' checkin ')
    .replace(/\bmoney[-\s]+back\b/g, ' refund ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!normalized) {
    return [];
  }

  return normalized
    .split(/\s+/)
    .filter((word) => word && !STOP_WORDS.has(word))
    .map((word) => ({
      raw: SYNONYMS.get(word) || word,
      stem: stemToken(word)
    }));
}

function buildFaqIndex(faqs, role) {
  const visible = faqs.filter((faq) => {
    if (faq.audience === 'internal') {
      return role === 'coach';
    }
    return faq.audience === 'all';
  });

  // Keep only the latest updated_at entry when duplicate questions exist (F017 > F002, F018 > F003)
  const latestByQuestion = new Map();
  for (const faq of visible) {
    const key = faq.question.trim().toLowerCase();
    const existing = latestByQuestion.get(key);
    const faqDate = normalizeCalendarDate(faq.updated_at)?.isoDate || String(faq.updated_at || '');
    const existingDate = existing
      ? normalizeCalendarDate(existing.updated_at)?.isoDate || String(existing.updated_at || '')
      : '';
    if (!existing || faqDate > existingDate) {
      latestByQuestion.set(key, faq);
    }
  }
  return Array.from(latestByQuestion.values());
}

function scoreFaq(faq, queryTokens, normalizedQuery) {
  const questionTokens = tokenize(faq.question);
  const answerTokens = tokenize(faq.answer);
  const categoryTokens = tokenize(faq.category || '');

  const qRaw = new Set(questionTokens.map((t) => t.raw));
  const qStem = new Set(questionTokens.map((t) => t.stem));
  const aRaw = new Set(answerTokens.map((t) => t.raw));
  const aStem = new Set(answerTokens.map((t) => t.stem));
  const cStem = new Set(categoryTokens.map((t) => t.stem));

  let matchedCount = 0;
  let matchedQuestionCount = 0;
  let strongMatches = 0;
  let strongNonGenericMatches = 0;
  let score = 0;

  for (const qt of queryTokens) {
    let tokenScore = 0;

    if (qRaw.has(qt.raw)) {
      tokenScore = Math.max(tokenScore, 4);
      matchedQuestionCount += 1;
    } else if (qStem.has(qt.stem)) {
      tokenScore = Math.max(tokenScore, 3);
      matchedQuestionCount += 1;
    }

    if (aRaw.has(qt.raw)) {
      tokenScore = Math.max(tokenScore, 2);
    } else if (aStem.has(qt.stem)) {
      tokenScore = Math.max(tokenScore, 1.5);
    }

    if (cStem.has(qt.stem)) {
      tokenScore = Math.max(tokenScore, 1);
    }

    if (tokenScore > 0) {
      score += tokenScore;
      matchedCount += 1;
      if (!WEAK_TERMS.has(qt.raw)) {
        strongMatches += 1;
        if (!GENERIC_DOMAIN_TERMS.has(qt.raw)) {
          strongNonGenericMatches += 1;
        }
      }
    }
  }

  if (matchedCount === 0 || strongMatches === 0) {
    return 0;
  }

  if (matchedQuestionCount === 0 && queryTokens.length >= 2 && strongNonGenericMatches < 2) {
    return 0;
  }

  const coverage = matchedCount / queryTokens.length;
  if (queryTokens.length >= 4 && coverage < 0.55) {
    return 0;
  }
  if (queryTokens.length >= 2 && (matchedCount < 2 || coverage < 0.5)) {
    return 0;
  }

  const qLower = faq.question.toLowerCase();
  if (qLower.includes(normalizedQuery)) {
    score += 6;
  }

  const questionPrecision = matchedQuestionCount / Math.max(questionTokens.length, 1);
  score += coverage * 4 + questionPrecision * 4;
  return score;
}

async function searchFaqs({ callerId, role, args }) {
  const validArgs = parseToolArgs(searchFaqsArgsSchema, args, 'search_faqs');

  const caller = authenticateCaller({ callerId, role });
  const normalizedQuery = validArgs.query.trim().toLowerCase().replace(/\s+/g, ' ');
  const queryTokens = tokenize(normalizedQuery);

  const uniqueQueryTokens = [];
  const seenStems = new Set();
  for (const t of queryTokens) {
    if (!seenStems.has(t.stem)) {
      seenStems.add(t.stem);
      uniqueQueryTokens.push(t);
    }
  }

  if (uniqueQueryTokens.length === 0) {
    return { results: [] };
  }

  const candidates = buildFaqIndex(dataService.getAllFaqs(), caller.role);

  const scored = candidates
    .map((faq) => ({
      faq,
      score: scoreFaq(faq, uniqueQueryTokens, normalizedQuery)
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      const bDate = normalizeCalendarDate(b.faq.updated_at)?.isoDate || String(b.faq.updated_at || '');
      const aDate = normalizeCalendarDate(a.faq.updated_at)?.isoDate || String(a.faq.updated_at || '');
      if (bDate !== aDate) {
        return bDate.localeCompare(aDate);
      }
      return a.faq.faq_id.localeCompare(b.faq.faq_id);
    });

  return {
    results: scored.map(({ faq }) => ({
      faq_id: faq.faq_id,
      question: faq.question,
      answer: faq.answer,
      updated_at: faq.updated_at
    }))
  };
}

module.exports = { searchFaqs };

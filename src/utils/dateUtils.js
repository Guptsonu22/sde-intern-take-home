const { IST_OFFSET_MINUTES, RESCHEDULE_POLICY } = require('../config/config');

const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const ISO_WITHOUT_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;

const YYYY_MM_DD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const DD_MM_YYYY_REGEX = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const TIME_ONLY_REGEX = /^\d{1,2}(:\d{2}){0,2}\s*(am|pm)?$/i;
const NATURAL_DATETIME_HINT_REGEX =
  /\b(today|tomorrow|yesterday|next|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|morning|afternoon|evening|night|noon|midnight|week|month|am|pm|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b|(?:\d|\b)(ist|utc|gmt)\b/i;

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

function isValidTimeParts(hour, minute, second) {
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Normalizes 'YYYY-MM-DD' or 'DD/MM/YYYY' strings to { isoDate, year, month, day }.
 * Returns null if format or calendar date is invalid.
 */
function normalizeCalendarDate(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const str = raw.trim();
  let year;
  let month;
  let day;

  const isoMatch = YYYY_MM_DD_REGEX.exec(str);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const slashMatch = DD_MM_YYYY_REGEX.exec(str);
    if (!slashMatch) {
      return null;
    }
    day = Number(slashMatch[1]);
    month = Number(slashMatch[2]);
    year = Number(slashMatch[3]);
  }

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  return {
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
    year,
    month,
    day
  };
}

/**
 * Parses an ISO-8601 timestamp with explicit timezone offset ('Z' or '+HH:MM'/'-HH:MM').
 * Returns epoch milliseconds or null if invalid.
 */
function parseIsoTimestampMs(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const str = raw.trim();
  const match = ISO_WITH_TZ_REGEX.exec(str);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (!isValidCalendarDate(year, month, day) || !isValidTimeParts(hour, minute, second)) {
    return null;
  }

  const normalizedIso = str.replace('t', 'T').replace('z', 'Z');
  const epochMs = Date.parse(normalizedIso);
  return Number.isFinite(epochMs) ? epochMs : null;
}

/**
 * Classifies a requested reschedule datetime into:
 * - { kind: 'valid', iso, epochMs }
 * - { kind: 'ambiguous', reason }
 * - { kind: 'invalid', reason }
 */
function classifyRescheduleDatetime(raw) {
  if (typeof raw !== 'string') {
    return { kind: 'invalid', reason: 'new_datetime must be a string.' };
  }
  const str = raw.trim();
  if (!str) {
    return { kind: 'invalid', reason: 'new_datetime must not be empty.' };
  }

  const epochMs = parseIsoTimestampMs(str);
  if (epochMs !== null) {
    return {
      kind: 'valid',
      iso: str.replace('t', 'T').replace('z', 'Z'),
      epochMs
    };
  }

  // ISO date-time missing timezone offset (e.g., "2026-12-28T17:30:00")
  const noTzMatch = ISO_WITHOUT_TZ_REGEX.exec(str);
  if (noTzMatch) {
    const year = Number(noTzMatch[1]);
    const month = Number(noTzMatch[2]);
    const day = Number(noTzMatch[3]);
    const hour = Number(noTzMatch[4]);
    const minute = Number(noTzMatch[5]);
    const second = noTzMatch[6] ? Number(noTzMatch[6]) : 0;
    if (!isValidCalendarDate(year, month, day) || !isValidTimeParts(hour, minute, second)) {
      return { kind: 'invalid', reason: 'new_datetime contains an invalid calendar date or time.' };
    }
    return {
      kind: 'ambiguous',
      reason: 'new_datetime is missing an explicit timezone offset (e.g. +05:30 or Z).'
    };
  }

  // Date only (missing time and timezone)
  if (normalizeCalendarDate(str)) {
    return {
      kind: 'ambiguous',
      reason: 'new_datetime includes a date without a specific time and timezone offset.'
    };
  }

  // Relative or natural-language phrasing or time-only
  if (TIME_ONLY_REGEX.test(str) || NATURAL_DATETIME_HINT_REGEX.test(str)) {
    return {
      kind: 'ambiguous',
      reason: 'new_datetime is ambiguous. Provide an explicit ISO-8601 timestamp with timezone offset (e.g. 2026-12-28T17:30:00+05:30).'
    };
  }

  return {
    kind: 'invalid',
    reason: 'new_datetime is not a valid ISO-8601 timestamp (expected e.g. 2026-12-28T17:30:00+05:30).'
  };
}

/**
 * Converts epoch milliseconds to Asia/Kolkata (+05:30) calendar parts
 * without relying on the host OS timezone.
 */
function toIstParts(epochMs) {
  const shifted = new Date(epochMs + IST_OFFSET_MINUTES * 60000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    yearMonth: `${year}-${pad2(month)}`,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`
  };
}

function isIstDateInWinterBreak(parts) {
  const { startMonth, startDay, endMonth, endDay } = RESCHEDULE_POLICY.winterBreak;
  return (
    (parts.month === startMonth && parts.day >= startDay) ||
    (parts.month === endMonth && parts.day <= endDay)
  );
}

/**
 * Checks whether a session interval [startMs, startMs + durationMin) overlaps
 * the winter break blackout window (30 December to 3 January inclusive in IST).
 */
function isSessionInWinterBreak(startMs, durationMin = 45) {
  const startParts = toIstParts(startMs);
  const endParts = toIstParts(startMs + Math.max(durationMin, 1) * 60000 - 1);
  return isIstDateInWinterBreak(startParts) || isIstDateInWinterBreak(endParts);
}

module.exports = {
  normalizeCalendarDate,
  parseIsoTimestampMs,
  classifyRescheduleDatetime,
  toIstParts,
  isSessionInWinterBreak
};

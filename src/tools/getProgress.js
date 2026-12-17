const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const { normalizeCalendarDate } = require('../utils/dateUtils');
const { invalidRequest } = require('../utils/errors');
const { requiredNonEmptyString, parseToolArgs } = require('../utils/validation');

const getProgressArgsSchema = z
  .object({
    student_id: requiredNonEmptyString('student_id', 64),
    from: z
      .string({ invalid_type_error: 'from must be a date string.' })
      .max(32, 'from must be at most 32 characters.')
      .optional(),
    to: z
      .string({ invalid_type_error: 'to must be a date string.' })
      .max(32, 'to must be at most 32 characters.')
      .optional()
  })
  .strict();

async function getProgress({ callerId, role, args }) {
  const validArgs = parseToolArgs(getProgressArgsSchema, args, 'get_progress');

  let fromDate = null;
  let toDate = null;

  if (validArgs.from !== undefined) {
    fromDate = normalizeCalendarDate(validArgs.from);
    if (!fromDate) {
      throw invalidRequest('Invalid "from" date. Use YYYY-MM-DD (or DD/MM/YYYY).');
    }
  }

  if (validArgs.to !== undefined) {
    toDate = normalizeCalendarDate(validArgs.to);
    if (!toDate) {
      throw invalidRequest('Invalid "to" date. Use YYYY-MM-DD (or DD/MM/YYYY).');
    }
  }

  if (fromDate && toDate && fromDate.isoDate > toDate.isoDate) {
    throw invalidRequest('Invalid date range: "from" date cannot be after "to" date.');
  }

  const { studentId } = authorizeStudentAccess({
    callerId,
    role,
    studentId: validArgs.student_id
  });

  const entries = dataService
    .getProgressLogsForStudent(studentId)
    .map((entry) => {
      const parsedDate = normalizeCalendarDate(entry.date);
      return parsedDate ? { entry, isoDate: parsedDate.isoDate } : null;
    })
    .filter(Boolean)
    .filter(({ isoDate }) => {
      if (fromDate && isoDate < fromDate.isoDate) {
        return false;
      }
      if (toDate && isoDate > toDate.isoDate) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.isoDate !== b.isoDate) {
        return a.isoDate.localeCompare(b.isoDate);
      }
      return normalizeId(a.entry.log_id).localeCompare(normalizeId(b.entry.log_id));
    })
    .map(({ entry, isoDate }) => ({
      log_id: normalizeId(entry.log_id),
      student_id: normalizeId(entry.student_id),
      date: isoDate,
      text: entry.text
    }));

  return { entries };
}

module.exports = { getProgress };

const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const { normalizeCalendarDate } = require('../utils/dateUtils');
const { invalidRequest } = require('../utils/errors');

const getProgressArgsSchema = z
  .object({
    student_id: z
      .string({ required_error: 'student_id is required.', invalid_type_error: 'student_id must be a string.' })
      .trim()
      .min(1, 'student_id must not be empty.'),
    from: z.string({ invalid_type_error: 'from must be a date string.' }).optional(),
    to: z.string({ invalid_type_error: 'to must be a date string.' }).optional()
  })
  .strict();

async function getProgress({ callerId, role, args }) {
  const parsed = getProgressArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for get_progress.');
  }

  let fromDate = null;
  let toDate = null;

  if (parsed.data.from !== undefined) {
    fromDate = normalizeCalendarDate(parsed.data.from);
    if (!fromDate) {
      throw invalidRequest('Invalid "from" date. Use YYYY-MM-DD (or DD/MM/YYYY).');
    }
  }

  if (parsed.data.to !== undefined) {
    toDate = normalizeCalendarDate(parsed.data.to);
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
    studentId: parsed.data.student_id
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

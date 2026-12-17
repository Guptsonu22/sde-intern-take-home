const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const clockService = require('../services/clockService');
const { parseIsoTimestampMs } = require('../utils/dateUtils');
const { invalidRequest } = require('../utils/errors');

const listSessionsArgsSchema = z
  .object({
    student_id: z
      .string({ required_error: 'student_id is required.', invalid_type_error: 'student_id must be a string.' })
      .trim()
      .min(1, 'student_id must not be empty.'),
    status: z.string({ invalid_type_error: 'status must be a string.' }).optional()
  })
  .strict();

function formatSessionForRole(session, role) {
  const summary =
    typeof session.summary_for_family === 'string' && session.summary_for_family.trim() !== ''
      ? session.summary_for_family
      : null;

  const formatted = {
    session_id: normalizeId(session.session_id),
    student_id: normalizeId(session.student_id),
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary
  };

  if (role === 'coach') {
    formatted.internal_note =
      typeof session.internal_note === 'string' && session.internal_note.trim() !== ''
        ? session.internal_note
        : null;
  }

  return formatted;
}

async function listSessions({ callerId, role, args }) {
  const parsed = listSessionsArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for list_sessions.');
  }

  let statusFilter;
  if (parsed.data.status !== undefined) {
    statusFilter = parsed.data.status.trim().toLowerCase();
    if (statusFilter !== 'upcoming' && statusFilter !== 'past') {
      throw invalidRequest('status must be "upcoming", "past", or omitted.');
    }
  }

  const { caller, studentId } = authorizeStudentAccess({
    callerId,
    role,
    studentId: parsed.data.student_id
  });

  const nowMs = clockService.getNowMs();
  const sessions = dataService
    .getSessionsForStudent(studentId)
    .map((session) => ({
      session,
      startMs: parseIsoTimestampMs(session.start)
    }))
    .filter(({ startMs }) => startMs !== null)
    .filter(({ session, startMs }) => {
      if (statusFilter === 'upcoming') {
        return startMs >= nowMs && session.status !== 'cancelled';
      }
      if (statusFilter === 'past') {
        return startMs < nowMs;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.startMs !== b.startMs) {
        return a.startMs - b.startMs;
      }
      return normalizeId(a.session.session_id).localeCompare(normalizeId(b.session.session_id));
    })
    .map(({ session }) => formatSessionForRole(session, caller.role));

  return { sessions };
}

module.exports = { listSessions, formatSessionForRole };

const { z } = require('zod');
const { RESCHEDULE_POLICY } = require('../config/config');
const { authenticateCaller, authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const clockService = require('../services/clockService');
const actionLogger = require('../services/actionLogger');
const {
  classifyRescheduleDatetime,
  parseIsoTimestampMs,
  isSessionInWinterBreak
} = require('../utils/dateUtils');
const { invalidRequest, needsClarification, notFound } = require('../utils/errors');

const rescheduleArgsSchema = z
  .object({
    session_id: z
      .string({ required_error: 'session_id is required.', invalid_type_error: 'session_id must be a string.' })
      .trim()
      .min(1, 'session_id must not be empty.'),
    new_datetime: z
      .string({ required_error: 'new_datetime is required.', invalid_type_error: 'new_datetime must be a string.' })
      .trim()
      .min(1, 'new_datetime must not be empty.')
  })
  .strict();

function formatPublicSession(session) {
  const summary =
    typeof session.summary_for_family === 'string' && session.summary_for_family.trim() !== ''
      ? session.summary_for_family
      : null;

  return {
    session_id: normalizeId(session.session_id),
    student_id: normalizeId(session.student_id),
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary
  };
}

async function rescheduleSession({ callerId, role, args }) {
  const parsed = rescheduleArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for reschedule_session.');
  }

  // Verify caller identity and role before looking up any session record
  authenticateCaller({ callerId, role });

  return dataService.withMutationLock(async () => {
    const session = dataService.getSession(parsed.data.session_id);
    if (!session) {
      throw notFound(`Session ${normalizeId(parsed.data.session_id)} was not found.`);
    }

    const { caller, studentId, student } = authorizeStudentAccess({
      callerId,
      role,
      studentId: session.student_id
    });

    if (session.status !== 'scheduled') {
      throw invalidRequest(`Cannot reschedule a session with status "${session.status}".`);
    }

    const nowMs = clockService.getNowMs();
    const currentStartMs = parseIsoTimestampMs(session.start);
    if (currentStartMs === null || currentStartMs <= nowMs) {
      throw invalidRequest('Cannot reschedule a session that has already started or passed.');
    }

    if (student.status === 'paused') {
      throw invalidRequest('Cannot reschedule sessions while the student status is paused.');
    }

    const dtCheck = classifyRescheduleDatetime(parsed.data.new_datetime);
    if (dtCheck.kind === 'ambiguous') {
      throw needsClarification(dtCheck.reason);
    }
    if (dtCheck.kind === 'invalid') {
      throw invalidRequest(dtCheck.reason);
    }

    const newStartMs = dtCheck.epochMs;
    if (newStartMs <= nowMs) {
      throw invalidRequest('new_datetime must be in the future relative to the current time.');
    }
    if (newStartMs === currentStartMs) {
      throw invalidRequest('new_datetime matches the current scheduled session start time.');
    }

    const minNoticeMs = RESCHEDULE_POLICY.minNoticeHours * 60 * 60 * 1000;
    if (currentStartMs - nowMs < minNoticeMs) {
      throw invalidRequest(
        `Sessions require at least ${RESCHEDULE_POLICY.minNoticeHours} hours' notice before the current session start.`
      );
    }
    if (newStartMs - nowMs < minNoticeMs) {
      throw invalidRequest(
        `Requested new_datetime must be at least ${RESCHEDULE_POLICY.minNoticeHours} hours from now.`
      );
    }

    const currentIstMonth = clockService.getCurrentIstYearMonth();
    const usedThisMonth = actionLogger.getMonthlyRescheduleCount(studentId, currentIstMonth);
    if (usedThisMonth >= RESCHEDULE_POLICY.monthlyLimit) {
      throw invalidRequest(
        `Monthly reschedule limit of ${RESCHEDULE_POLICY.monthlyLimit} sessions has been reached for ${studentId}.`
      );
    }

    const durationMin = Number(session.duration_min) || 45;
    if (isSessionInWinterBreak(newStartMs, durationMin)) {
      throw invalidRequest(
        'Cannot reschedule to 30 December through 3 January due to the program winter break.'
      );
    }

    const newEndMs = newStartMs + durationMin * 60000;
    const allSessions = dataService.getAllSessions();
    for (const other of allSessions) {
      if (normalizeId(other.session_id) === normalizeId(session.session_id)) {
        continue;
      }
      if (other.status === 'cancelled') {
        continue;
      }
      const otherStartMs = parseIsoTimestampMs(other.start);
      if (otherStartMs === null) {
        continue;
      }
      const otherEndMs = otherStartMs + (Number(other.duration_min) || 45) * 60000;
      const overlaps = newStartMs < otherEndMs && otherStartMs < newEndMs;
      if (!overlaps) {
        continue;
      }

      if (normalizeId(other.student_id) === studentId) {
        throw invalidRequest('The requested time conflicts with another session for this student.');
      }
      if (
        session.mentor_id &&
        other.mentor_id &&
        normalizeId(other.mentor_id) === normalizeId(session.mentor_id) &&
        otherStartMs >= nowMs
      ) {
        throw invalidRequest('The requested time conflicts with an existing session for the assigned mentor.');
      }
    }

    // Persist action log before applying in-memory state change
    await actionLogger.appendAction({
      actionType: 'reschedule_session',
      callerId: caller.callerId,
      role: caller.role,
      studentId,
      timestamp: clockService.getNowIso(),
      actionDetails: {
        session_id: normalizeId(session.session_id),
        previous_start: session.start,
        new_start: dtCheck.iso
      }
    });

    const updated = dataService.updateSessionStart(session.session_id, dtCheck.iso);
    return {
      session: formatPublicSession(updated)
    };
  });
}

module.exports = { rescheduleSession };

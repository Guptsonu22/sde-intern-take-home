const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const clockService = require('../services/clockService');
const actionLogger = require('../services/actionLogger');
const { invalidRequest, notFound } = require('../utils/errors');

const escalateArgsSchema = z
  .object({
    student_id: z
      .string({ required_error: 'student_id is required.', invalid_type_error: 'student_id must be a string.' })
      .trim()
      .min(1, 'student_id must not be empty.'),
    reason: z
      .string({ required_error: 'reason is required.', invalid_type_error: 'reason must be a string.' })
      .trim()
      .min(1, 'reason must not be empty.'),
    summary: z
      .string({ required_error: 'summary is required.', invalid_type_error: 'summary must be a string.' })
      .trim()
      .min(1, 'summary must not be empty.')
  })
  .strict();

async function escalateToCoach({ callerId, role, args }) {
  const parsed = escalateArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for escalate_to_coach.');
  }

  return dataService.withMutationLock(async () => {
    const { caller, studentId, student } = authorizeStudentAccess({
      callerId,
      role,
      studentId: parsed.data.student_id
    });

    const coachId = normalizeId(student.coach_id);
    const coach = coachId ? dataService.getCoach(coachId) : null;
    if (!coach) {
      throw notFound(`No valid assigned coach found for student ${studentId}.`);
    }

    const taskId = actionLogger.peekNextTaskId();
    await actionLogger.appendAction({
      actionType: 'escalate_to_coach',
      callerId: caller.callerId,
      role: caller.role,
      studentId,
      timestamp: clockService.getNowIso(),
      actionDetails: {
        task_id: taskId,
        coach_id: coachId,
        reason: parsed.data.reason,
        summary: parsed.data.summary
      }
    });

    return {
      task: {
        task_id: taskId,
        student_id: studentId,
        coach_id: coachId,
        reason: parsed.data.reason
      }
    };
  });
}

module.exports = { escalateToCoach };

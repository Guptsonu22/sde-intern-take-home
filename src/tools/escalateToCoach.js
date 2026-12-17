const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const clockService = require('../services/clockService');
const actionLogger = require('../services/actionLogger');
const { notFound } = require('../utils/errors');
const { requiredNonEmptyString, parseToolArgs } = require('../utils/validation');

const escalateArgsSchema = z
  .object({
    student_id: requiredNonEmptyString('student_id', 64),
    reason: requiredNonEmptyString('reason', 200),
    summary: requiredNonEmptyString('summary', 5000)
  })
  .strict();

async function escalateToCoach({ callerId, role, args }) {
  const validArgs = parseToolArgs(escalateArgsSchema, args, 'escalate_to_coach');

  return dataService.withMutationLock(async () => {
    const { caller, studentId, student } = authorizeStudentAccess({
      callerId,
      role,
      studentId: validArgs.student_id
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
        reason: validArgs.reason,
        summary: validArgs.summary
      }
    });

    return {
      task: {
        task_id: taskId,
        student_id: studentId,
        coach_id: coachId,
        reason: validArgs.reason
      }
    };
  });
}

module.exports = { escalateToCoach };

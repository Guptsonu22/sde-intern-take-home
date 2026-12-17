const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService } = require('../services/dataService');
const clockService = require('../services/clockService');
const actionLogger = require('../services/actionLogger');
const { requiredNonEmptyString, parseToolArgs } = require('../utils/validation');

const logFeedbackArgsSchema = z
  .object({
    student_id: requiredNonEmptyString('student_id', 64),
    text: z
      .string({ required_error: 'text is required.', invalid_type_error: 'text must be a string.' })
      .max(5000, 'text must be at most 5000 characters.')
      .refine((val) => val.trim().length > 0, { message: 'text must not be empty.' })
  })
  .strict();

async function logFeedback({ callerId, role, args }) {
  const validArgs = parseToolArgs(logFeedbackArgsSchema, args, 'log_feedback');

  return dataService.withMutationLock(async () => {
    const { caller, studentId } = authorizeStudentAccess({
      callerId,
      role,
      studentId: validArgs.student_id
    });

    const feedbackId = actionLogger.peekNextFeedbackId();
    await actionLogger.appendAction({
      actionType: 'log_feedback',
      callerId: caller.callerId,
      role: caller.role,
      studentId,
      timestamp: clockService.getNowIso(),
      actionDetails: {
        feedback_id: feedbackId,
        text: validArgs.text
      }
    });

    return {
      feedback: {
        feedback_id: feedbackId,
        student_id: studentId
      }
    };
  });
}

module.exports = { logFeedback };

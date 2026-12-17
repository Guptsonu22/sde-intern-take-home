const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService } = require('../services/dataService');
const clockService = require('../services/clockService');
const actionLogger = require('../services/actionLogger');
const { invalidRequest } = require('../utils/errors');

const logFeedbackArgsSchema = z
  .object({
    student_id: z
      .string({ required_error: 'student_id is required.', invalid_type_error: 'student_id must be a string.' })
      .trim()
      .min(1, 'student_id must not be empty.'),
    text: z
      .string({ required_error: 'text is required.', invalid_type_error: 'text must be a string.' })
      .refine((val) => val.trim().length > 0, { message: 'text must not be empty.' })
  })
  .strict();

async function logFeedback({ callerId, role, args }) {
  const parsed = logFeedbackArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for log_feedback.');
  }

  return dataService.withMutationLock(async () => {
    const { caller, studentId } = authorizeStudentAccess({
      callerId,
      role,
      studentId: parsed.data.student_id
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
        text: parsed.data.text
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

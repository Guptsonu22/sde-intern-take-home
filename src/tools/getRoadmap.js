const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const { invalidRequest, notFound } = require('../utils/errors');

const getRoadmapArgsSchema = z
  .object({
    student_id: z
      .string({ required_error: 'student_id is required.', invalid_type_error: 'student_id must be a string.' })
      .trim()
      .min(1, 'student_id must not be empty.')
  })
  .strict();

async function getRoadmap({ callerId, role, args }) {
  const parsed = getRoadmapArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for get_roadmap.');
  }

  const { studentId } = authorizeStudentAccess({
    callerId,
    role,
    studentId: parsed.data.student_id
  });

  const roadmap = dataService.getRoadmap(studentId);
  if (!roadmap) {
    throw notFound(`No roadmap found for student ${studentId}.`);
  }

  return {
    student_id: normalizeId(roadmap.student_id),
    updated_at: roadmap.updated_at,
    goals: roadmap.goals
  };
}

module.exports = { getRoadmap };

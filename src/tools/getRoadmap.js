const { z } = require('zod');
const { authorizeStudentAccess } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const { notFound } = require('../utils/errors');
const { requiredNonEmptyString, parseToolArgs } = require('../utils/validation');

const getRoadmapArgsSchema = z
  .object({
    student_id: requiredNonEmptyString('student_id', 64)
  })
  .strict();

async function getRoadmap({ callerId, role, args }) {
  const validArgs = parseToolArgs(getRoadmapArgsSchema, args, 'get_roadmap');

  const { studentId } = authorizeStudentAccess({
    callerId,
    role,
    studentId: validArgs.student_id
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

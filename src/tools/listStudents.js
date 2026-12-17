const { z } = require('zod');
const { authenticateCaller, getAuthorizedStudentIds } = require('../services/authorizationService');
const { dataService, normalizeId } = require('../services/dataService');
const { invalidRequest } = require('../utils/errors');

const listStudentsArgsSchema = z
  .object({
    name: z.string({ invalid_type_error: 'name must be a string.' }).optional()
  })
  .strict();

function normalizeNameText(value) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanDisplayName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

async function listStudents({ callerId, role, args }) {
  const parsed = listStudentsArgsSchema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || 'Invalid arguments for list_students.');
  }

  const caller = authenticateCaller({ callerId, role });
  const authorizedIds = getAuthorizedStudentIds(caller);

  const rawQuery = parsed.data.name;
  const queryNorm = typeof rawQuery === 'string' ? normalizeNameText(rawQuery) : '';

  const students = dataService
    .getAllStudents()
    .filter((s) => authorizedIds.has(normalizeId(s.student_id)))
    .filter((s) => {
      if (!queryNorm) {
        return true;
      }
      return normalizeNameText(s.name || '').includes(queryNorm);
    })
    .sort((a, b) => normalizeId(a.student_id).localeCompare(normalizeId(b.student_id)))
    .map((s) => ({
      student_id: normalizeId(s.student_id),
      name: cleanDisplayName(s.name),
      grade: s.grade,
      coach_id: s.coach_id ? normalizeId(s.coach_id) : null,
      status: s.status
    }));

  return { students };
}

module.exports = { listStudents };

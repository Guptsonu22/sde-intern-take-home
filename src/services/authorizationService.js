const { ALLOWED_ROLES } = require('../config/config');
const { dataService, normalizeId } = require('./dataService');
const { forbidden, invalidRequest } = require('../utils/errors');

/**
 * Verifies that caller_id exists and matches the claimed role.
 * Denies by default on any unknown ID or role mismatch.
 */
function authenticateCaller({ callerId, role }) {
  if (typeof callerId !== 'string' || callerId.trim().length === 0) {
    throw invalidRequest('caller_id is required and must be a non-empty string.');
  }
  if (typeof role !== 'string' || !ALLOWED_ROLES.includes(role)) {
    throw invalidRequest(`role must be one of: ${ALLOWED_ROLES.join(', ')}.`);
  }

  const normalizedCallerId = normalizeId(callerId);
  let entity = null;

  if (role === 'teen') {
    entity = dataService.getStudent(normalizedCallerId);
  } else if (role === 'parent') {
    entity = dataService.getParent(normalizedCallerId);
  } else if (role === 'coach') {
    entity = dataService.getCoach(normalizedCallerId);
  }

  if (!entity) {
    throw forbidden('Caller identity could not be verified for the specified role.');
  }

  return {
    callerId: normalizedCallerId,
    role,
    entity
  };
}

/**
 * Returns the exact set of student IDs the authenticated caller is permitted to access.
 */
function getAuthorizedStudentIds(caller) {
  if (caller.role === 'teen') {
    return new Set([caller.callerId]);
  }

  if (caller.role === 'parent') {
    const linked = Array.isArray(caller.entity.student_ids) ? caller.entity.student_ids : [];
    const allowed = new Set();
    for (const rawId of linked) {
      const sid = normalizeId(rawId);
      const student = dataService.getStudent(sid);
      if (
        student &&
        Array.isArray(student.parent_ids) &&
        student.parent_ids.map(normalizeId).includes(caller.callerId)
      ) {
        allowed.add(sid);
      }
    }
    return allowed;
  }

  if (caller.role === 'coach') {
    const assigned = Array.isArray(caller.entity.student_ids) ? caller.entity.student_ids : [];
    const allowed = new Set();
    for (const rawId of assigned) {
      const sid = normalizeId(rawId);
      const student = dataService.getStudent(sid);
      if (student && normalizeId(student.coach_id) === caller.callerId) {
        allowed.add(sid);
      }
    }
    return allowed;
  }

  return new Set();
}

/**
 * Centralized authorization check for every student-scoped read and action tool.
 * Checks authorization before leaking whether a target student ID exists.
 */
function authorizeStudentAccess({ callerId, role, studentId }) {
  const caller = authenticateCaller({ callerId, role });

  if (typeof studentId !== 'string' || studentId.trim().length === 0) {
    throw invalidRequest('student_id is required and must be a non-empty string.');
  }

  const normalizedStudentId = normalizeId(studentId);
  const authorizedIds = getAuthorizedStudentIds(caller);

  if (!authorizedIds.has(normalizedStudentId)) {
    throw forbidden('Access denied for the requested student.');
  }

  const student = dataService.getStudent(normalizedStudentId);
  if (!student) {
    throw forbidden('Access denied for the requested student.');
  }

  return {
    caller,
    studentId: normalizedStudentId,
    student
  };
}

module.exports = {
  authenticateCaller,
  getAuthorizedStudentIds,
  authorizeStudentAccess
};

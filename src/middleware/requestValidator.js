const { z } = require('zod');
const { ALLOWED_ROLES } = require('../config/config');
const { invalidRequest } = require('../utils/errors');

const envelopeSchema = z.object({
  caller_id: z
    .string({ required_error: 'caller_id is required.', invalid_type_error: 'caller_id must be a string.' })
    .trim()
    .min(1, 'caller_id must not be empty.'),
  role: z.enum(ALLOWED_ROLES, {
    errorMap: () => ({ message: `role must be one of: ${ALLOWED_ROLES.join(', ')}.` })
  }),
  args: z
    .record(z.any(), { invalid_type_error: 'args must be a JSON object.' })
    .optional()
});

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenPrototypeKey(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenPrototypeKey);
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenPrototypeKey(value[key])) {
      return true;
    }
  }
  return false;
}

function validateToolRequest(req, _res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return next(invalidRequest('Request body must be a JSON object.'));
  }

  if (hasForbiddenPrototypeKey(body)) {
    return next(invalidRequest('Request body contains disallowed property names.'));
  }

  const parsed = envelopeSchema.safeParse(body);
  if (!parsed.success) {
    return next(invalidRequest(parsed.error.issues[0]?.message || 'Malformed request body.'));
  }

  req.toolRequest = {
    callerId: parsed.data.caller_id,
    role: parsed.data.role,
    args: parsed.data.args || {}
  };
  return next();
}

module.exports = { validateToolRequest };

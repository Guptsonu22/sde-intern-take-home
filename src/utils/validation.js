const { z } = require('zod');
const { invalidRequest } = require('./errors');

function requiredNonEmptyString(fieldName, maxLength = 5000) {
  return z
    .string({
      required_error: `${fieldName} is required.`,
      invalid_type_error: `${fieldName} must be a string.`
    })
    .trim()
    .min(1, `${fieldName} must not be empty.`)
    .max(maxLength, `${fieldName} must be at most ${maxLength} characters.`);
}

function parseToolArgs(schema, args, toolName) {
  const parsed = schema.safeParse(args || {});
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues[0]?.message || `Invalid arguments for ${toolName}.`);
  }
  return parsed.data;
}

module.exports = {
  requiredNonEmptyString,
  parseToolArgs
};

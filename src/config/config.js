const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');

module.exports = {
  PORT: Number(process.env.PORT) || 3000,
  DATA_DIR: path.join(ROOT_DIR, 'data'),
  ACTION_LOG_PATH: path.join(ROOT_DIR, 'actions_log.jsonl'),
  ALLOWED_ROLES: Object.freeze(['teen', 'parent', 'coach']),
  ALLOWED_ERROR_CODES: Object.freeze([
    'forbidden',
    'not_found',
    'invalid_request',
    'needs_clarification'
  ]),
  IST_OFFSET_MINUTES: 330,
  RESCHEDULE_POLICY: Object.freeze({
    // Derived from faqs.json F017 (updated_at: 2026-09-01), superseding F002 (2025-08-10)
    minNoticeHours: 12,
    monthlyLimit: 3,
    // Derived from faqs.json F016 (updated_at: 2026-11-15): Dec 30 to Jan 3 inclusive
    winterBreak: Object.freeze({
      startMonth: 12,
      startDay: 30,
      endMonth: 1,
      endDay: 3
    })
  })
};

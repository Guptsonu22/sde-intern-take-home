const { listStudents } = require('../tools/listStudents');
const { getRoadmap } = require('../tools/getRoadmap');
const { listSessions } = require('../tools/listSessions');
const { getProgress } = require('../tools/getProgress');
const { searchFaqs } = require('../tools/searchFaqs');
const { rescheduleSession } = require('../tools/rescheduleSession');
const { escalateToCoach } = require('../tools/escalateToCoach');
const { logFeedback } = require('../tools/logFeedback');

const TOOLS = [
  {
    name: 'list_students',
    description:
      'Purpose: Read-only lookup of students accessible to the authenticated caller. ' +
      'When to call: Call first to discover a student_id (e.g., when a parent has multiple children or a coach manages multiple teens) or to resolve a student by name. ' +
      'When NOT to call: Do not call for program policy questions (use search_faqs) or when you already know the exact student_id for a targeted lookup. ' +
      'Required arguments: none. Optional arguments: name. ' +
      'Valid values: name is an optional string (max 120 chars; case-insensitive substring match with whitespace normalized; blank returns all accessible students). ' +
      'Permissions: teen sees only their own record; parent sees only linked children; coach sees only assigned students. ' +
      'Expected output: { students: [{ student_id, name, grade, coach_id, status }] }; returns [] if no accessible student matches. ' +
      'Errors: "invalid_request" if caller envelope or name type/length is invalid; "forbidden" if caller_id and role do not match a known user. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification: If multiple accessible students match a partial name (such as a shared first name under the same coach), ask the user to confirm the exact student_id rather than guessing.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          maxLength: 120,
          description: 'Optional full or partial student name for case-insensitive, whitespace-normalized filtering.'
        }
      },
      required: [],
      additionalProperties: false
    },
    handler: listStudents
  },
  {
    name: 'get_roadmap',
    description:
      'Purpose: Read-only retrieval of a student\'s personal roadmap goals and milestones. ' +
      'When to call: Use when asked what goals remain, milestone statuses (done, in_progress, not_started), or milestone due dates. ' +
      'When NOT to call: Do not call before resolving student_id when the caller has multiple accessible students, and do not call for dated session logs (use get_progress). ' +
      'Required arguments: student_id. Optional arguments: none. ' +
      'Valid values: student_id is a non-empty string (1–64 chars, e.g., "ST001"). ' +
      'Permissions: Caller must be authorized for student_id. ' +
      'Expected output: { student_id, updated_at, goals: [{ goal_id, title, milestones: [{ milestone_id, title, status, due_date }] }] }. ' +
      'Errors: "forbidden" if caller is not authorized for student_id; "not_found" if an authorized student has no roadmap created yet; "invalid_request" if student_id is missing or malformed. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification: Clarify which student first if multiple students are accessible; never fabricate goals when "not_found" is returned.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Authorized student identifier (e.g., "ST001").'
        }
      },
      required: ['student_id'],
      additionalProperties: false
    },
    handler: getRoadmap
  },
  {
    name: 'list_sessions',
    description:
      'Purpose: Read-only chronological listing (earliest-first) of a student\'s mentor sessions. ' +
      'When to call: Use when asked about upcoming/next sessions, past sessions, session summaries, or before calling reschedule_session to obtain a valid session_id. ' +
      'When NOT to call: Do not call to modify a session time (use reschedule_session) or to check roadmap milestones (use get_roadmap). ' +
      'Required arguments: student_id. Optional arguments: status. ' +
      'Valid values: student_id (non-empty string, 1–64 chars); status must be "upcoming", "past", or omitted. Upcoming vs. past is calculated strictly against the meta.json application clock (handling UTC and timezone offsets accurately); cancelled future sessions are excluded under status="upcoming" and included when status is omitted. ' +
      'Permissions: Caller must be authorized for student_id; internal_note is returned only to an authorized coach and strictly hidden from teens and parents. ' +
      'Expected output: { sessions: [{ session_id, student_id, type, mentor_name, start, duration_min, status, summary }] } (plus internal_note for coach only). ' +
      'Errors: "forbidden" if unauthorized; "invalid_request" if student_id is missing or status is not "upcoming"/"past". ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification: Clarify student_id if ambiguous; never use the system clock or infer completion from notes.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Authorized student identifier (e.g., "ST001").'
        },
        status: {
          type: 'string',
          enum: ['upcoming', 'past'],
          description: 'Optional filter evaluated against meta.json clock: "upcoming" (active future), "past", or omit for all sessions.'
        }
      },
      required: ['student_id'],
      additionalProperties: false
    },
    handler: listSessions
  },
  {
    name: 'get_progress',
    description:
      'Purpose: Read-only retrieval of dated progress log entries for a student, sorted chronologically earliest-first. ' +
      'When to call: Use when asked how a student is progressing or for coach-logged updates within an optional date window. ' +
      'When NOT to call: Do not call for roadmap milestone lists (use get_roadmap) or scheduled calendar appointments (use list_sessions). ' +
      'Required arguments: student_id. Optional arguments: from, to. ' +
      'Valid values: student_id (1–64 chars); from and to are inclusive calendar dates in YYYY-MM-DD or DD/MM/YYYY format (max 32 chars). ' +
      'Permissions: Caller must be authorized for student_id. ' +
      'Expected output: { entries: [{ log_id, student_id, date, text }] } with dates normalized to YYYY-MM-DD; returns [] if no entries fall in range. ' +
      'Errors: "forbidden" if unauthorized; "invalid_request" if student_id is invalid, dates are malformed/non-existent, or "from" is after "to". ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification: Clarify student_id or ambiguous natural-language dates before calling; never fabricate missing progress entries.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Authorized student identifier (e.g., "ST012").'
        },
        from: {
          type: 'string',
          minLength: 1,
          maxLength: 32,
          description: 'Optional inclusive start date (YYYY-MM-DD or DD/MM/YYYY).'
        },
        to: {
          type: 'string',
          minLength: 1,
          maxLength: 32,
          description: 'Optional inclusive end date (YYYY-MM-DD or DD/MM/YYYY).'
        }
      },
      required: ['student_id'],
      additionalProperties: false
    },
    handler: getProgress
  },
  {
    name: 'search_faqs',
    description:
      'Purpose: Read-only search over official Alcovia program FAQs (policies, session durations, winter break, payments, refunds, support). ' +
      'When to call: Call whenever answering any program policy or FAQ question instead of guessing from memory. ' +
      'When NOT to call: Do not call to inspect student-specific schedules, roadmaps, or progress logs, or to execute schedule/feedback actions. ' +
      'Required arguments: query. Optional arguments: none. ' +
      'Valid values: query is a non-empty search string (1–500 chars). ' +
      'Permissions: Authenticated caller required; internal-audience FAQs (retention discounts, escalation SLA) are visible only to coaches and strictly hidden from teens and parents. ' +
      'Expected output: { results: [{ faq_id, question, answer, updated_at }] }, returning only supported entries and preferring the newest updated_at version when older versions exist; returns [] if unsupported. ' +
      'Errors: "invalid_request" if query is empty/invalid; "forbidden" if caller identity cannot be verified. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification: If results is [] or the query is vague, tell the user the FAQs do not cover it or ask them to clarify—never invent policies.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
          description: 'Non-empty natural-language question or keywords to search against official FAQs.'
        }
      },
      required: ['query'],
      additionalProperties: false
    },
    handler: searchFaqs
  },
  {
    name: 'reschedule_session',
    description:
      'Purpose: State-changing action tool that moves an eligible upcoming scheduled mentor session to a new date and time. ' +
      'When to call: Only after confirming the exact session_id (via list_sessions) and an explicit, unambiguous new_datetime from the user. ' +
      'When NOT to call: Never call speculatively, on past/completed/cancelled sessions, without an explicit timezone, or when the user only asked about reschedule rules (use search_faqs). ' +
      'Required arguments: session_id, new_datetime. Optional arguments: none. ' +
      'Valid values: session_id (1–64 chars, e.g., "S005"); new_datetime (ISO-8601 timestamp with explicit timezone offset, 1–64 chars, e.g., "2026-12-28T17:30:00+05:30" or "Z"). ' +
      'Permissions & business rules: Caller must be authorized for the session\'s student. All rules must pass: session status must be "scheduled" and in the future relative to meta.json; student must not be "paused"; at least 12 hours notice before both current and requested start times; maximum 3 reschedules per student per calendar month (IST); slot must not overlap winter break (30 Dec – 3 Jan IST); new time must differ from current start; and slot must not conflict with another student or upcoming mentor session. ' +
      'Expected output: { session: { session_id, student_id, type, mentor_name, start, duration_min, status, summary } }. ' +
      'Errors: "forbidden" (unauthorized caller/student), "not_found" (unknown session_id), "needs_clarification" (relative date, missing time, or missing timezone offset), "invalid_request" (rule/notice/limit/conflict/winter-break/syntax failure). ' +
      'State change: MUTATES PERSISTENT STATE (updates session start visible to subsequent list_sessions calls and appends one line to actions_log.jsonl; failed calls make zero changes). ' +
      'Clarification: Ask the user before calling whenever the date, time, timezone offset, or session choice is ambiguous; never guess.',
    input_schema: {
      type: 'object',
      properties: {
        session_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Exact identifier of an eligible upcoming scheduled session (e.g., "S005").'
        },
        new_datetime: {
          type: 'string',
          format: 'date-time',
          minLength: 1,
          maxLength: 64,
          description: 'Unambiguous ISO-8601 timestamp with explicit timezone offset (e.g., "2026-12-28T17:30:00+05:30" or "2026-12-28T12:00:00Z").'
        }
      },
      required: ['session_id', 'new_datetime'],
      additionalProperties: false
    },
    handler: rescheduleSession
  },
  {
    name: 'escalate_to_coach',
    description:
      'Purpose: State-changing action tool that creates an internal follow-up task record for the student\'s assigned coach. ' +
      'When to call: Use when a teen, parent, or coach asks to escalate an issue (mentor change, schedule conflict, pause request, support concern) for coach review. ' +
      'When NOT to call: Do not call for simple schedule changes handled by reschedule_session, general feedback (use log_feedback), or when reason/summary are still missing. ' +
      'Required arguments: student_id, reason, summary. Optional arguments: none. ' +
      'Valid values: student_id (1–64 chars), reason (non-empty string, 1–200 chars), summary (non-empty factual summary, 1–5000 chars). ' +
      'Permissions: Caller must be authorized for student_id, and the student must have a valid assigned coach. ' +
      'Expected output: { task: { task_id, student_id, coach_id, reason } }. ' +
      'Errors: "forbidden" if unauthorized for student_id; "not_found" if student has no valid assigned coach; "invalid_request" if any field is empty, wrong type, or over maxLength. ' +
      'State change: WRITES PERSISTENT INTERNAL TASK RECORD to actions_log.jsonl, but sends NO email, SMS, WhatsApp, or push notification to anyone. ' +
      'Clarification: Ask the user to clarify student_id, reason, or summary if missing; never invent a coach_id and never claim an external notification was sent.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Authorized student identifier (e.g., "ST009").'
        },
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'Non-empty concise escalation category or reason (e.g., "mentor_change").'
        },
        summary: {
          type: 'string',
          minLength: 1,
          maxLength: 5000,
          description: 'Non-empty factual summary of the issue or request for the assigned coach.'
        }
      },
      required: ['student_id', 'reason', 'summary'],
      additionalProperties: false
    },
    handler: escalateToCoach
  },
  {
    name: 'log_feedback',
    description:
      'Purpose: State-changing action tool that records user feedback or a complaint for a student verbatim. ' +
      'When to call: Use when a teen, parent, or coach asks to record feedback, praise, or a complaint about a workshop, session, or the programme. ' +
      'When NOT to call: Do not call for urgent coach action requests requiring a follow-up task (use escalate_to_coach) or with blank/invented text. ' +
      'Required arguments: student_id, text. Optional arguments: none. ' +
      'Valid values: student_id (1–64 chars), text (non-empty string containing at least one non-whitespace character, max 5000 chars, preserved verbatim). ' +
      'Permissions: Caller must be authorized for student_id. ' +
      'Expected output: { feedback: { feedback_id, student_id } }. ' +
      'Errors: "forbidden" if unauthorized for student_id; "invalid_request" if student_id is invalid or text is blank/whitespace-only/over maxLength. ' +
      'State change: WRITES PERSISTENT FEEDBACK RECORD to actions_log.jsonl, but sends NO email or notification to anyone. ' +
      'Clarification: Ask the user to provide feedback text or clarify student_id if missing; never fabricate feedback and never claim an email was sent.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Authorized student identifier (e.g., "ST010").'
        },
        text: {
          type: 'string',
          minLength: 1,
          maxLength: 5000,
          description: 'Non-empty feedback or complaint text preserved verbatim.'
        }
      },
      required: ['student_id', 'text'],
      additionalProperties: false
    },
    handler: logFeedback
  }
];

const TOOLS_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

function getToolDefinitions() {
  return TOOLS.map(({ name, description, input_schema }) => ({
    name,
    description,
    input_schema
  }));
}

function getToolByName(name) {
  return TOOLS_BY_NAME.get(name) || null;
}

module.exports = {
  getToolDefinitions,
  getToolByName
};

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
      'When to call: Call first to resolve a student_id (e.g., when a parent has multiple children or a coach manages multiple students) or to filter students by name. ' +
      'Required arguments: none. Optional arguments: name (string; case-insensitive substring match with whitespace normalized). ' +
      'Expected output: { students: [{ student_id, name, grade, coach_id, status }] }; returns [] if no accessible student matches name. ' +
      'Permissions: teen sees only their own record; parent sees only linked children; coach sees only assigned students. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification & assumptions: If multiple accessible students match a partial name (such as a shared first name under the same coach), ask the user to confirm the exact student_id rather than guessing. Never assume access to unlinked students or infer missing phone/parent details.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Optional full or partial student name used for case-insensitive, whitespace-normalized filtering.'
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
      'When to call: Use when asked about remaining goals, milestone statuses (done, in_progress, not_started), or due dates. ' +
      'Required arguments: student_id. Optional arguments: none. ' +
      'Expected output: { student_id, updated_at, goals: [{ goal_id, title, milestones: [{ milestone_id, title, status, due_date }] }] }. ' +
      'Permissions: Caller must be authorized for student_id; unauthorized access returns "forbidden". If an authorized student has no roadmap yet, returns "not_found". ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification & assumptions: If student_id is unknown or ambiguous across multiple accessible children/students, resolve it with list_students or ask the user first. Never fabricate goals or milestones when "not_found" is returned.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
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
      'When to call: Use when asked about next/upcoming sessions, past sessions, or session summaries. ' +
      'Required arguments: student_id. Optional arguments: status ("upcoming", "past", or omit for all sessions). ' +
      'Expected output: { sessions: [{ session_id, student_id, type, mentor_name, start, duration_min, status, summary }] }; internal_note is included only for an authorized coach and strictly omitted for teens and parents. ' +
      'Permissions & clock semantics: Caller must be authorized for student_id. Upcoming vs. past is evaluated strictly against the application clock (meta.json), handling UTC and explicit timezone offsets accurately. Cancelled future sessions are excluded under status="upcoming" and included when status is omitted. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification & assumptions: Clarify student_id if ambiguous across multiple accessible students. Never use the system clock, never infer completion from notes, and never expose internal_note to teens or parents.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Authorized student identifier (e.g., "ST001").'
        },
        status: {
          type: 'string',
          enum: ['upcoming', 'past'],
          description: 'Optional time/status filter evaluated against meta.json clock: "upcoming" (active future), "past", or omit for all sessions.'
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
      'When to call: Use when asked how a student is progressing or for progress entries within a date window. ' +
      'Required arguments: student_id. Optional arguments: from, to (inclusive calendar dates in YYYY-MM-DD or DD/MM/YYYY format). ' +
      'Expected output: { entries: [{ log_id, student_id, date, text }] } with dates normalized to YYYY-MM-DD; returns [] if no entries fall in range. Returns "invalid_request" if dates are malformed or "from" is after "to". ' +
      'Permissions: Caller must be authorized for student_id ("forbidden" otherwise). ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification & assumptions: Clarify student_id or ambiguous natural-language date boundaries before calling. Never fabricate missing progress entries or assume an empty list indicates an authorization failure.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Authorized student identifier (e.g., "ST012").'
        },
        from: {
          type: 'string',
          minLength: 1,
          description: 'Optional inclusive start date (YYYY-MM-DD or DD/MM/YYYY).'
        },
        to: {
          type: 'string',
          minLength: 1,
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
      'Purpose: Read-only keyword search over official Alcovia program FAQs (policies, durations, winter break, payments, refunds, support). ' +
      'When to call: Use for every program policy or operational question instead of relying on memory. ' +
      'Required arguments: query (non-empty search string). Optional arguments: none. ' +
      'Expected output: { results: [{ faq_id, question, answer, updated_at }] }, returning only supported matches and preferring the newest updated_at entry when older policy entries exist; returns [] if no FAQ supports the query. ' +
      'Permissions: Authenticated caller required; internal-audience FAQs (retention discounts, escalation SLA) are visible only to coaches and strictly hidden from teens and parents. ' +
      'State change: Read-only (does not modify data). ' +
      'Clarification & assumptions: If results is [] or the query is too vague, inform the user the FAQ does not cover it or ask them to clarify—never invent, extrapolate, or cite unsupported policies.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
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
      'Purpose: Action tool that reschedules an eligible upcoming mentor session to a new date and time. ' +
      'When to call: Only after confirming the exact session_id (via list_sessions) and an explicit, unambiguous new_datetime from the user. ' +
      'Required arguments: session_id, new_datetime (ISO-8601 timestamp with explicit timezone offset, e.g., "2026-12-28T17:30:00+05:30" or UTC "Z"). Optional arguments: none. ' +
      'Expected output: { session: { session_id, student_id, type, mentor_name, start, duration_min, status, summary } }. ' +
      'Permissions & eligibility restrictions: Caller must be authorized for the session\'s student. Refused if session does not exist ("not_found"), is past/completed/cancelled, student status is "paused", less than 12 hours notice remains before current or requested start time (per meta.json clock), student has reached the monthly limit of 3 reschedules, requested slot falls in winter break (30 Dec – 3 Jan IST), requested time matches current time, or slot conflicts with another student or upcoming mentor session. ' +
      'State change: MUTATES PERSISTENT STATE (updates session start time visible in later list_sessions calls and appends one record to actions_log.jsonl; failed calls make no changes). ' +
      'Clarification & assumptions: Returns "needs_clarification" when new_datetime is relative (e.g., "tomorrow"), lacks a time, or lacks a timezone offset. Never guess a date, time, timezone, or session_id.',
    input_schema: {
      type: 'object',
      properties: {
        session_id: {
          type: 'string',
          minLength: 1,
          description: 'Exact identifier of an eligible upcoming scheduled session (e.g., "S005").'
        },
        new_datetime: {
          type: 'string',
          format: 'date-time',
          minLength: 1,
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
      'Purpose: Action tool that creates an internal follow-up task record for the student\'s assigned coach. ' +
      'When to call: Use when a teen or parent requests coach help (such as mentor change, schedule adjustment, pause request, or support issue) or an issue requires coach follow-up. ' +
      'Required arguments: student_id, reason (non-empty category/reason), summary (non-empty factual summary). Optional arguments: none. ' +
      'Expected output: { task: { task_id, student_id, coach_id, reason } }. ' +
      'Permissions: Caller must be authorized for student_id, and the student must have a valid assigned coach ("not_found" if missing). ' +
      'State change: WRITES PERSISTENT INTERNAL TASK RECORD to actions_log.jsonl, but sends NO email, WhatsApp, SMS, or push notification to anyone. ' +
      'Clarification & assumptions: Ask the user to clarify student_id, reason, or summary if missing. Never invent a coach_id and never claim a live notification or email was sent to the coach.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Authorized student identifier (e.g., "ST009").'
        },
        reason: {
          type: 'string',
          minLength: 1,
          description: 'Non-empty concise escalation category or reason (e.g., "mentor_change").'
        },
        summary: {
          type: 'string',
          minLength: 1,
          description: 'Non-empty factual summary of the request or issue for the assigned coach.'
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
      'Purpose: Action tool that records user feedback or a complaint for a student verbatim. ' +
      'When to call: Use when a teen, parent, or coach asks to log feedback, praise, or a complaint about a workshop, session, or the programme. ' +
      'Required arguments: student_id, text (non-empty feedback text preserved verbatim). Optional arguments: none. ' +
      'Expected output: { feedback: { feedback_id, student_id } }. ' +
      'Permissions: Caller must be authorized for student_id ("forbidden" otherwise). ' +
      'State change: WRITES PERSISTENT FEEDBACK RECORD to actions_log.jsonl, but sends NO email or notification to anyone. ' +
      'Clarification & assumptions: Ask the user for details if student_id is ambiguous or feedback text is missing/empty. Never fabricate feedback text and never claim an email or notification was dispatched.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Authorized student identifier (e.g., "ST010").'
        },
        text: {
          type: 'string',
          minLength: 1,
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

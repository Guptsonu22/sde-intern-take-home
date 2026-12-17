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
      'Read-only lookup of students that the authenticated caller is permitted to act for. ' +
      'Call this first when you need a student_id (for example, when a parent has multiple children or a coach manages multiple teens) or to resolve a student by name. ' +
      'Optional argument: name (case-insensitive substring match with whitespace normalized). ' +
      'Permissions: teen receives only their own record; parent receives only linked children; coach receives only assigned students. ' +
      'Does not mutate state or expose phone numbers or parent lists. ' +
      'If two students share a first name (e.g., multiple Aaravs under the same coach), inspect the returned student_ids and ask the user to confirm which student before acting.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Optional full or partial student name to filter authorized students (case-insensitive).'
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
      'Read-only retrieval of a student\'s personal roadmap, including goals, milestones, statuses (done, in_progress, not_started), and due dates. ' +
      'Use when the user asks what goals remain, what milestones are due, or overall roadmap progress. ' +
      'Required argument: student_id (e.g., "ST001"). ' +
      'Permissions: caller must be authorized for the target student_id; unauthorized access returns "forbidden". ' +
      'If an authorized student does not have a roadmap created yet, returns "not_found" rather than inventing goals.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          description: 'The student identifier (e.g., "ST001"). Must belong to the caller\'s authorized scope.'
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
      'Read-only listing of a student\'s mentor sessions, sorted chronologically from earliest to latest. ' +
      'Use when asked about upcoming sessions, next session time, or past session summaries. ' +
      'Required argument: student_id. Optional argument: status ("upcoming", "past", or omit for all sessions). ' +
      'Upcoming vs. past is evaluated strictly against the application clock (meta.json), handling UTC and timezone offsets accurately. ' +
      'Cancelled future sessions are excluded when status is "upcoming" but included when status is omitted. ' +
      'Permissions & privacy: caller must be authorized for student_id; internal mentor notes are never returned to teens or parents (only to the assigned coach).',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          description: 'The student identifier (e.g., "ST001").'
        },
        status: {
          type: 'string',
          enum: ['upcoming', 'past'],
          description: 'Optional filter: "upcoming" for active future sessions, "past" for past sessions, or omit to return all.'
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
      'Read-only retrieval of dated progress log entries for a student, sorted chronologically earliest-first. ' +
      'Use when asked how a student has been doing or for updates within a date window. ' +
      'Required argument: student_id. Optional arguments: from, to (inclusive dates in YYYY-MM-DD or DD/MM/YYYY format). ' +
      'Returns "invalid_request" if dates are malformed or if "from" is later than "to". ' +
      'Permissions: caller must be authorized for student_id; returns an empty entries list if no logs exist in the range.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          description: 'The student identifier (e.g., "ST012").'
        },
        from: {
          type: 'string',
          description: 'Optional inclusive start date (YYYY-MM-DD).'
        },
        to: {
          type: 'string',
          description: 'Optional inclusive end date (YYYY-MM-DD).'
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
      'Read-only search over official Alcovia program FAQs (policies, session durations, winter break, payments, refunds, support). ' +
      'Use whenever answering policy or program questions instead of guessing from memory. ' +
      'Required argument: query (non-empty search phrase). ' +
      'Returns matching entries with updated_at dates, preferring the latest policy when older versions exist. ' +
      'Permissions: internal-audience FAQs (retention discounts, escalation SLA) are visible only to coaches and hidden from teens and parents. ' +
      'If no FAQ supports the query, returns an empty results array—never extrapolate or invent an answer.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Natural-language question or keywords to match against program FAQs.'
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
      'ACTION TOOL (mutates schedule and writes to actions_log.jsonl). Moves an existing upcoming scheduled session to a new date and time. ' +
      'Only call after confirming the exact session_id (via list_sessions) and an unambiguous new_datetime from the user—never guess a date, time, or timezone. ' +
      'Required arguments: session_id (e.g., "S005"), new_datetime (ISO-8601 timestamp with explicit timezone offset, e.g., "2026-12-28T17:30:00+05:30" or UTC "Z"). ' +
      'Permissions & rules enforced by backend: caller must be authorized for the session\'s student; past, completed, or cancelled sessions cannot be moved; ' +
      'requires at least 12 hours notice from meta.json clock for both the current and new times; maximum 3 reschedules per student per calendar month; ' +
      'no sessions allowed during winter break (30 Dec – 3 Jan IST); rejects student or mentor scheduling conflicts. ' +
      'Returns "needs_clarification" if new_datetime is relative, missing a time, or missing a timezone offset; returns "forbidden" or "invalid_request" if any rule fails.',
    input_schema: {
      type: 'object',
      properties: {
        session_id: {
          type: 'string',
          description: 'Exact identifier of the scheduled upcoming session to reschedule (e.g., "S005").'
        },
        new_datetime: {
          type: 'string',
          description: 'Unambiguous ISO-8601 datetime with timezone offset (e.g., "2026-12-28T17:30:00+05:30").'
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
      'ACTION TOOL (writes a coach task record to actions_log.jsonl; sends no email or notification). ' +
      'Use when a teen or parent requests coach intervention (e.g., mentor change, schedule issue, programme pause, fee/support issue) or when follow-up by the assigned coach is needed. ' +
      'Required arguments: student_id, reason (short non-empty category/title), summary (clear factual summary of the issue). ' +
      'Permissions: caller must be authorized for student_id, and the student must have a valid assigned coach. ' +
      'Do not claim a coach has been notified live; only confirm the escalation task was recorded.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          description: 'The student identifier (e.g., "ST009").'
        },
        reason: {
          type: 'string',
          description: 'Concise escalation reason or category (e.g., "mentor_change", "schedule_issue").'
        },
        summary: {
          type: 'string',
          description: 'Detailed summary of what the caller asked for or why the coach needs to follow up.'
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
      'ACTION TOOL (writes a feedback record to actions_log.jsonl; sends no email or notification). ' +
      'Use when a teen, parent, or coach wants to record feedback, praise, or a complaint about a workshop, session, or the programme. ' +
      'Required arguments: student_id, text (non-empty feedback text preserved verbatim). ' +
      'Permissions: caller must be authorized for student_id. ' +
      'Do not invent feedback or submit empty strings.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          description: 'The student identifier (e.g., "ST010").'
        },
        text: {
          type: 'string',
          description: 'Non-empty feedback or complaint text from the user.'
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

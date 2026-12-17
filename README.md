# Alcovia AI Agent Tool Layer

Secure HTTP backend exposing eight role-authorized tools for Alcovia's AI assistant (`teen`, `parent`, `coach`), built with Node.js, Express, Zod, and JSON snapshot storage.

## Stack & Structure

- **Runtime:** Node.js, Express 4, Zod validation, Jest + Supertest
- **Architecture:** `src/app.js` / `src/server.js` (HTTP entry), `src/routes/toolRoutes.js`, `src/controllers/toolController.js`, `src/middleware/` (`requestValidator`, `errorHandler`), `src/services/` (`authorizationService`, `dataService`, `clockService`, `actionLogger`, `toolRegistry`), `src/tools/` (8 tools), `src/utils/` (`dateUtils`, `errors`, `responseUtils`), `DATA_ANALYSIS.md`
- **Immutable Source Data:** `data/*.json` are read as snapshots at startup/reset and never overwritten; mutations write to memory + `actions_log.jsonl` (replayed on startup).

## Setup & One-Command Startup

```bash
npm install
npm start
```

Starts the HTTP server on `http://localhost:3000` (configurable via `PORT`).

- Validate datasets: `npm run validate-data`
- Run test suite: `npm test` (106 tests across 12 suites)

## API Endpoints

- `GET /tools` — Returns all 8 tools with model-ready descriptions and JSON Schemas (`input_schema`).
- `POST /tools/:tool_name` — Executes a tool for `{ caller_id, role, args }`, returning `{ ok: true, data }` or `{ ok: false, error: { code, message } }` (`forbidden`, `not_found`, `invalid_request`, `needs_clarification`).
- `POST /reset` — Clears `actions_log.jsonl`, resets counters, and reloads clean snapshots from `data/`. *(Dev/evaluation testing only; remove or protect behind admin auth in production.)*

Example call:

```bash
curl -X POST http://localhost:3000/tools/list_sessions \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"P007","role":"parent","args":{"student_id":"ST012","status":"upcoming"}}'
```

## Eight Tools

| Tool | Args | Purpose & Mutability |
|---|---|---|
| `list_students` | `name?` | Read-only list of authorized students (case-insensitive, whitespace-normalized) |
| `get_roadmap` | `student_id` | Read-only goals and milestones (`not_found` if authorized student lacks a roadmap) |
| `list_sessions` | `student_id`, `status?` | Read-only sessions sorted chronologically via `meta.json` clock; hides `internal_note` from families |
| `get_progress` | `student_id`, `from?`, `to?` | Read-only progress entries sorted chronologically; inclusive date bounds |
| `search_faqs` | `query` | Read-only keyword-matched FAQs with `updated_at`; hides `internal` FAQs from teens/parents |
| `reschedule_session` | `session_id`, `new_datetime` | **Action:** Moves an eligible scheduled session atomically and logs to `actions_log.jsonl` |
| `escalate_to_coach` | `student_id`, `reason`, `summary` | **Action:** Logs a coach follow-up task to `actions_log.jsonl` (no emails/notifications) |
| `log_feedback` | `student_id`, `text` | **Action:** Logs verbatim user feedback to `actions_log.jsonl` (no emails/notifications) |

## Security & Authorization

All access checks run centrally in `authorizationService.js` (deny-by-default):
- Verifies `caller_id` exists under the claimed `role` (`teen` in `students.json`, `parent` in `parents.json`, `coach` in `coaches.json`).
- Scopes access strictly: teens see self only; parents see bidirectionally linked children (`P004` -> `ST005`/`ST006`; `ST008` -> `P006`/`P007`); coaches see assigned students only.
- Authorization runs before revealing whether target student records exist; `internal_note` is stripped for `teen`/`parent` (neutralizing prompt injection in `S010` and protecting sensitive notes in `S012`).

## Dataset Findings & Assumptions (see `DATA_ANALYSIS.md`)

- **Application Clock:** All comparisons use `meta.json` (`2026-12-21T10:00:00+05:30`), never OS time. `S007` (`2026-12-21T06:00:00Z` = `11:30 IST`) is upcoming (1.5h ahead).
- **Messy Operations Data:** Normalized `" aarav khanna"` (`ST011`), lowercase `"st003"` (`L010`), `DD/MM/YYYY` dates (`L006`, `L023`, `L042`), duplicate session `S057`, stale status on past `S006`, and missing roadmap/logs for `ST015`.
- **Policy Conflicts (`faqs.json`):** Superseded 2025 FAQs (`F002`, `F003`) are excluded in favor of newer 2026 versions (`F017`: **12h notice, 3 reschedules/month**; `F018`: 14-day pro-rata refund). Rescheduling blocks past/completed/cancelled sessions, winter break (**30 Dec – 3 Jan IST**, `F016`), student/mentor conflicts, and ambiguous/timezone-less timestamps (`needs_clarification`).
- **Concurrency & Limitations:** Mutations serialize via an in-process async mutex; single-process memory state assumes one Node instance (`actions_log.jsonl` provides persistence across restarts).

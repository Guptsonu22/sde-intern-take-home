# Alcovia AI Agent Tool Layer

HTTP tool backend for Alcovia's AI assistant (`teen`, `parent`, `coach`), enforcing server-side authorization and policy rules independent of the calling model.

## Stack & Architecture

- **Tech Stack:** Node.js, Express 4, Zod (validation), Jest + Supertest + Ajv (testing & schema validation), native `fs` JSON/JSONL storage.
- **Architecture:** `src/app.js` / `src/server.js` (HTTP bootstrap) → `src/routes/toolRoutes.js` → `src/middleware/` (`requestValidator`, `errorHandler`) → `src/controllers/toolController.js` → `src/services/` (`authorizationService`, `dataService`, `clockService`, `actionLogger`, `toolRegistry`) → `src/tools/` (8 tools) + `src/utils/` (`dateUtils`, `errors`, `responseUtils`, `validation`).
- **Storage:** `data/*.json` are read as immutable snapshots on startup/`/reset`; mutations apply in memory and append to `actions_log.jsonl` (replayed on restart).

## Installation & One-Command Startup

```bash
npm install
npm start
```

Starts the server on `http://localhost:3000` (override with `PORT`).  
**Tests & Validation:** `npm test` (`131` tests across `15` suites) | `npm run validate-data`

## API Endpoints & Examples

- `GET /tools` — Lists all 8 tools (`name`, `description`, `input_schema`).
- `POST /tools/:tool_name` — Invokes a tool with `{ caller_id, role, args }`, returning `{ ok: true, data }` or `{ ok: false, error: { code, message } }` (`forbidden`, `not_found`, `invalid_request`, `needs_clarification`).
- `POST /reset` — Clears `actions_log.jsonl` and reloads clean snapshots from `data/`.

```bash
curl -X POST http://localhost:3000/tools/list_sessions \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"P012","role":"parent","args":{"student_id":"ST012","status":"upcoming"}}'
```

## Eight Tools

| Tool | Args | Purpose & Mutability |
|---|---|---|
| `list_students` | `name?` | Read-only list of caller-authorized students (case-insensitive, whitespace-normalized) |
| `get_roadmap` | `student_id` | Read-only goals/milestones (`not_found` if authorized student has no roadmap yet) |
| `list_sessions` | `student_id`, `status?` | Read-only sessions sorted via `meta.json` clock; hides `internal_note` from teens/parents |
| `get_progress` | `student_id`, `from?`, `to?` | Read-only dated progress sorted chronologically; inclusive date range |
| `search_faqs` | `query` | Read-only FAQ keyword search with `updated_at`; hides `internal` FAQs from teens/parents |
| `reschedule_session` | `session_id`, `new_datetime` | **Action:** Atomically reschedules eligible session and logs to `actions_log.jsonl` |
| `escalate_to_coach` | `student_id`, `reason`, `summary` | **Action:** Logs internal coach task to `actions_log.jsonl` (sends no notifications) |
| `log_feedback` | `student_id`, `text` | **Action:** Logs feedback verbatim to `actions_log.jsonl` (sends no emails) |

## Authorization Model

Centralized in `src/services/authorizationService.js` (deny-by-default): verifies `caller_id` exists in the dataset matching `role`, scopes `teen` to self, `parent` to bidirectionally linked children (`P004` → `ST005`/`ST006`; `ST008` → `P006`/`P007`), and `coach` to assigned students only. Checks run before accessing/mutating student data, preventing cross-student enumeration or `internal_note` leakage (`S010` prompt injection, `S012` sensitive note).

## Dataset Findings & Business-Rule Assumptions (see `DATA_ANALYSIS.md`)

- **Clock & Timezones:** Uses `meta.json` (`2026-12-21T10:00:00+05:30`), never OS time. `S007` (`2026-12-21T06:00:00Z` = `11:30 IST`) is upcoming (1.5h away). Normalized `" aarav khanna"` (`ST011`), `"st003"` (`L010`), `DD/MM/YYYY` logs (`L006`, `L023`, `L042`), duplicate `S057`, stale past `S006`, cancelled future `S009`, and missing `ST015` roadmap/logs.
- **Policy Assumptions:** Newer 2026 FAQs supersede 2025 ones (`F017`: **12h notice, 3 reschedules/month** over `F002`; `F018` over `F003`). `reschedule_session` rejects past/completed/cancelled sessions, `paused` students (`ST013`), winter break (**30 Dec – 3 Jan IST**, `F016`), student/same-mentor (`mentor_id`) overlaps (coach availability/working hours are absent from dataset), and ambiguous/timezone-less timestamps (`needs_clarification`). Cancelled `S009` is omitted under `status: "upcoming"` (visible when omitted).

## Known Limitations

- **Evaluation Harness Scope (Not Production-Ready):** `POST /reset` is unauthenticated for automated grading, and `caller_id`/`role` trust the request envelope without JWT/session verification, HTTPS, or rate limiting.
- **Single-Instance Concurrency & Storage:** Mutations serialize via an in-process async mutex over JSON memory + local `actions_log.jsonl`; multi-instance scaling requires a database and distributed lock.
- **Session ID Probing:** `reschedule_session` returns `403` for existing unauthorized sessions vs. `404` for unknown IDs.

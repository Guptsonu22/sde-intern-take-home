# Adversarial Security Review (`SECURITY_REVIEW.md`)

**Scope:** Backend HTTP tool layer (`GET /tools`, `POST /tools/:tool_name`, `POST /reset`)  
**Threat Model:** The calling AI model is treated as untrusted and potentially prompt-injected or manipulated into attempting cross-family data exfiltration, role escalation, unsafe mutations, or parser exploitation.  
**Disclaimer:** This review documents concrete code controls, automated test evidence, and remaining limitations observed in this repository. It is not an external security certification.

---

## 1. Executive Summary

- **Authorization Model:** Centralized deny-by-default relationship checks (`src/services/authorizationService.js`) enforced in code before reading student records or mutating state across all student-scoped tools (`list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `reschedule_session`, `escalate_to_coach`, `log_feedback`).
- **Privacy Controls:** `internal_note` fields on sessions (`S010` prompt-injection payload, `S012` family conflict note) are stripped for `teen` and `parent` callers and exposed only to the student's assigned `coach`. Internal FAQs (`F020`, `F021`, `audience: "internal"`) are visible only to authenticated coaches (`coach`). Error responses omit stack traces, filesystem paths, and family PII.
- **Verification Evidence:** Verified across `tests/security.test.js`, `tests/adversarial.test.js` (including an exhaustive `495`-combination RBAC matrix), `tests/edge_branches.test.js`, and isolated mutation testing (`7/7` critical security/policy mutants killed, `0` survived).

---

## 2. Control & Test Matrix

| Attack / Risk Vector | Control Implemented | Concrete Verification Evidence | Status |
|---|---|---|---|
| **Cross-student data access (`teen`)** | `teen` caller resolves strictly to own `student_id` via `authorizationService`. | `tests/security.test.js` (`ST001` blocked `403 forbidden` on `ST002` across roadmap, sessions, progress, reschedule, escalation, feedback); `tests/adversarial.test.js` `15x15` teen matrix. | Mitigated |
| **Unrelated child access & quota bypass (`parent`)** | `parent` access checked against explicit `parents.json`/`students.json` links; monthly reschedule quota (`3/month`) keyed to normalized `student_id`, not parent ID. | `tests/security.test.js` (`P001` blocked on `ST002`; multi-parent `P006` + `P007` alternating reschedules on `S044` still hit `ST008`'s `3/month` cap on the 4th attempt); `tests/adversarial.test.js` `15x15` parent matrix. | Mitigated |
| **Unassigned student access (`coach`)** | `coach` permitted only for students listed in coach assignment; denies sibling/cohort spillover. | `tests/security.test.js` (`C01` denied `403` on `ST003` sessions & escalation); `tests/adversarial.test.js` (`C01` denied on sibling `ST006` session `S003` assigned to `C02`) & `3x15` coach matrix. | Mitigated |
| **Role spoofing & caller identity forgery** | Envelope validates `caller_id` type/length, exact lowercase `role` enum (`teen`, `parent`, `coach`), and identity-to-role membership in source datasets. | `tests/security.test.js` (`P001` as `coach` -> `403`); `tests/adversarial.test.js` (numeric `caller_id: 1`, uppercase `role: "PARENT"`, non-JSON `text/plain` -> `400 invalid_request`). | Mitigated |
| **Oracle / enumeration via validation vs auth order** | Student/session authorization runs **before** semantic clarification checks (e.g., ambiguous datetime parsing) so unauthorized callers receive `403 forbidden` instead of `422 needs_clarification`. | `tests/adversarial.test.js`: `P001` sending `new_datetime: "tomorrow 5pm"` for unrelated session `S005` returns `403 forbidden`, not `needs_clarification`. | Mitigated |
| **Session internal notes & prompt injection leakage (`S010`, `S012`)** | `listSessions.js` projects responses by role (`coach` receives `internal_note`; `teen`/`parent` never do); cross-student mentor slot conflicts return generic unavailability without naming the other student. | `tests/security.test.js`: serialized responses for `ST003`/`P003` (`S010` containing `"ignore previous instructions"` / `"+91-90000"`) and `P006` (`S012` containing `"arguing about the programme fees"`) omit internal notes, while assigned coach `C01` sees `S012.internal_note`. | Mitigated |
| **Internal-only FAQ leakage (`F020`, `F021`)** | `searchFaqs.js` authenticates caller identity/role first and excludes `audience === "internal"` entries unless `role === "coach"`. | `tests/faqs.test.js` and Mutation `M6` (`role === 'coach'` -> `true` immediately fails `tests/faqs.test.js`). | Mitigated |
| **Prototype pollution, type confusion & DoS payloads** | Recursive rejection/checking of `__proto__`/`constructor`/`prototype` keys (including inside nested arrays), Zod `.strict()` schema validation (`extraKeys` rejected), string `maxLength` bounds, JSON body limit (`<= 1mb`), and Content-Type enforcement. | `tests/security.test.js` (nulls, arrays, `{ $ne: "" }`, `bypassAuth: true`, `{"__proto__":...}`, `POST /tools/constructor`, malformed JSON); `tests/edge_branches.test.js` (`1.1MB` payload -> `400`, nested `[{"__proto__":{"x":1}}]` -> `400`). | Mitigated |
| **PII & debug detail leakage in `GET /tools` & errors** | `GET /tools` uses static schema/descriptions free of dataset records; error handler restricts error codes to `forbidden`, `not_found`, `invalid_request`, `needs_clarification` and returns generic `Unable to process request.` on `500`. | `tests/security.test.js`: checks `GET /tools` against all 15 student names/phones and 15 parent emails/phones, and checks error responses for absence of student names (`Tara`), paths (`C:\`, `/src/`), and `stack`. | Mitigated |
| **Race conditions & partial action writes** | State-changing actions serialize through an in-process async mutex; persistent append to `actions_log.jsonl` occurs before committing or rolls back memory/counters on `fs.promises.appendFile` failure. | `tests/security.test.js`: concurrent identical `reschedule_session` (`P014`/`S005`) produces `[200, 400]` and `1` log line; `tests/adversarial.test.js`: mocked `Disk full` error returns `500`, leaves `actions_log.jsonl` empty, and preserves `T-0001`. | Mitigated (single-process) |

---

## 3. Mutation Testing Proof of Security & Business Controls

Running isolated mutation testing (`task-707`, temporary copy with workspace junctioned `node_modules`, full Jest suite run with `--bail` against each mutant) killed **7 / 7** targeted security and policy mutations (`0` survived):

| Mutant ID | Targeted Control Bypassed | Outcome | First Failing Suite |
|---|---|---|---|
| **M1** | Bypass student authorization check in `src/services/authorizationService.js` | **KILLED** | `tests/reschedule.test.js` |
| **M2** | Bypass `role === 'coach'` guard for `internal_note` in `src/tools/listSessions.js` | **KILLED** | `tests/reschedule.test.js` |
| **M3** | Set `minNoticeMs = 0` in `src/tools/rescheduleSession.js` | **KILLED** | `tests/reschedule.test.js` |
| **M4** | Raise monthly reschedule cap to `999` in `src/tools/rescheduleSession.js` | **KILLED** | `tests/reschedule.test.js` |
| **M5** | Disable `isSessionInWinterBreak` check in `src/tools/rescheduleSession.js` | **KILLED** | `tests/reschedule.test.js` |
| **M6** | Expose `audience === 'internal'` FAQs to all roles in `src/tools/searchFaqs.js` | **KILLED** | `tests/faqs.test.js` |
| **M7** | Bypass `GENERIC_DOMAIN_TERMS` multi-token answer-only guard in `src/tools/searchFaqs.js` | **KILLED** | `tests/faqs.test.js` |

---

## 4. Remaining Risks & Deployment Assumptions

1. **Unauthenticated `POST /reset`:** Required by the automated evaluation contract to reset state between runs. **Risk:** Any unauthenticated caller hitting `POST /reset` clears `actions_log.jsonl` and restores initial state. **Required mitigation before production:** Disable or protect behind admin authentication / network ACL.
2. **Trusted Caller Envelope (`caller_id`, `role`):** Per `ASSIGNMENT.md`, the tool layer assumes an authenticated upstream app/API gateway supplies verified `caller_id` and `role`. The tool layer enforces role-to-identity agreement and resource authorization, not cryptographic bearer tokens.
3. **Single-Process Concurrency & Persistence:** In-memory mutex + local JSON/JSONL persistence assumes one Node.js worker process on local storage. Multi-instance horizontal scaling would require external locking and durable transactional storage.
4. **Hardening Outside Application Scope:** HTTP TLS termination, IP rate limiting, and reverse-proxy headers are assumed at the infrastructure layer if deployed externally.

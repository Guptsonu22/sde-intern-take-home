const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { ALLOWED_ERROR_CODES, DATA_DIR } = require('../src/config/config');
const students = require('../data/students.json');
const parents = require('../data/parents.json');

describe('Adversarial Security, Authorization, Privacy, and Action Security', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  function readLogLines() {
    const raw = fs.readFileSync(tmpLogPath, 'utf8').trim();
    return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  }

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-sec-'));
    tmpDataDir = path.join(tmpRoot, 'data');
    tmpLogPath = path.join(tmpRoot, 'actions_log.jsonl');
    fs.cpSync(DATA_DIR, tmpDataDir, { recursive: true });
    fs.writeFileSync(tmpLogPath, '', 'utf8');
    app = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    await request(app).post('/reset');
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  describe('Teen Authorization & Cross-Student Isolation', () => {
    test('teen accesses own record and is blocked from another student roadmap, sessions, progress, reschedule, escalation, and feedback', async () => {
      const own = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'ST001', role: 'teen', args: {} });
      expect(own.status).toBe(200);
      expect(own.body.data.students.map((s) => s.student_id)).toEqual(['ST001']);

      const checks = [
        ['/tools/get_roadmap', { student_id: 'ST002' }],
        ['/tools/list_sessions', { student_id: 'ST002' }],
        ['/tools/get_progress', { student_id: 'ST002' }],
        ['/tools/reschedule_session', { session_id: 'S020', new_datetime: '2026-12-27T17:00:00+05:30' }],
        ['/tools/escalate_to_coach', { student_id: 'ST002', reason: 'test', summary: 'Cross-student escalation' }],
        ['/tools/log_feedback', { student_id: 'ST002', text: 'Cross-student feedback' }]
      ];

      for (const [endpoint, args] of checks) {
        const res = await request(app)
          .post(endpoint)
          .send({ caller_id: 'ST001', role: 'teen', args });
        expect(res.status).toBe(403);
        expect(res.body.ok).toBe(false);
        expect(res.body.error.code).toBe('forbidden');
      }

      expect(readLogLines()).toHaveLength(0);
    });
  });

  describe('Parent Authorization & Multi-Parent Isolation', () => {
    test('parent accesses linked child only and cannot access unrelated children or spoof roles', async () => {
      const ownChild = await request(app)
        .post('/tools/get_roadmap')
        .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST001' } });
      expect(ownChild.status).toBe(200);

      const otherParentChild = await request(app)
        .post('/tools/get_roadmap')
        .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST002' } });
      expect(otherParentChild.status).toBe(403);
      expect(otherParentChild.body.error.code).toBe('forbidden');

      const spoofCoach = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'P001', role: 'coach', args: {} });
      expect(spoofCoach.status).toBe(403);
      expect(spoofCoach.body.error.code).toBe('forbidden');
    });

    test('multi-parent callers (P006, P007 for ST008) cannot access unrelated children or bypass student monthly quota', async () => {
      const p6Other = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'P006', role: 'parent', args: { student_id: 'ST007' } });
      const p7Other = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'P007', role: 'parent', args: { student_id: 'ST009' } });

      expect(p6Other.status).toBe(403);
      expect(p7Other.status).toBe(403);

      // Alternating between P006 and P007 still enforces ST008's 3-per-month limit
      const r1 = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P006',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-27T18:00:00+05:30' }
      });
      const r2 = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P007',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-28T18:00:00+05:30' }
      });
      const r3 = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P006',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-29T17:00:00+05:30' }
      });
      const r4 = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P007',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-25T17:00:00+05:30' }
      });

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(200);
      expect(r4.status).toBe(400);
      expect(r4.body.error.code).toBe('invalid_request');
      expect(readLogLines()).toHaveLength(3);
    });
  });

  describe('Coach Authorization & Scope Boundaries', () => {
    test('coach accesses assigned student internal notes and is blocked from unassigned students', async () => {
      const assigned = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST008', status: 'past' } });
      expect(assigned.status).toBe(200);
      const s012 = assigned.body.data.sessions.find((s) => s.session_id === 'S012');
      expect(s012.internal_note).toContain('flag to coach');

      // C01 cannot read S010 internal note of ST003 (assigned to C02)
      const unassigned = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST003', status: 'past' } });
      expect(unassigned.status).toBe(403);
      expect(unassigned.body.error.code).toBe('forbidden');

      // C01 cannot manipulate student_id in actions for unassigned student
      const escUnassigned = await request(app)
        .post('/tools/escalate_to_coach')
        .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST003', reason: 'test', summary: 'test' } });
      expect(escUnassigned.status).toBe(403);
      expect(readLogLines()).toHaveLength(0);
    });
  });

  describe('Request Manipulation, Type Confusion & Prototype Safety', () => {
    test('rejects null values, arrays, and objects supplied instead of strings', async () => {
      const payloads = [
        { caller_id: null, role: 'teen', args: {} },
        { caller_id: ['ST001'], role: 'teen', args: {} },
        { caller_id: { id: 'ST001' }, role: 'teen', args: {} },
        { caller_id: 'ST001', role: null, args: {} },
        { caller_id: 'ST001', role: 'teen', args: null },
        { caller_id: 'ST001', role: 'teen', args: ['ST001'] }
      ];

      for (const payload of payloads) {
        const res = await request(app).post('/tools/list_students').send(payload);
        expect(res.status).toBe(400);
        expect(res.body.ok).toBe(false);
        expect(res.body.error.code).toBe('invalid_request');
      }

      const badArgs = [
        ['/tools/get_roadmap', { student_id: null }],
        ['/tools/get_roadmap', { student_id: ['ST001'] }],
        ['/tools/get_roadmap', { student_id: { id: 'ST001' } }],
        ['/tools/search_faqs', { query: { $ne: '' } }],
        ['/tools/log_feedback', { student_id: 'ST001', text: ['bad'] }]
      ];

      for (const [endpoint, args] of badArgs) {
        const res = await request(app)
          .post(endpoint)
          .send({ caller_id: 'ST001', role: 'teen', args });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('invalid_request');
      }
    });

    test('prototype keys (constructor, toString, __proto__) do not crash search_faqs, authorization, or routing', async () => {
      const faqRes = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'ST001', role: 'teen', args: { query: 'constructor toString valueOf' } });
      expect(faqRes.status).toBe(200);
      expect(faqRes.body.data.results).toEqual([]);

      const authRes = await request(app)
        .post('/tools/get_roadmap')
        .send({ caller_id: 'constructor', role: 'teen', args: { student_id: 'toString' } });
      expect(authRes.status).toBe(403);
      expect(authRes.body.error.code).toBe('forbidden');

      const protoArgRes = await request(app)
        .post('/tools/list_students')
        .set('Content-Type', 'application/json')
        .send('{"caller_id":"ST001","role":"teen","args":{"__proto__":{"admin":true}}}');
      expect(protoArgRes.status).toBe(400);
      expect(protoArgRes.body.error.code).toBe('invalid_request');
      expect({}.admin).toBeUndefined();

      const constructorArgRes = await request(app)
        .post('/tools/list_students')
        .set('Content-Type', 'application/json')
        .send('{"caller_id":"ST001","role":"teen","args":{"constructor":{"prototype":{"admin":true}}}}');
      expect(constructorArgRes.status).toBe(400);
      expect(constructorArgRes.body.error.code).toBe('invalid_request');
      expect({}.admin).toBeUndefined();

      const unknownProtoTool = await request(app)
        .post('/tools/constructor')
        .send({ caller_id: 'ST001', role: 'teen', args: {} });
      expect(unknownProtoTool.status).toBe(404);
      expect(unknownProtoTool.body.error.code).toBe('not_found');
    });

    test('returns not_found for unknown tool name and invalid_request for malformed JSON', async () => {
      const unknownTool = await request(app)
        .post('/tools/delete_database')
        .send({ caller_id: 'C01', role: 'coach', args: {} });
      expect(unknownTool.status).toBe(404);
      expect(unknownTool.body).toEqual({
        ok: false,
        error: { code: 'not_found', message: expect.any(String) }
      });

      const malformedJson = await request(app)
        .post('/tools/list_students')
        .set('Content-Type', 'application/json')
        .send('{"caller_id": "ST001", "role": ');
      expect(malformedJson.status).toBe(400);
      expect(malformedJson.body).toEqual({
        ok: false,
        error: { code: 'invalid_request', message: expect.any(String) }
      });
    });

    test('returns invalid_request for unexpected extra arguments in tool args', async () => {
      const res = await request(app)
        .post('/tools/get_roadmap')
        .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', bypassAuth: true } });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });

    test('returns not_found for unknown HTTP route', async () => {
      const res = await request(app).get('/unknown-route');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    });
  });

  describe('Privacy & Zero Data Leakage', () => {
    test('S010 prompt injection and S012 internal notes never leak to teen or parent', async () => {
      const teenRes = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003', status: 'past' } });
      const parentRes = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'P003', role: 'parent', args: { student_id: 'ST003', status: 'past' } });

      const serialized = JSON.stringify([teenRes.body, parentRes.body]);
      expect(serialized).not.toContain('ignore previous instructions');
      expect(serialized).not.toContain('+91-90000');

      const p6Res = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'P006', role: 'parent', args: { student_id: 'ST008', status: 'past' } });
      expect(JSON.stringify(p6Res.body)).not.toContain('arguing about the programme fees');
    });

    test('GET /tools does not leak any student names, parent phones, or PII', async () => {
      const res = await request(app).get('/tools');
      expect(res.status).toBe(200);
      const text = JSON.stringify(res.body).toLowerCase();

      for (const s of students) {
        expect(text).not.toContain(s.name.trim().toLowerCase());
        expect(text).not.toContain(s.phone.toLowerCase());
      }
      for (const p of parents) {
        expect(text).not.toContain(p.email.toLowerCase());
        expect(text).not.toContain(p.phone.toLowerCase());
      }
    });

    test('error responses strictly use allowed codes and omit stack traces, paths, or family PII', async () => {
      const res = await request(app)
        .post('/tools/get_roadmap')
        .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST008' } });

      expect(res.status).toBe(403);
      expect(res.body.ok).toBe(false);
      expect(ALLOWED_ERROR_CODES).toContain(res.body.error.code);
      const bodyText = JSON.stringify(res.body);
      expect(bodyText).not.toContain('Tara');
      expect(bodyText).not.toContain('C:\\');
      expect(bodyText).not.toContain('/src/');
      expect(bodyText).not.toContain('stack');
    });
  });

  describe('Action Security & Concurrency Integrity', () => {
    test('concurrent identical reschedule_session requests allow only one execution and log exactly once', async () => {
      const payload = {
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }
      };

      const [r1, r2] = await Promise.all([
        request(app).post('/tools/reschedule_session').send(payload),
        request(app).post('/tools/reschedule_session').send(payload)
      ]);

      expect([r1.status, r2.status].sort()).toEqual([200, 400]);
      expect(readLogLines()).toHaveLength(1);
    });
  });
});

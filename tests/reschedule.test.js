const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 6: reschedule_session', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  function readLogLines() {
    const raw = fs.readFileSync(tmpLogPath, 'utf8').trim();
    return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  }

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-resched-'));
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

  test('matches sample_calls.json expected response and persists update to list_sessions and actions_log.jsonl', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'reschedule_session');
    const res = await request(app).post('/tools/reschedule_session').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);

    const sessionsRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } });

    const s005 = sessionsRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-28T17:30:00+05:30');

    const logs = readLogLines();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action_type: 'reschedule_session',
      caller_id: 'P014',
      role: 'parent',
      student_id: 'ST014',
      timestamp: '2026-12-21T10:00:00+05:30',
      action_details: {
        session_id: 'S005',
        previous_start: '2026-12-29T16:30:00+05:30',
        new_start: '2026-12-28T17:30:00+05:30'
      }
    });
  });

  test('rejects unknown session_id with not_found and logs nothing', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S999', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'not_found', message: expect.any(String) }
    });
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects unauthorized caller attempting to reschedule another student session with forbidden', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects past session S006 even though its status is still scheduled', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P002',
        role: 'parent',
        args: { session_id: 'S006', new_datetime: '2026-12-28T15:00:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects completed session S010', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST003',
        role: 'teen',
        args: { session_id: 'S010', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects cancelled future session S009', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P005',
        role: 'parent',
        args: { session_id: 'S009', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects session S007 within 12-hour notice period (1.5h away from meta.now)', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P008',
        role: 'parent',
        args: { session_id: 'S007', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects new_datetime less than 12 hours from meta.now', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-21T18:00:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('enforces monthly reschedule limit of 3 per student per month (F017)', async () => {
    const r1 = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P004',
      role: 'parent',
      args: { session_id: 'S003', new_datetime: '2026-12-22T17:00:00+05:30' }
    });
    const r2 = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P004',
      role: 'parent',
      args: { session_id: 'S004', new_datetime: '2026-12-25T17:00:00+05:30' }
    });
    const r3 = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P004',
      role: 'parent',
      args: { session_id: 'S036', new_datetime: '2026-12-27T17:00:00+05:30' }
    });
    const r4 = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P004',
      role: 'parent',
      args: { session_id: 'S036', new_datetime: '2026-12-28T17:00:00+05:30' }
    });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(200);
    expect(r4.status).toBe(400);
    expect(r4.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(3);
  });

  test('rejects rescheduling into winter break (30 Dec – 3 Jan IST per F016), including UTC timestamps crossing IST midnight', async () => {
    const istRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-31T17:00:00+05:30' }
      });
    // 2026-12-29T19:00:00Z == 2026-12-30T00:30:00+05:30 (winter break in IST)
    const utcCrossRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-29T19:00:00Z' }
      });

    expect(istRes.status).toBe(400);
    expect(istRes.body.error.code).toBe('invalid_request');
    expect(utcCrossRes.status).toBe(400);
    expect(utcCrossRes.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('supports valid UTC and non-IST (-05:00) explicit timezone offsets and assigned coach rescheduling', async () => {
    const utcRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'C02',
        role: 'coach',
        args: { session_id: 'S005', new_datetime: '2026-12-28T12:00:00Z' }
      });
    // 2026-12-28T08:00:00-05:00 == 2026-12-28T18:30:00+05:30
    const offsetRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-28T08:00:00-05:00' }
      });

    expect(utcRes.status).toBe(200);
    expect(utcRes.body.data.session.start).toBe('2026-12-28T12:00:00Z');
    expect(offsetRes.status).toBe(200);
    expect(offsetRes.body.data.session.start).toBe('2026-12-28T08:00:00-05:00');
    expect(readLogLines()).toHaveLength(2);
  });

  test('rejects conflict with same student another session (S005 overlapping S067)', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-26T18:15:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects conflict with assigned mentor another upcoming session without leaking other student ID', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T18:00:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(res.body.error.message).not.toContain('ST007');
    expect(res.body.error.message).not.toContain('Rohan');
    expect(readLogLines()).toHaveLength(0);
  });

  test('returns needs_clarification for ambiguous or timezone-less new_datetime', async () => {
    const rel = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: 'next Thursday at 5pm' }
      });
    const noTz = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-28T17:30:00' }
      });

    expect(rel.status).toBe(422);
    expect(rel.body.error.code).toBe('needs_clarification');
    expect(noTz.status).toBe(422);
    expect(noTz.body.error.code).toBe('needs_clarification');
    expect(readLogLines()).toHaveLength(0);
  });

  test('returns invalid_request for malformed or impossible calendar datetime', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-02-30T17:30:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('failed reschedule leaves original session time unchanged', async () => {
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-31T17:00:00+05:30' }
      });

    const listRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', status: 'upcoming' } });
    const s001 = listRes.body.data.sessions.find((s) => s.session_id === 'S001');
    expect(s001.start).toBe('2026-12-22T18:00:00+05:30');
  });

  test('serializes concurrent conflicting reschedules so only one succeeds', async () => {
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P004',
          role: 'parent',
          args: { session_id: 'S003', new_datetime: '2026-12-27T17:00:00+05:30' }
        }),
      request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P004',
          role: 'parent',
          args: { session_id: 'S004', new_datetime: '2026-12-27T17:15:00+05:30' }
        })
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);
    expect(readLogLines()).toHaveLength(1);
  });

  test('sequential workflow: moving S016 earlier than S001 re-orders list_sessions chronologically and logs sequential actions', async () => {
    const before = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST001', status: 'upcoming' } });
    expect(before.body.data.sessions.map((s) => s.session_id)).toEqual(['S001', 'S016']);

    const moved = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S016', new_datetime: '2026-12-21T23:00:00+05:30' }
      });
    expect(moved.status).toBe(200);

    const after = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST001', status: 'upcoming' } });
    expect(after.body.data.sessions.map((s) => s.session_id)).toEqual(['S016', 'S001']);

    const esc = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', reason: 'schedule_note', summary: 'Moved S016 earlier.' }
      });
    expect(esc.status).toBe(200);

    const fb = await request(app)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { student_id: 'ST001', text: 'Appreciated quick reschedule!' }
      });
    expect(fb.status).toBe(200);

    const logs = readLogLines();
    expect(logs.map((l) => l.action_id)).toEqual(['ACT-0001', 'ACT-0002', 'ACT-0003']);
    expect(logs.map((l) => l.action_type)).toEqual([
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback'
    ]);
  });

  test('enforces cross-student mentor interval overlaps across timezones while permitting adjacent slots, cancelled slots, and shared-coach different-mentor slots', async () => {
    // S040 is ST007 with M05 at 2026-12-29T18:00:00+05:30 (12:30:00Z) for 45 min (ends 18:45)
    const exactUtcConflict = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T12:30:00Z' }
      });
    const headOverlap = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T17:30:00+05:30' }
      });
    const tailOverlap = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T18:30:00+05:30' }
      });

    for (const conflictRes of [exactUtcConflict, headOverlap, tailOverlap]) {
      expect(conflictRes.status).toBe(400);
      expect(conflictRes.body.error.code).toBe('invalid_request');
      expect(conflictRes.body.error.message).not.toContain('ST007');
      expect(conflictRes.body.error.message).not.toContain('S040');
    }

    // Cancelled S009 (M05 at 2026-12-23T18:00:00+05:30) does NOT block M05 for S005
    const cancelledSlot = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-23T18:00:00+05:30' }
      });
    expect(cancelledSlot.status).toBe(200);

    // Adjacent right after S040 ends (18:45+05:30) is allowed for M05
    const adjacentAfter = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T18:45:00+05:30' }
      });
    expect(adjacentAfter.status).toBe(200);

    // Shared coach C02 does NOT block different mentors: ST009 (C02) has S048 (M03) at 2026-12-24T16:00,
    // so ST014 (also C02) with M05 CAN move S005 to 2026-12-24T16:00:00+05:30
    const sharedCoachDifferentMentor = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-24T16:00:00+05:30' }
      });
    expect(sharedCoachDifferentMentor.status).toBe(200);
  });
});

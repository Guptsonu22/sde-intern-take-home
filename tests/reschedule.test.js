const fs = require('fs');
const request = require('supertest');
const { createApp } = require('../src/app');
const { ACTION_LOG_PATH } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

function readLogLines() {
  const raw = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim();
  return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
}

describe('Tool 6: reschedule_session', () => {
  let app;

  beforeEach(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  afterAll(async () => {
    await request(app).post('/reset');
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
    expect(res.body.error.code).toBe('not_found');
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
    // ST006 has S003, S004, S036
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

  test('supports valid UTC timestamp rescheduling and assigned coach rescheduling', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'C02',
        role: 'coach',
        args: { session_id: 'S005', new_datetime: '2026-12-28T12:00:00Z' }
      });

    expect(res.status).toBe(200);
    expect(res.body.data.session.start).toBe('2026-12-28T12:00:00Z');
    expect(readLogLines()).toHaveLength(1);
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
    // S005 has mentor M05; M05 already has S040 (ST007) at 2026-12-29T18:00:00+05:30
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
});

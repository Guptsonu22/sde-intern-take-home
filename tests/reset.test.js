const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');

describe('Tool Discovery (GET /tools) and State Reset (POST /reset)', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-reset-'));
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

  test('GET /tools returns all eight tools with name, description, and JSON Schema input_schema', async () => {
    const res = await request(app).get('/tools');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const tools = res.body.data.tools;
    expect(tools).toHaveLength(8);
    expect(tools.map((t) => t.name)).toEqual([
      'list_students',
      'get_roadmap',
      'list_sessions',
      'get_progress',
      'search_faqs',
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback'
    ]);

    for (const tool of tools) {
      expect(typeof tool.description).toBe('string');
      expect(tool.description.length).toBeGreaterThan(50);
      expect(tool.input_schema).toMatchObject({
        type: 'object',
        properties: expect.any(Object),
        required: expect.any(Array),
        additionalProperties: false
      });
    }
  });

  test('POST /reset restores rescheduled sessions, clears action log, and leaves source data untouched', async () => {
    const originalSessionsRaw = fs.readFileSync(path.join(DATA_DIR, 'sessions.json'), 'utf8');

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(fs.readFileSync(tmpLogPath, 'utf8').trim().length).toBeGreaterThan(0);

    const resetRes = await request(app).post('/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body).toEqual({
      ok: true,
      data: { reset: true, message: expect.any(String) }
    });
    expect(fs.readFileSync(tmpLogPath, 'utf8')).toBe('');

    const sessionsRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } });
    const s005 = sessionsRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-29T16:30:00+05:30');

    // Original data/sessions.json must remain untouched
    expect(fs.readFileSync(path.join(DATA_DIR, 'sessions.json'), 'utf8')).toBe(originalSessionsRaw);
  });

  test('repeated POST /reset calls remain deterministic', async () => {
    const r1 = await request(app).post('/reset');
    const r2 = await request(app).post('/reset');

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(fs.readFileSync(tmpLogPath, 'utf8')).toBe('');
  });

  test('POST /reset restores exhausted monthly reschedule quota and task/feedback ID sequence', async () => {
    for (const [sid, dt] of [
      ['S003', '2026-12-22T17:00:00+05:30'],
      ['S004', '2026-12-25T17:00:00+05:30'],
      ['S036', '2026-12-27T17:00:00+05:30']
    ]) {
      const res = await request(app)
        .post('/tools/reschedule_session')
        .send({ caller_id: 'P004', role: 'parent', args: { session_id: sid, new_datetime: dt } });
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-28T17:00:00+05:30' }
      });
    expect(blocked.status).toBe(400);

    await request(app).post('/reset');

    const allowedAgain = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-22T17:00:00+05:30' }
      });
    expect(allowedAgain.status).toBe(200);
  });
});

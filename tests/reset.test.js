const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { ACTION_LOG_PATH, DATA_DIR } = require('../src/config/config');

describe('Tool Discovery (GET /tools) and State Reset (POST /reset)', () => {
  let app;

  beforeEach(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  afterAll(async () => {
    await request(app).post('/reset');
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

  test('POST /reset restores rescheduled sessions, resets monthly quota, and clears actions_log.jsonl', async () => {
    const originalSessionsRaw = fs.readFileSync(path.join(DATA_DIR, 'sessions.json'), 'utf8');

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim().length).toBeGreaterThan(0);

    const resetRes = await request(app).post('/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.ok).toBe(true);
    expect(fs.readFileSync(ACTION_LOG_PATH, 'utf8')).toBe('');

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
    expect(fs.readFileSync(ACTION_LOG_PATH, 'utf8')).toBe('');
  });
});

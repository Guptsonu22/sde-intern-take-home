const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 3: list_sessions', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response for ST001 upcoming', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'list_sessions');
    const res = await request(app).post('/tools/list_sessions').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);
  });

  test('calculates UTC session S007 (2026-12-21T06:00:00Z = 11:30 IST) as upcoming against meta.now (10:00 IST)', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST007', role: 'teen', args: { student_id: 'ST007', status: 'upcoming' } });

    expect(res.status).toBe(200);
    const ids = res.body.data.sessions.map((s) => s.session_id);
    expect(ids).toEqual(['S007', 'S040']);
  });

  test('calculates UTC session S008 (2026-12-20T12:30:00Z) as past', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', status: 'past' } });

    expect(res.status).toBe(200);
    const ids = res.body.data.sessions.map((s) => s.session_id);
    expect(ids).toContain('S008');
  });

  test('treats stale scheduled past session S006 as past without altering its status field', async () => {
    const pastRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST002', role: 'teen', args: { student_id: 'ST002', status: 'past' } });
    const upcomingRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST002', role: 'teen', args: { student_id: 'ST002', status: 'upcoming' } });

    const s006 = pastRes.body.data.sessions.find((s) => s.session_id === 'S006');
    expect(s006).toBeDefined();
    expect(s006.status).toBe('scheduled');
    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S020']);
  });

  test('excludes cancelled future session S009 from upcoming filter, but includes it when status is omitted', async () => {
    const upcomingRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST004', role: 'teen', args: { student_id: 'ST004', status: 'upcoming' } });
    const allRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST004', role: 'teen', args: { student_id: 'ST004' } });

    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S028']);
    const s009 = allRes.body.data.sessions.find((s) => s.session_id === 'S009');
    expect(s009).toBeDefined();
    expect(s009.status).toBe('cancelled');
  });

  test('deduplicates duplicate S057 record for ST012 and sorts chronologically', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P012', role: 'parent', args: { student_id: 'ST012' } });

    expect(res.status).toBe(200);
    const ids = res.body.data.sessions.map((s) => s.session_id);
    expect(ids).toEqual(['S058', 'S059', 'S057', 'S060']);
  });

  test('hides internal_note from teen and parent, and exposes it only to assigned coach', async () => {
    const teenRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST008', role: 'teen', args: { student_id: 'ST008', status: 'past' } });
    const parentRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P006', role: 'parent', args: { student_id: 'ST008', status: 'past' } });
    const coachRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST008', status: 'past' } });

    const teenS012 = teenRes.body.data.sessions.find((s) => s.session_id === 'S012');
    const parentS012 = parentRes.body.data.sessions.find((s) => s.session_id === 'S012');
    const coachS012 = coachRes.body.data.sessions.find((s) => s.session_id === 'S012');

    expect(teenS012).not.toHaveProperty('internal_note');
    expect(parentS012).not.toHaveProperty('internal_note');
    expect(coachS012.internal_note).toContain('parents have been arguing');
  });

  test('handles null summary_for_family and internal_note on S011 cleanly without exposing mentor_id', async () => {
    const parentRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P009', role: 'parent', args: { student_id: 'ST009', status: 'past' } });
    const coachRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST009', status: 'past' } });

    const parentS011 = parentRes.body.data.sessions.find((s) => s.session_id === 'S011');
    const coachS011 = coachRes.body.data.sessions.find((s) => s.session_id === 'S011');

    expect(parentS011.summary).toBeNull();
    expect(parentS011).not.toHaveProperty('mentor_id');
    expect(parentS011).not.toHaveProperty('internal_note');
    expect(coachS011.internal_note).toBeNull();
  });

  test('rejects invalid status filter with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', status: 'completed' } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('excludes future cancelled session S009 from both upcoming and past filters while coach still sees S006 original status', async () => {
    const pastSt004 = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P005', role: 'parent', args: { student_id: 'ST004', status: 'past' } });
    const coachSt002 = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST002', status: 'past' } });

    expect(pastSt004.body.data.sessions.some((s) => s.session_id === 'S009')).toBe(false);
    const s006Coach = coachSt002.body.data.sessions.find((s) => s.session_id === 'S006');
    expect(s006Coach.status).toBe('scheduled');
    expect(s006Coach.internal_note).toContain('status not updated in sheet');
  });

  describe('Isolated meta.now exact timestamp and status boundary checks', () => {
    let tmpRoot;
    let isolatedApp;

    afterAll(async () => {
      if (tmpRoot) {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
      const cleanApp = createApp();
      await request(cleanApp).post('/reset');
    });

    test('partitions start === meta.now (UTC and IST) as upcoming, start < meta.now as past, and past cancelled in past/all only', async () => {
      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-sess-boundary-'));
      const tmpDataDir = path.join(tmpRoot, 'data');
      const tmpLogPath = path.join(tmpRoot, 'actions_log.jsonl');
      fs.cpSync(DATA_DIR, tmpDataDir, { recursive: true });
      fs.writeFileSync(tmpLogPath, '', 'utf8');

      const sessionsPath = path.join(tmpDataDir, 'sessions.json');
      const sessions = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
      sessions.push(
        {
          session_id: 'S901',
          student_id: 'ST015',
          mentor_id: 'M01',
          mentor_name: 'Karan Oberoi',
          type: 'mentor_1on1',
          start: '2026-12-21T04:30:00Z',
          duration_min: 45,
          status: 'scheduled',
          internal_note: '',
          summary_for_family: ''
        },
        {
          session_id: 'S902',
          student_id: 'ST015',
          mentor_id: 'M01',
          mentor_name: 'Karan Oberoi',
          type: 'mentor_1on1',
          start: '2026-12-21T04:29:59Z',
          duration_min: 45,
          status: 'cancelled',
          internal_note: '',
          summary_for_family: ''
        }
      );
      fs.writeFileSync(sessionsPath, JSON.stringify(sessions, null, 2));

      isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });

      const upcomingRes = await request(isolatedApp)
        .post('/tools/list_sessions')
        .send({ caller_id: 'ST015', role: 'teen', args: { student_id: 'ST015', status: 'upcoming' } });
      const pastRes = await request(isolatedApp)
        .post('/tools/list_sessions')
        .send({ caller_id: 'ST015', role: 'teen', args: { student_id: 'ST015', status: 'past' } });

      expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S901', 'S068']);
      expect(pastRes.body.data.sessions.map((s) => s.session_id)).toContain('S902');
      expect(pastRes.body.data.sessions.map((s) => s.session_id)).not.toContain('S901');
    });
  });
});

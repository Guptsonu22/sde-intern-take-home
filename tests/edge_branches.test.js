const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');

describe('Phase 2 & 7: Edge Branches, Boundary Conditions, and Dataset Resilience', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-edge-'));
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

  test('get_progress rejects invalid "to" date and sorts same-day entries deterministically by log_id', async () => {
    const badTo = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', to: '2026-02-29' } });
    expect(badTo.status).toBe(400);
    expect(badTo.body.error.code).toBe('invalid_request');

    // Inject duplicate log_id and same-day tie on isolated temp copy
    const progPath = path.join(tmpDataDir, 'progress_logs.json');
    const logs = JSON.parse(fs.readFileSync(progPath, 'utf8'));
    logs.push({
      log_id: 'L001',
      student_id: 'ST001',
      date: '2026-10-30',
      text: 'Duplicate L001 should be ignored',
      logged_by: 'C01'
    });
    logs.push({
      log_id: 'L000',
      student_id: 'ST001',
      date: '2026-10-30',
      text: 'Earlier ID on same date',
      logged_by: 'C01'
    });
    fs.writeFileSync(progPath, JSON.stringify(logs, null, 2), 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    const res = await request(isolatedApp)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', from: '2026-10-30', to: '2026-10-30' } });

    expect(res.status).toBe(200);
    expect(res.body.data.entries.map((e) => e.log_id)).toEqual(['L000', 'L001']);
  });

  test('get_roadmap preserves empty goals or empty milestones arrays cleanly on isolated dataset', async () => {
    const rmPath = path.join(tmpDataDir, 'roadmaps.json');
    const roadmaps = JSON.parse(fs.readFileSync(rmPath, 'utf8'));
    const st002 = roadmaps.find((r) => r.student_id === 'ST002');
    st002.goals = [{ goal_id: 'ST002-G1', title: 'Empty Goal', milestones: [] }];
    fs.writeFileSync(rmPath, JSON.stringify(roadmaps, null, 2), 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    const res = await request(isolatedApp)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST002', role: 'teen', args: { student_id: 'ST002' } });

    expect(res.status).toBe(200);
    expect(res.body.data.goals).toEqual([{ goal_id: 'ST002-G1', title: 'Empty Goal', milestones: [] }]);
  });

  test('list_sessions tie-breaks identical start timestamps by session_id and ignores invalid dataset dates', async () => {
    const sessPath = path.join(tmpDataDir, 'sessions.json');
    const sessions = JSON.parse(fs.readFileSync(sessPath, 'utf8'));
    sessions.push({
      session_id: 'S000',
      student_id: 'ST001',
      mentor_id: 'M02',
      mentor_name: 'Sneha Pillai',
      type: 'mentor_1on1',
      start: '2026-12-22T18:00:00+05:30',
      duration_min: 45,
      status: 'scheduled',
      internal_note: '',
      summary_for_family: ''
    });
    sessions.push({
      session_id: 'S998',
      student_id: 'ST001',
      mentor_id: 'M02',
      mentor_name: 'Sneha Pillai',
      type: 'mentor_1on1',
      start: 'invalid-date',
      duration_min: 45,
      status: 'scheduled',
      internal_note: '',
      summary_for_family: ''
    });
    fs.writeFileSync(sessPath, JSON.stringify(sessions, null, 2), 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    const res = await request(isolatedApp)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', status: 'upcoming' } });

    expect(res.status).toBe(200);
    expect(res.body.data.sessions.map((s) => s.session_id)).toEqual(['S000', 'S001', 'S016']);
  });

  test('reschedule_session rejects paused student ST013 even if an upcoming scheduled session exists', async () => {
    const sessPath = path.join(tmpDataDir, 'sessions.json');
    const sessions = JSON.parse(fs.readFileSync(sessPath, 'utf8'));
    sessions.push({
      session_id: 'S099',
      student_id: 'ST013',
      mentor_id: 'M01',
      mentor_name: 'Karan Oberoi',
      type: 'mentor_1on1',
      start: '2026-12-25T16:00:00+05:30',
      duration_min: 45,
      status: 'scheduled',
      internal_note: '',
      summary_for_family: ''
    });
    fs.writeFileSync(sessPath, JSON.stringify(sessions, null, 2), 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    const res = await request(isolatedApp)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P013',
        role: 'parent',
        args: { session_id: 'S099', new_datetime: '2026-12-28T16:00:00+05:30' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('reschedule_session enforces winter break via negative (-05:00) and UTC boundary crossings and ignores prior-month log counts', async () => {
    // Seed 3 reschedules for ST014 in November 2026 (2026-11) — must NOT block December 2026 (2026-12) quota
    const novLogs = [1, 2, 3].map((i) =>
      JSON.stringify({
        action_id: `ACT-000${i}`,
        action_type: 'reschedule_session',
        caller_id: 'P014',
        role: 'parent',
        student_id: 'ST014',
        timestamp: '2026-11-15T10:00:00+05:30',
        action_details: { session_id: 'S005', previous_start: '2026-11-20T16:00:00+05:30', new_start: '2026-12-29T16:30:00+05:30' }
      })
    );
    fs.writeFileSync(tmpLogPath, `${novLogs.join('\n')}\n`, 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });

    // 2026-12-29T13:30:00-05:00 == 2026-12-30T00:00:00+05:30 (winter break start in IST) -> rejected
    const negBreak = await request(isolatedApp)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-29T13:30:00-05:00' }
      });
    expect(negBreak.status).toBe(400);

    // 2027-01-03T18:29:00Z == 2027-01-03T23:59:00+05:30 (still Jan 3 winter break in IST) -> rejected
    const utcLastMinBreak = await request(isolatedApp)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2027-01-03T18:29:00Z' }
      });
    expect(utcLastMinBreak.status).toBe(400);

    // 2027-01-03T18:30:00Z == 2027-01-04T00:00:00+05:30 (first instant after winter break in IST) -> allowed (Nov logs don't count!)
    const afterBreak = await request(isolatedApp)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2027-01-03T18:30:00Z' }
      });
    expect(afterBreak.status).toBe(200);
  });

  test('search_faqs handles punctuation-only, stop-word-only, uppercase/punctuation, and -ies plural queries cleanly', async () => {
    const punct = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: '??? !!!' } });
    const stopWords = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'what is the' } });
    const ies = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'UNIVERSITIES APPLICATIONS?!' } });

    expect(punct.status).toBe(200);
    expect(punct.body.data.results).toEqual([]);
    expect(stopWords.status).toBe(200);
    expect(stopWords.body.data.results).toEqual([]);
    expect(ies.status).toBe(200);
    expect(ies.body.data.results[0].faq_id).toBe('F024');
  });

  test('escalate_to_coach and log_feedback accept long 2000-char valid inputs and enforce maxLength bounds', async () => {
    const longText = 'A'.repeat(2000);
    const tooLong = 'A'.repeat(5001);

    const okEsc = await request(app)
      .post('/tools/escalate_to_coach')
      .send({ caller_id: 'P009', role: 'parent', args: { student_id: 'ST009', reason: 'concern', summary: longText } });
    const okFb = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: longText } });
    const badFb = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: tooLong } });

    expect(okEsc.status).toBe(200);
    expect(okFb.status).toBe(200);
    expect(badFb.status).toBe(400);
    expect(badFb.body.error.code).toBe('invalid_request');
  });

  test('middleware rejects oversized (>1mb) JSON payloads and nested prototype keys in arrays', async () => {
    const bigPayload = JSON.stringify({
      caller_id: 'ST010',
      role: 'teen',
      args: { student_id: 'ST010', text: 'X'.repeat(1100000) }
    });
    const bigRes = await request(app)
      .post('/tools/log_feedback')
      .set('Content-Type', 'application/json')
      .send(bigPayload);
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.error.code).toBe('invalid_request');

    const nestedProto = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send('{"caller_id":"ST001","role":"teen","args":{"nested":[{"__proto__":{"x":1}}]}}');
    expect(nestedProto.status).toBe(400);
    expect(nestedProto.body.error.code).toBe('invalid_request');
  });
});

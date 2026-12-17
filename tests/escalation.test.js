const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 7: escalate_to_coach', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  function readLogLines() {
    const raw = fs.readFileSync(tmpLogPath, 'utf8').trim();
    return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  }

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-esc-'));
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

  test('matches sample_calls.json expected response and writes action log', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'escalate_to_coach');
    const res = await request(app).post('/tools/escalate_to_coach').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);

    const logs = readLogLines();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action_type: 'escalate_to_coach',
      caller_id: 'P009',
      role: 'parent',
      student_id: 'ST009',
      timestamp: '2026-12-21T10:00:00+05:30',
      action_details: {
        task_id: 'T-0001',
        coach_id: 'C02',
        reason: 'mentor_change',
        summary: sample.request.args.summary
      }
    });
  });

  test('rejects unauthorized escalation for another student with forbidden and logs nothing', async () => {
    const res = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Want to change mentor.' }
      });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'forbidden', message: expect.any(String) }
    });
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects empty reason or summary with invalid_request', async () => {
    const noReason = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { student_id: 'ST001', reason: '  ', summary: 'Valid summary.' }
      });
    const noSummary = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { student_id: 'ST001', reason: 'schedule_issue', summary: '' }
      });

    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('invalid_request');
    expect(noSummary.status).toBe(400);
    expect(noSummary.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('refuses escalation without inventing a coach when isolated dataset student has missing coach_id', async () => {
    const studentsPath = path.join(tmpDataDir, 'students.json');
    const studentsCopy = JSON.parse(fs.readFileSync(studentsPath, 'utf8'));
    const st009 = studentsCopy.find((s) => s.student_id === 'ST009');
    st009.coach_id = null;
    fs.writeFileSync(studentsPath, JSON.stringify(studentsCopy, null, 2), 'utf8');

    const isolatedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });
    const res = await request(isolatedApp)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'support', summary: 'Need coach assistance.' }
      });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'not_found', message: expect.any(String) }
    });
    expect(readLogLines()).toHaveLength(0);
  });
});

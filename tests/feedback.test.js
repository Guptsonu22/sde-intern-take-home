const fs = require('fs');
const request = require('supertest');
const { createApp } = require('../src/app');
const { ACTION_LOG_PATH } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

function readLogLines() {
  const raw = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim();
  return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
}

describe('Tool 8: log_feedback', () => {
  let app;

  beforeEach(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  afterAll(async () => {
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response and preserves feedback text verbatim in log', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'log_feedback');
    const res = await request(app).post('/tools/log_feedback').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);

    const logs = readLogLines();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action_type: 'log_feedback',
      caller_id: 'ST010',
      role: 'teen',
      student_id: 'ST010',
      timestamp: '2026-12-21T10:00:00+05:30',
      action_details: {
        feedback_id: 'FB-0001',
        text: sample.request.args.text
      }
    });
  });

  test('preserves special characters, quotes, and leading/trailing formatting inside non-empty text', async () => {
    const specialText = '  Loved the "AI & Ethics" session — 10/10! 😊  ';
    const res = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'P003', role: 'parent', args: { student_id: 'ST003', text: specialText } });

    expect(res.status).toBe(200);
    const logs = readLogLines();
    expect(logs[0].action_details.text).toBe(specialText);
  });

  test('rejects empty or whitespace-only feedback text with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: '   \n\t  ' } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects unauthorized feedback for another student', async () => {
    const res = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST010', text: 'Feedback' } });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects unknown student_id with forbidden without leaking existence', async () => {
    const res = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST999', text: 'Feedback' } });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(readLogLines()).toHaveLength(0);
  });
});

const fs = require('fs');
const request = require('supertest');
const { createApp } = require('../src/app');
const { ACTION_LOG_PATH } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

function readLogLines() {
  const raw = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim();
  return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
}

describe('Tool 7: escalate_to_coach', () => {
  let app;

  beforeEach(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  afterAll(async () => {
    await request(app).post('/reset');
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
    expect(res.body.error.code).toBe('forbidden');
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

  test('refuses escalation without inventing a coach if assigned coach is missing or invalid', async () => {
    const { dataService } = require('../src/services/dataService');
    const originalGetStudent = dataService.getStudent.bind(dataService);
    const spy = jest.spyOn(dataService, 'getStudent').mockImplementation((id) => {
      const student = originalGetStudent(id);
      if (student && id === 'ST009') {
        return { ...student, coach_id: null };
      }
      return student;
    });

    const res = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'support', summary: 'Need coach assistance.' }
      });

    spy.mockRestore();

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
    expect(readLogLines()).toHaveLength(0);
  });
});

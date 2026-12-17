const request = require('supertest');
const { createApp } = require('../src/app');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 2: get_roadmap', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response for ST001', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'get_roadmap');
    const res = await request(app).post('/tools/get_roadmap').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);
  });

  test('returns not_found when authorized caller requests ST015 who has no roadmap yet', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C03', role: 'coach', args: { student_id: 'ST015' } });

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('not_found');
  });

  test('returns forbidden (not not_found) when unauthorized caller requests ST015', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST015' } });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('returns paused student ST013 roadmap to assigned coach C03', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C03', role: 'coach', args: { student_id: 'ST013' } });

    expect(res.status).toBe(200);
    expect(res.body.data.student_id).toBe('ST013');
    expect(res.body.data.goals.length).toBeGreaterThan(0);
  });

  test('rejects missing student_id with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: {} });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });
});

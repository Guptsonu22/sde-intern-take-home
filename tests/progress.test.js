const request = require('supertest');
const { createApp } = require('../src/app');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 4: get_progress', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response for ST012', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'get_progress');
    const res = await request(app).post('/tools/get_progress').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);
  });

  test('normalizes DD/MM/YYYY dates (L006 = 17/12/2026) and sorts chronologically for ST002', async () => {
    const res = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P002', role: 'parent', args: { student_id: 'ST002' } });

    expect(res.status).toBe(200);
    expect(res.body.data.entries.map((e) => e.date)).toEqual([
      '2026-11-16',
      '2026-11-22',
      '2026-12-07',
      '2026-12-17',
      '2026-12-18'
    ]);
    expect(res.body.data.entries[3].log_id).toBe('L006');
  });

  test('includes lowercase student_id record L010 (st003) and sorts chronologically', async () => {
    const res = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003' } });

    expect(res.status).toBe(200);
    const l010 = res.body.data.entries.find((e) => e.log_id === 'L010');
    expect(l010).toBeDefined();
    expect(l010.student_id).toBe('ST003');
    expect(res.body.data.entries.map((e) => e.date)).toEqual([
      '2026-11-02',
      '2026-11-06',
      '2026-11-07',
      '2026-11-26'
    ]);
  });

  test('handles inclusive from and to boundaries (including DD/MM/YYYY L023)', async () => {
    const res = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { student_id: 'ST006', from: '2026-11-14', to: '2026-12-07' }
      });

    expect(res.status).toBe(200);
    expect(res.body.data.entries.map((e) => e.log_id)).toEqual(['L022', 'L023']);
  });

  test('returns empty entries array for ST015 who has no progress logs yet', async () => {
    const res = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P015', role: 'parent', args: { student_id: 'ST015' } });

    expect(res.status).toBe(200);
    expect(res.body.data.entries).toEqual([]);
  });

  test('supports single-day inclusive boundary (from === to) and single-sided from/to bounds', async () => {
    const sameDay = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P012',
        role: 'parent',
        args: { student_id: 'ST012', from: '2026-12-05', to: '2026-12-05' }
      });
    const fromOnly = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P012',
        role: 'parent',
        args: { student_id: 'ST012', from: '2026-12-10' }
      });
    const toOnly = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P012',
        role: 'parent',
        args: { student_id: 'ST012', to: '2026-12-05' }
      });

    expect(sameDay.status).toBe(200);
    expect(sameDay.body.data.entries.map((e) => e.log_id)).toEqual(['L046']);
    expect(fromOnly.body.data.entries.map((e) => e.log_id)).toEqual(['L047', 'L048']);
    expect(toOnly.body.data.entries.map((e) => e.log_id)).toEqual(['L045', 'L046']);
  });

  test('accepts DD/MM/YYYY filter arguments consistently with dataset date format', async () => {
    const res = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P002',
        role: 'parent',
        args: { student_id: 'ST002', from: '17/12/2026', to: '18/12/2026' }
      });

    expect(res.status).toBe(200);
    expect(res.body.data.entries.map((e) => e.log_id)).toEqual(['L006', 'L057']);
  });

  test('rejects invalid date formats and reversed date ranges (from > to)', async () => {
    const badFormat = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', from: '2026-02-30' } });
    const badRange = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { student_id: 'ST001', from: '2026-12-20', to: '2026-11-01' }
      });

    expect(badFormat.status).toBe(400);
    expect(badFormat.body.error.code).toBe('invalid_request');
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.code).toBe('invalid_request');
  });
});

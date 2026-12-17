const request = require('supertest');
const { createApp } = require('../src/app');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 1: list_students', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response for P001', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'list_students');
    const res = await request(app).post('/tools/list_students').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sample.response);
  });

  test('case-insensitive and whitespace-normalized search finds both Aaravs for coach C02', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C02', role: 'coach', args: { name: '  AaRaV  ' } });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual(['ST003', 'ST011']);
    expect(res.body.data.students[1].name).toBe('aarav khanna');
  });

  test('search for Aarav by coach C01 returns empty list because both Aaravs are assigned to C02', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C01', role: 'coach', args: { name: 'Aarav' } });

    expect(res.status).toBe(200);
    expect(res.body.data.students).toEqual([]);
  });

  test('parent P004 can filter between multiple children by name', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: { name: 'anaya' } });

    expect(res.status).toBe(200);
    expect(res.body.data.students).toHaveLength(1);
    expect(res.body.data.students[0].student_id).toBe('ST006');
  });

  test('does not expose phone numbers or parent_ids in student summary', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'ST008', role: 'teen', args: {} });

    expect(res.status).toBe(200);
    const student = res.body.data.students[0];
    expect(student).not.toHaveProperty('phone');
    expect(student).not.toHaveProperty('parent_ids');
    expect(student).not.toHaveProperty('joined_on');
  });

  test('handles whitespace-only name as unfiltered and non-matching name as empty list', async () => {
    const blankRes = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: { name: '   ' } });
    const missRes = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: { name: 'Nonexistent Student' } });

    expect(blankRes.status).toBe(200);
    expect(blankRes.body.data.students.map((s) => s.student_id)).toEqual(['ST005', 'ST006']);
    expect(missRes.status).toBe(200);
    expect(missRes.body.data.students).toEqual([]);
  });

  test('rejects non-string name argument with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C01', role: 'coach', args: { name: 123 } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });
});

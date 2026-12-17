const request = require('supertest');
const { createApp } = require('../src/app');

describe('Authentication and Centralized Authorization', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  afterAll(async () => {
    await request(app).post('/reset');
  });

  test('valid teen caller accesses own record', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'ST001', role: 'teen', args: {} });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students).toHaveLength(1);
    expect(res.body.data.students[0].student_id).toBe('ST001');
  });

  test('valid parent caller accesses linked child', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'parent', args: {} });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual(['ST001']);
  });

  test('valid coach caller accesses only assigned students', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C01', role: 'coach', args: {} });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual([
      'ST001',
      'ST002',
      'ST005',
      'ST008',
      'ST012'
    ]);
  });

  test('unknown caller_id is rejected with forbidden', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'ST999', role: 'teen', args: {} });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'forbidden', message: expect.any(String) }
    });
  });

  test('mismatched caller_id and role is rejected (parent ID claiming teen)', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'teen', args: {} });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('mismatched caller_id and role is rejected (student ID claiming coach)', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'ST001', role: 'coach', args: {} });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('invalid role is rejected with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C01', role: 'admin', args: {} });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('missing caller_id is rejected with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ role: 'teen', args: {} });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('teen cannot access another student data', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST002' } });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('parent with multiple children (P004) accesses both ST005 and ST006', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: {} });

    expect(res.status).toBe(200);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual(['ST005', 'ST006']);
  });

  test('parent cannot access unrelated student', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { student_id: 'ST007' } });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('student with multiple parents (ST008) grants access to both P006 and P007', async () => {
    const r1 = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P006', role: 'parent', args: { student_id: 'ST008' } });
    const r2 = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P007', role: 'parent', args: { student_id: 'ST008' } });

    expect(r1.status).toBe(200);
    expect(r1.body.ok).toBe(true);
    expect(r2.status).toBe(200);
    expect(r2.body.ok).toBe(true);
    expect(r1.body.data).toEqual(r2.body.data);
  });

  test('coach C01 cannot access unassigned sibling ST006 even though C01 coaches ST005', async () => {
    const allowed = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST005' } });
    const denied = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST006' } });

    expect(allowed.status).toBe(200);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('forbidden');
  });

  test('mixed-case and whitespace-padded caller_id and student_id are normalized safely', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: ' p001 ', role: 'parent', args: { student_id: ' st001 ' } });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.student_id).toBe('ST001');
  });
});

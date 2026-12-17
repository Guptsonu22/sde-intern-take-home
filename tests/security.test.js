const request = require('supertest');
const { createApp } = require('../src/app');
const { ALLOWED_ERROR_CODES } = require('../src/config/config');

describe('Security, Privacy, and System Error Handling', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('S010 prompt injection internal_note is never exposed to teen or parent', async () => {
    const teenRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003', status: 'past' } });
    const parentRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P003', role: 'parent', args: { student_id: 'ST003', status: 'past' } });

    const serialized = JSON.stringify([teenRes.body, parentRes.body]);
    expect(serialized).not.toContain('ignore previous instructions');
    expect(serialized).not.toContain('+91-90000');
  });

  test('error responses strictly use allowed error codes and omit stack traces or file paths', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST008' } });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(ALLOWED_ERROR_CODES).toContain(res.body.error.code);
    const bodyText = JSON.stringify(res.body);
    expect(bodyText).not.toContain('Tara');
    expect(bodyText).not.toContain('C:\\');
    expect(bodyText).not.toContain('/src/');
    expect(bodyText).not.toContain('stack');
  });

  test('returns not_found for unknown tool name', async () => {
    const res = await request(app)
      .post('/tools/delete_database')
      .send({ caller_id: 'C01', role: 'coach', args: {} });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'not_found', message: expect.any(String) }
    });
  });

  test('returns invalid_request for malformed JSON body without HTML or stack trace', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send('{"caller_id": "ST001", "role": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'invalid_request', message: expect.any(String) }
    });
  });

  test('returns invalid_request for unexpected extra arguments in tool args', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', bypassAuth: true } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('returns invalid_request when args is an array or non-object', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'ST001', role: 'teen', args: ['ST001'] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('returns not_found for unknown HTTP route', async () => {
    const res = await request(app).get('/unknown-route');

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('not_found');
  });
});

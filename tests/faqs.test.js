const request = require('supertest');
const { createApp } = require('../src/app');
const sampleCalls = require('../data/sample_calls.json');

describe('Tool 5: search_faqs', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
    await request(app).post('/reset');
  });

  test('matches sample_calls.json expected response for mentor session duration', async () => {
    const sample = sampleCalls.find((c) => c.tool === 'search_faqs');
    const res = await request(app).post('/tools/search_faqs').send(sample.request);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.results[0]).toEqual(sample.response.data.results[0]);
  });

  test('prefers newer reschedule policy F017 (2026-09-01) and excludes superseded F002', async () => {
    const res = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'how do I reschedule a session' } });

    expect(res.status).toBe(200);
    expect(res.body.data.results[0].faq_id).toBe('F017');
    expect(res.body.data.results.some((r) => r.faq_id === 'F002')).toBe(false);
  });

  test('prefers newer refund policy F018 (2026-07-15) and excludes superseded F003', async () => {
    const res = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'what is the refund policy' } });

    expect(res.status).toBe(200);
    expect(res.body.data.results[0].faq_id).toBe('F018');
    expect(res.body.data.results.some((r) => r.faq_id === 'F003')).toBe(false);
  });

  test('hides internal FAQs (F020, F021) from teen and parent, but allows coach to view them', async () => {
    const teenRes = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'retention discount' } });
    const parentRes = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'escalation SLA' } });
    const coachRes1 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'C01', role: 'coach', args: { query: 'retention discount' } });
    const coachRes2 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'C01', role: 'coach', args: { query: 'escalation SLA' } });

    expect(teenRes.body.data.results).toEqual([]);
    expect(parentRes.body.data.results).toEqual([]);
    expect(coachRes1.body.data.results[0].faq_id).toBe('F020');
    expect(coachRes2.body.data.results[0].faq_id).toBe('F021');
  });

  test('returns empty results honestly when query is not supported by FAQs', async () => {
    const q1 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'scholarship policy' } });
    const q2 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'how long is a football match' } });

    expect(q1.status).toBe(200);
    expect(q1.body.data.results).toEqual([]);
    expect(q2.status).toBe(200);
    expect(q2.body.data.results).toEqual([]);
  });

  test('handles US/UK spelling variations (program vs programme)', async () => {
    const res = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'pause the program' } });

    expect(res.status).toBe(200);
    expect(res.body.data.results[0].faq_id).toBe('F011');
  });

  test('ranks F001 first for "what is alcovia" and F004 first for "how long are coach check ins"', async () => {
    const r1 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'what is alcovia' } });
    const r2 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'how long are coach check ins' } });
    const r3 = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'can I bring a friend to mentor session' } });

    expect(r1.body.data.results[0].faq_id).toBe('F001');
    expect(r2.body.data.results[0].faq_id).toBe('F004');
    expect(r3.body.data.results).toEqual([]);
  });

  test('matches payment/UPI and workshop queries without false positives on unsupported topics', async () => {
    const payRes = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'can I pay by UPI' } });
    const wsRes = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'when do workshops happen' } });
    const coachSwitch = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: 'can I switch my coach' } });

    expect(payRes.body.data.results[0].faq_id).toBe('F014');
    expect(wsRes.body.data.results[0].faq_id).toBe('F009');
    expect(coachSwitch.body.data.results).toEqual([]);
  });

  test('rejects empty query with invalid_request', async () => {
    const res = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST001', role: 'teen', args: { query: '   ' } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });
});

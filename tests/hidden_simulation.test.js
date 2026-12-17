const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');

describe('Phase A & B: Unseen Hidden-Evaluation Simulation & Sequences', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  function readLogs() {
    const raw = fs.readFileSync(tmpLogPath, 'utf8').trim();
    return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  }

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-eval-'));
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

  test('list_students preserves exact assigned rosters for C02 and C03 and multi-child parent P004 order', async () => {
    const c02 = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C02', role: 'coach', args: {} });
    const c03 = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C03', role: 'coach', args: {} });
    const p004 = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: { name: 'Sethi' } });

    expect(c02.body.data.students.map((s) => s.student_id)).toEqual([
      'ST003',
      'ST006',
      'ST009',
      'ST011',
      'ST014'
    ]);
    expect(c03.body.data.students.map((s) => s.student_id)).toEqual([
      'ST004',
      'ST007',
      'ST010',
      'ST013',
      'ST015'
    ]);
    expect(p004.body.data.students.map((s) => s.student_id)).toEqual(['ST005', 'ST006']);
  });

  test('get_progress interprets DD/MM/YYYY as Indian day-first dates (L042 = Nov 9, L023 = Dec 7) and sorts accurately', async () => {
    const st011 = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P011', role: 'parent', args: { student_id: 'ST011' } });
    const st006 = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST006' } });

    expect(st011.status).toBe(200);
    expect(st011.body.data.entries.map((e) => [e.log_id, e.date])).toEqual([
      ['L044', '2026-10-28'],
      ['L042', '2026-11-09'],
      ['L041', '2026-11-17'],
      ['L043', '2026-11-28']
    ]);
    expect(st006.status).toBe(200);
    expect(st006.body.data.entries.map((e) => [e.log_id, e.date])).toEqual([
      ['L021', '2026-11-05'],
      ['L024', '2026-11-07'],
      ['L022', '2026-11-14'],
      ['L023', '2026-12-07']
    ]);
  });

  test('paused student ST013 has empty upcoming sessions and chronological past sessions', async () => {
    const upcoming = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P013', role: 'parent', args: { student_id: 'ST013', status: 'upcoming' } });
    const past = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P013', role: 'parent', args: { student_id: 'ST013', status: 'past' } });

    expect(upcoming.status).toBe(200);
    expect(upcoming.body.data.sessions).toEqual([]);
    expect(past.status).toBe(200);
    expect(past.body.data.sessions.map((s) => s.session_id)).toEqual(['S062', 'S061', 'S063']);
  });

  test('sequence: freeing S005 slot on Dec 29 allows moving S067 into that freed slot; reset restores both', async () => {
    // Move S005 from 2026-12-29T16:30+05:30 to 2027-01-04T17:00+05:30 (first post-break day)
    const step1 = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2027-01-04T17:00:00+05:30' }
      });
    expect(step1.status).toBe(200);

    // Now move ST014's other session S067 into S005's previously occupied Dec 29 16:30 slot
    const step2 = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S067', new_datetime: '2026-12-29T16:30:00+05:30' }
      });
    expect(step2.status).toBe(200);

    const checkList = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST014', status: 'upcoming' } });
    expect(checkList.body.data.sessions.map((s) => s.session_id)).toEqual(['S067', 'S005']);
    expect(readLogs()).toHaveLength(2);

    await request(app).post('/reset');
    const afterReset = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST014', status: 'upcoming' } });
    expect(afterReset.body.data.sessions.map((s) => s.session_id)).toEqual(['S067', 'S005']);
    expect(afterReset.body.data.sessions.map((s) => s.start)).toEqual([
      '2026-12-26T18:00:00+05:30',
      '2026-12-29T16:30:00+05:30'
    ]);
    expect(readLogs()).toHaveLength(0);
  });

  test('sequence: S068 can be moved OUT of winter break (2027-01-03) to Jan 4, but cannot be moved back IN', async () => {
    const moveOut = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P015',
        role: 'parent',
        args: { session_id: 'S068', new_datetime: '2027-01-04T18:30:00+05:30' }
      });
    expect(moveOut.status).toBe(200);

    const moveBackIn = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P015',
        role: 'parent',
        args: { session_id: 'S068', new_datetime: '2027-01-03T18:30:00+05:30' }
      });
    expect(moveBackIn.status).toBe(400);
    expect(moveBackIn.body.error.code).toBe('invalid_request');
    expect(readLogs()).toHaveLength(1);
  });

  test('sequence: failed reschedule on cancelled S009 followed by valid reschedule on S028 logs only S028', async () => {
    const failCancelled = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P005',
        role: 'parent',
        args: { session_id: 'S009', new_datetime: '2026-12-28T18:00:00+05:30' }
      });
    expect(failCancelled.status).toBe(400);
    expect(failCancelled.body.error.code).toBe('invalid_request');

    const okScheduled = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P005',
        role: 'parent',
        args: { session_id: 'S028', new_datetime: '2026-12-28T18:00:00+05:30' }
      });
    expect(okScheduled.status).toBe(200);

    const logs = readLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].action_details.session_id).toBe('S028');
  });

  test('ST002 roadmap vs progress discrepancy (ST002-G1-M2 done vs L057 pending) is preserved honestly without fabrication', async () => {
    const roadmap = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P002', role: 'parent', args: { student_id: 'ST002' } });
    const progress = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P002', role: 'parent', args: { student_id: 'ST002', from: '2026-12-18' } });

    const milestone = roadmap.body.data.goals[0].milestones.find(
      (m) => m.milestone_id === 'ST002-G1-M2'
    );
    expect(milestone.status).toBe('done');
    expect(progress.body.data.entries[0].log_id).toBe('L057');
    expect(progress.body.data.entries[0].text).toContain('still pending');
  });
});

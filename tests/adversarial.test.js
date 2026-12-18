const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');
const students = require('../data/students.json');
const parents = require('../data/parents.json');
const coaches = require('../data/coaches.json');
const actionLogger = require('../src/services/actionLogger');

describe('Adversarial Security, Boundary, and Hidden-Test Simulation', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;

  function readLogLines() {
    const raw = fs.readFileSync(tmpLogPath, 'utf8').trim();
    return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  }

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-adv-'));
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

  test('exhaustive RBAC matrix across all 15 teens, 15 parents, and 3 coaches (495 combinations)', async () => {
    // 1. All 15 teens x 15 target students
    for (const caller of students) {
      for (const target of students) {
        const expectedAllowed = caller.student_id === target.student_id;
        const res = await request(app)
          .post('/tools/list_sessions')
          .send({
            caller_id: caller.student_id,
            role: 'teen',
            args: { student_id: target.student_id }
          });

        if (expectedAllowed) {
          expect(res.status).toBe(200);
          expect(res.body.ok).toBe(true);
        } else {
          expect(res.status).toBe(403);
          expect(res.body).toEqual({
            ok: false,
            error: { code: 'forbidden', message: 'Access denied for the requested student.' }
          });
        }
      }
    }

    // 2. All 15 parents x 15 target students
    for (const parent of parents) {
      for (const target of students) {
        const expectedAllowed = parent.student_ids.includes(target.student_id);
        const res = await request(app)
          .post('/tools/get_progress')
          .send({
            caller_id: parent.parent_id,
            role: 'parent',
            args: { student_id: target.student_id }
          });

        if (expectedAllowed) {
          expect(res.status).toBe(200);
          expect(res.body.ok).toBe(true);
        } else {
          expect(res.status).toBe(403);
          expect(res.body).toEqual({
            ok: false,
            error: { code: 'forbidden', message: 'Access denied for the requested student.' }
          });
        }
      }
    }

    // 3. All 3 coaches x 15 target students
    for (const coach of coaches) {
      for (const target of students) {
        const expectedAllowed = coach.student_ids.includes(target.student_id);
        const res = await request(app)
          .post('/tools/get_roadmap')
          .send({
            caller_id: coach.coach_id,
            role: 'coach',
            args: { student_id: target.student_id }
          });

        if (expectedAllowed) {
          if (target.student_id === 'ST015') {
            expect(res.status).toBe(404);
            expect(res.body.error.code).toBe('not_found');
          } else {
            expect(res.status).toBe(200);
            expect(res.body.ok).toBe(true);
          }
        } else {
          expect(res.status).toBe(403);
          expect(res.body).toEqual({
            ok: false,
            error: { code: 'forbidden', message: 'Access denied for the requested student.' }
          });
        }
      }
    }
  }, 20000);

  test('unauthorized caller sending ambiguous datetime for another student session gets forbidden, not needs_clarification', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: 'tomorrow 5pm' }
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('coach C01 cannot reschedule sibling ST006 session S003 (assigned to C02)', async () => {
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'C01',
        role: 'coach',
        args: { session_id: 'S003', new_datetime: '2026-12-28T17:30:00+05:30' }
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(readLogLines()).toHaveLength(0);
  });

  test('reschedule_session enforces exact 12-hour notice boundary and rejects 11h59m', async () => {
    // meta.now is 2026-12-21T10:00:00+05:30; 11h59m later is 21:59, 12h00m later is 22:00
    const tooSoon = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-21T21:59:00+05:30' }
      });
    const exact12h = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-21T22:00:00+05:30' }
      });

    expect(tooSoon.status).toBe(400);
    expect(tooSoon.body.error.code).toBe('invalid_request');
    expect(exact12h.status).toBe(200);
  });

  test('reschedule_session allows adjacent non-overlapping slot and blocks 1-minute overlap', async () => {
    // S016 for ST001 is at 2027-01-05T17:30:00+05:30 (45m). S001 is 45m.
    const oneMinOverlap = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2027-01-05T16:46:00+05:30' }
      });
    const adjacent = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2027-01-05T16:45:00+05:30' }
      });

    expect(oneMinOverlap.status).toBe(400);
    expect(oneMinOverlap.body.error.code).toBe('invalid_request');
    expect(adjacent.status).toBe(200);
  });

  test('reschedule_session rejects rescheduling to exact same instant expressed in UTC', async () => {
    // S005 is 2026-12-29T16:30:00+05:30 == 2026-12-29T11:00:00Z
    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST014',
        role: 'teen',
        args: { session_id: 'S005', new_datetime: '2026-12-29T11:00:00Z' }
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(readLogLines()).toHaveLength(0);
  });

  test('reschedule_session classifies full-month, IST-suffix, time-with-seconds, and microsecond ISO formats properly', async () => {
    for (const ambiguous of ['December 28 at 5pm', '2026-12-28T17:30:00IST', '17:30:00', 'noon']) {
      const res = await request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'ST001',
          role: 'teen',
          args: { session_id: 'S001', new_datetime: ambiguous }
        });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('needs_clarification');
    }

    const micro = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-28T17:30:00.123456+05:30' }
      });
    expect(micro.status).toBe(200);
  });

  test('replays actions_log.jsonl across server re-initialization (simulated restart without reset)', async () => {
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }
      });
    await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'schedule', summary: 'Need evening slots.' }
      });

    // Re-create app with the same isolated paths without calling /reset
    const restartedApp = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });

    const listRes = await request(restartedApp)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } });
    const s005 = listRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-28T17:30:00+05:30');

    const esc2 = await request(restartedApp)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'follow_up', summary: 'Second task.' }
      });
    expect(esc2.status).toBe(200);
    expect(esc2.body.data.task.task_id).toBe('T-0002');
  });

  test('failed disk append rolls back cleanly without advancing action/task counters or mutating memory', async () => {
    const spy = jest.spyOn(fs.promises, 'appendFile').mockRejectedValueOnce(new Error('Disk full'));

    const res = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Test failure rollback' }
      });

    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      ok: false,
      error: { code: 'invalid_request', message: 'Unable to process request.' }
    });
    expect(actionLogger.peekNextTaskId()).toBe('T-0001');
    expect(readLogLines()).toHaveLength(0);
  });

  test('rejects role spoofing, non-string caller_id, uppercase role, and non-JSON Content-Type cleanly', async () => {
    const numericId = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 1, role: 'teen', args: {} });
    const upperRole = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'PARENT', args: {} });
    const plainText = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'text/plain')
      .send('caller_id=ST001');

    expect(numericId.status).toBe(400);
    expect(numericId.body.error.code).toBe('invalid_request');
    expect(upperRole.status).toBe(400);
    expect(upperRole.body.error.code).toBe('invalid_request');
    expect(plainText.status).toBe(400);
    expect(plainText.body.error.code).toBe('invalid_request');
  });
});

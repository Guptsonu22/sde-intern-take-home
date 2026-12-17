const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/config');
const clockService = require('./clockService');
const actionLogger = require('./actionLogger');

function readJsonFile(dataDir, filename) {
  const fullPath = path.join(dataDir, filename);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return JSON.parse(raw);
}

function normalizeId(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

class DataService {
  constructor() {
    this.dataDir = DATA_DIR;
    this.initialized = false;
    this.mutationQueue = Promise.resolve();
    this.students = [];
    this.parents = [];
    this.coaches = [];
    this.roadmaps = [];
    this.sessions = [];
    this.progressLogs = [];
    this.faqs = [];

    this.studentsById = new Map();
    this.parentsById = new Map();
    this.coachesById = new Map();
    this.roadmapsByStudentId = new Map();
    this.sessionsById = new Map();
  }

  /**
   * Loads immutable JSON snapshots from data/ into memory and replays actions_log.jsonl.
   * Original files under data/ are never modified.
   */
  initialize(options = {}) {
    this.dataDir = options.dataDir || DATA_DIR;
    actionLogger.setLogPath(options.actionLogPath || undefined);
    this._loadFreshSnapshots();

    const persistedActions = actionLogger.loadFromDisk();
    for (const action of persistedActions) {
      if (
        action.action_type === 'reschedule_session' &&
        action.action_details &&
        action.action_details.session_id &&
        action.action_details.new_start
      ) {
        const session = this.sessionsById.get(normalizeId(action.action_details.session_id));
        if (session) {
          session.start = action.action_details.new_start;
        }
      }
    }

    this.initialized = true;
  }

  _ensureInitialized() {
    if (!this.initialized) {
      this.initialize();
    }
  }

  _loadFreshSnapshots() {
    const meta = readJsonFile(this.dataDir, 'meta.json');
    clockService.loadFromMeta(meta);

    this.students = readJsonFile(this.dataDir, 'students.json');
    this.parents = readJsonFile(this.dataDir, 'parents.json');
    this.coaches = readJsonFile(this.dataDir, 'coaches.json');
    this.roadmaps = readJsonFile(this.dataDir, 'roadmaps.json');
    const rawSessions = readJsonFile(this.dataDir, 'sessions.json');
    const rawProgressLogs = readJsonFile(this.dataDir, 'progress_logs.json');
    this.faqs = readJsonFile(this.dataDir, 'faqs.json');

    // Deduplicate sessions by normalized session_id (e.g. duplicate S057 in sessions.json)
    this.sessions = [];
    this.sessionsById = new Map();
    for (const session of rawSessions) {
      const sid = normalizeId(session.session_id);
      if (!sid || this.sessionsById.has(sid)) {
        continue;
      }
      const copy = deepClone(session);
      this.sessions.push(copy);
      this.sessionsById.set(sid, copy);
    }

    // Deduplicate progress logs by normalized log_id while preserving first occurrence
    this.progressLogs = [];
    const seenLogIds = new Set();
    for (const entry of rawProgressLogs) {
      const lid = normalizeId(entry.log_id);
      if (!lid || seenLogIds.has(lid)) {
        continue;
      }
      seenLogIds.add(lid);
      this.progressLogs.push(deepClone(entry));
    }

    this.studentsById = new Map();
    for (const s of this.students) {
      const sid = normalizeId(s.student_id);
      if (sid && !this.studentsById.has(sid)) {
        this.studentsById.set(sid, deepClone(s));
      }
    }
    this.parentsById = new Map();
    for (const p of this.parents) {
      const pid = normalizeId(p.parent_id);
      if (pid && !this.parentsById.has(pid)) {
        this.parentsById.set(pid, deepClone(p));
      }
    }
    this.coachesById = new Map();
    for (const c of this.coaches) {
      const cid = normalizeId(c.coach_id);
      if (cid && !this.coachesById.has(cid)) {
        this.coachesById.set(cid, deepClone(c));
      }
    }
    this.roadmapsByStudentId = new Map();
    for (const r of this.roadmaps) {
      const sid = normalizeId(r.student_id);
      if (sid && !this.roadmapsByStudentId.has(sid)) {
        this.roadmapsByStudentId.set(sid, deepClone(r));
      }
    }
  }

  /**
   * Serializes mutating operations (reschedules, escalations, feedback, resets)
   * to prevent race conditions and concurrent conflicting updates.
   */
  async withMutationLock(fn) {
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    const prev = this.mutationQueue;
    this.mutationQueue = next;
    await prev;
    try {
      this._ensureInitialized();
      return await fn();
    } finally {
      release();
    }
  }

  async reset() {
    return this.withMutationLock(async () => {
      await actionLogger.clear();
      this._loadFreshSnapshots();
      this.initialized = true;
    });
  }

  getStudent(studentId) {
    this._ensureInitialized();
    const record = this.studentsById.get(normalizeId(studentId));
    return record ? deepClone(record) : null;
  }

  getAllStudents() {
    this._ensureInitialized();
    return Array.from(this.studentsById.values()).map(deepClone);
  }

  getParent(parentId) {
    this._ensureInitialized();
    const record = this.parentsById.get(normalizeId(parentId));
    return record ? deepClone(record) : null;
  }

  getCoach(coachId) {
    this._ensureInitialized();
    const record = this.coachesById.get(normalizeId(coachId));
    return record ? deepClone(record) : null;
  }

  getRoadmap(studentId) {
    this._ensureInitialized();
    const record = this.roadmapsByStudentId.get(normalizeId(studentId));
    return record ? deepClone(record) : null;
  }

  getSession(sessionId) {
    this._ensureInitialized();
    const record = this.sessionsById.get(normalizeId(sessionId));
    return record ? deepClone(record) : null;
  }

  getAllSessions() {
    this._ensureInitialized();
    return this.sessions.map(deepClone);
  }

  getSessionsForStudent(studentId) {
    this._ensureInitialized();
    const targetId = normalizeId(studentId);
    return this.sessions
      .filter((s) => normalizeId(s.student_id) === targetId)
      .map(deepClone);
  }

  /**
   * Updates a session's start timestamp in memory (only called inside withMutationLock
   * after full validation and action log persistence).
   */
  updateSessionStart(sessionId, newStart) {
    this._ensureInitialized();
    const record = this.sessionsById.get(normalizeId(sessionId));
    if (!record) {
      return null;
    }
    record.start = newStart;
    return deepClone(record);
  }

  getProgressLogsForStudent(studentId) {
    this._ensureInitialized();
    const targetId = normalizeId(studentId);
    return this.progressLogs
      .filter((entry) => normalizeId(entry.student_id) === targetId)
      .map(deepClone);
  }

  getAllFaqs() {
    this._ensureInitialized();
    return this.faqs.map(deepClone);
  }
}

module.exports = {
  dataService: new DataService(),
  normalizeId
};

const fs = require('fs');
const { ACTION_LOG_PATH } = require('../config/config');
const { toIstParts, parseIsoTimestampMs } = require('../utils/dateUtils');

class ActionLogger {
  constructor() {
    this.logPath = ACTION_LOG_PATH;
    this.entries = [];
    this.actionSeq = 0;
    this.taskSeq = 0;
    this.feedbackSeq = 0;
  }

  setLogPath(logPath) {
    this.logPath = logPath || ACTION_LOG_PATH;
  }

  getLogPath() {
    return this.logPath;
  }

  _extractSeq(id, prefix) {
    if (typeof id !== 'string' || !id.startsWith(prefix)) {
      return 0;
    }
    const num = Number(id.slice(prefix.length));
    return Number.isInteger(num) && num > 0 ? num : 0;
  }

  /**
   * Loads existing entries from actions_log.jsonl if present.
   */
  loadFromDisk() {
    this.entries = [];
    this.actionSeq = 0;
    this.taskSeq = 0;
    this.feedbackSeq = 0;

    if (!fs.existsSync(this.logPath)) {
      fs.writeFileSync(this.logPath, '', 'utf8');
      return [];
    }

    const raw = fs.readFileSync(this.logPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
    for (const line of lines) {
      const parsed = JSON.parse(line);
      this.entries.push(parsed);
      this.actionSeq = Math.max(this.actionSeq, this._extractSeq(parsed.action_id, 'ACT-'));
      if (parsed.action_details && parsed.action_details.task_id) {
        this.taskSeq = Math.max(this.taskSeq, this._extractSeq(parsed.action_details.task_id, 'T-'));
      }
      if (parsed.action_details && parsed.action_details.feedback_id) {
        this.feedbackSeq = Math.max(
          this.feedbackSeq,
          this._extractSeq(parsed.action_details.feedback_id, 'FB-')
        );
      }
    }
    return this.entries;
  }

  peekNextTaskId() {
    return `T-${String(this.taskSeq + 1).padStart(4, '0')}`;
  }

  peekNextFeedbackId() {
    return `FB-${String(this.feedbackSeq + 1).padStart(4, '0')}`;
  }

  /**
   * Appends one validated action record as a single JSON line.
   * Only commits in-memory state and sequence counters after disk write succeeds.
   * Must be called inside dataService.withMutationLock.
   */
  async appendAction({ actionType, callerId, role, studentId, timestamp, actionDetails }) {
    const nextActionSeq = this.actionSeq + 1;
    const entry = {
      action_id: `ACT-${String(nextActionSeq).padStart(4, '0')}`,
      action_type: actionType,
      caller_id: callerId,
      role,
      student_id: studentId,
      timestamp,
      action_details: actionDetails
    };

    const line = `${JSON.stringify(entry)}\n`;
    await fs.promises.appendFile(this.logPath, line, 'utf8');

    this.actionSeq = nextActionSeq;
    if (actionDetails && actionDetails.task_id) {
      this.taskSeq = Math.max(this.taskSeq, this._extractSeq(actionDetails.task_id, 'T-'));
    }
    if (actionDetails && actionDetails.feedback_id) {
      this.feedbackSeq = Math.max(
        this.feedbackSeq,
        this._extractSeq(actionDetails.feedback_id, 'FB-')
      );
    }
    this.entries.push(entry);
    return entry;
  }

  /**
   * Counts successful reschedules for a student in a given IST calendar month ('YYYY-MM').
   */
  getMonthlyRescheduleCount(studentId, istYearMonth) {
    return this.entries.filter((entry) => {
      if (entry.action_type !== 'reschedule_session' || entry.student_id !== studentId) {
        return false;
      }
      const tsMs = parseIsoTimestampMs(entry.timestamp);
      if (tsMs === null) {
        return false;
      }
      return toIstParts(tsMs).yearMonth === istYearMonth;
    }).length;
  }

  getEntries() {
    return this.entries.map((e) => ({ ...e, action_details: { ...e.action_details } }));
  }

  async clear() {
    await fs.promises.writeFile(this.logPath, '', 'utf8');
    this.entries = [];
    this.actionSeq = 0;
    this.taskSeq = 0;
    this.feedbackSeq = 0;
  }
}

module.exports = new ActionLogger();

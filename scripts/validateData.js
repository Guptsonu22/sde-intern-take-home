const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../src/config/config');
const { normalizeCalendarDate, parseIsoTimestampMs } = require('../src/utils/dateUtils');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

function main() {
  const files = [
    'students.json',
    'parents.json',
    'coaches.json',
    'roadmaps.json',
    'sessions.json',
    'progress_logs.json',
    'faqs.json',
    'meta.json',
    'sample_calls.json'
  ];

  const loaded = {};
  for (const file of files) {
    loaded[file] = readJson(file);
  }

  const nowMs = parseIsoTimestampMs(loaded['meta.json'].now);
  if (nowMs === null) {
    throw new Error('meta.json has invalid "now" timestamp.');
  }

  const seenSessionIds = new Set();
  let duplicateSessions = 0;
  for (const s of loaded['sessions.json']) {
    if (seenSessionIds.has(s.session_id)) {
      duplicateSessions += 1;
    }
    seenSessionIds.add(s.session_id);
    if (parseIsoTimestampMs(s.start) === null) {
      throw new Error(`Invalid session start timestamp on ${s.session_id}: ${s.start}`);
    }
  }

  for (const log of loaded['progress_logs.json']) {
    if (!normalizeCalendarDate(log.date)) {
      throw new Error(`Invalid progress log date on ${log.log_id}: ${log.date}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        now: loaded['meta.json'].now,
        counts: {
          students: loaded['students.json'].length,
          parents: loaded['parents.json'].length,
          coaches: loaded['coaches.json'].length,
          roadmaps: loaded['roadmaps.json'].length,
          sessions_raw: loaded['sessions.json'].length,
          sessions_unique: seenSessionIds.size,
          duplicate_sessions: duplicateSessions,
          progress_logs: loaded['progress_logs.json'].length,
          faqs: loaded['faqs.json'].length,
          sample_calls: loaded['sample_calls.json'].length
        }
      },
      null,
      2
    )
  );
}

main();

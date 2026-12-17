const { parseIsoTimestampMs, toIstParts } = require('../utils/dateUtils');

class ClockService {
  constructor() {
    this.meta = null;
    this.nowMs = null;
  }

  /**
   * Initializes or resets the application clock from meta.json.
   * Never reads the OS clock.
   */
  loadFromMeta(meta) {
    if (!meta || typeof meta.now !== 'string') {
      throw new Error('Invalid meta.json: missing "now" timestamp.');
    }
    const parsedMs = parseIsoTimestampMs(meta.now);
    if (parsedMs === null) {
      throw new Error(`Invalid meta.json "now" timestamp: ${meta.now}`);
    }
    this.meta = { ...meta };
    this.nowMs = parsedMs;
  }

  getNowIso() {
    if (!this.meta) {
      throw new Error('ClockService has not been initialized.');
    }
    return this.meta.now;
  }

  getNowMs() {
    if (this.nowMs === null) {
      throw new Error('ClockService has not been initialized.');
    }
    return this.nowMs;
  }

  getCurrentIstYearMonth() {
    return toIstParts(this.getNowMs()).yearMonth;
  }
}

module.exports = new ClockService();

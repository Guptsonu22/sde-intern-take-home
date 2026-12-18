const fs = require('fs');
const os = require('os');
const path = require('path');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DATA_DIR } = require('../src/config/config');
const sampleCalls = require('../data/sample_calls.json');

describe('GET /tools Discovery, Descriptions, and JSON Schema Validation', () => {
  let tmpRoot;
  let tmpDataDir;
  let tmpLogPath;
  let app;
  let ajv;

  beforeAll(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-tools-'));
    tmpDataDir = path.join(tmpRoot, 'data');
    tmpLogPath = path.join(tmpRoot, 'actions_log.jsonl');
    fs.cpSync(DATA_DIR, tmpDataDir, { recursive: true });
    fs.writeFileSync(tmpLogPath, '', 'utf8');
    app = createApp({ dataDir: tmpDataDir, actionLogPath: tmpLogPath });

    ajv = new Ajv({ allErrors: true, strict: true });
    addFormats(ajv);
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('GET /tools response envelope and all eight tool schemas pass official Ajv JSON Schema validation', async () => {
    const res = await request(app).get('/tools');
    expect(res.status).toBe(200);

    const envelopeSchema = {
      type: 'object',
      required: ['ok', 'data'],
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', const: true },
        data: {
          type: 'object',
          required: ['tools'],
          additionalProperties: false,
          properties: {
            tools: {
              type: 'array',
              minItems: 8,
              maxItems: 8,
              items: {
                type: 'object',
                required: ['name', 'description', 'input_schema'],
                additionalProperties: false,
                properties: {
                  name: { type: 'string', minLength: 1 },
                  description: { type: 'string', minLength: 100 },
                  input_schema: { type: 'object' }
                }
              }
            }
          }
        }
      }
    };

    const validateEnvelope = ajv.compile(envelopeSchema);
    expect(validateEnvelope(res.body)).toBe(true);

    for (const tool of res.body.data.tools) {
      expect(ajv.validateSchema(tool.input_schema)).toBe(true);
      expect(tool.input_schema.type).toBe('object');
      expect(tool.input_schema.additionalProperties).toBe(false);
      expect(Array.isArray(tool.input_schema.required)).toBe(true);

      for (const [paramName, paramSchema] of Object.entries(tool.input_schema.properties)) {
        expect(paramSchema.type).toBe('string');
        expect(typeof paramSchema.description).toBe('string');
        expect(paramSchema.description.length).toBeGreaterThan(10);
        if (!paramSchema.enum) {
          expect(typeof paramSchema.maxLength).toBe('number');
          expect(paramSchema.maxLength).toBeGreaterThan(0);
        }
        if (tool.input_schema.required.includes(paramName)) {
          expect(paramSchema.minLength).toBe(1);
        }
      }
    }
  });

  test('every sample_calls.json argument payload validates against its compiled GET /tools input_schema', async () => {
    const res = await request(app).get('/tools');
    const toolsByName = new Map(res.body.data.tools.map((t) => [t.name, t]));

    for (const sample of sampleCalls) {
      const toolDef = toolsByName.get(sample.tool);
      expect(toolDef).toBeDefined();
      const validateArgs = ajv.compile(toolDef.input_schema);
      expect(validateArgs(sample.request.args)).toBe(true);
    }
  });

  test('compiled input_schemas reject invalid types, missing required fields, extra properties, invalid enums, and non-date-time strings', async () => {
    const res = await request(app).get('/tools');
    const toolsByName = new Map(res.body.data.tools.map((t) => [t.name, t]));

    const vListStudents = ajv.compile(toolsByName.get('list_students').input_schema);
    expect(vListStudents({})).toBe(true);
    expect(vListStudents({ name: 'Aarav' })).toBe(true);
    expect(vListStudents({ name: 123 })).toBe(false);
    expect(vListStudents({ unknown: 'x' })).toBe(false);

    const vGetRoadmap = ajv.compile(toolsByName.get('get_roadmap').input_schema);
    expect(vGetRoadmap({})).toBe(false);
    expect(vGetRoadmap({ student_id: '' })).toBe(false);
    expect(vGetRoadmap({ student_id: 'ST001', extra: 1 })).toBe(false);

    const vListSessions = ajv.compile(toolsByName.get('list_sessions').input_schema);
    expect(vListSessions({ student_id: 'ST001' })).toBe(true);
    expect(vListSessions({ student_id: 'ST001', status: 'upcoming' })).toBe(true);
    expect(vListSessions({ student_id: 'ST001', status: 'past' })).toBe(true);
    expect(vListSessions({ student_id: 'ST001', status: 'cancelled' })).toBe(false);

    const vGetProgress = ajv.compile(toolsByName.get('get_progress').input_schema);
    expect(vGetProgress({ student_id: 'ST012' })).toBe(true);
    expect(vGetProgress({ student_id: 'ST012', from: 2026 })).toBe(false);

    const vSearchFaqs = ajv.compile(toolsByName.get('search_faqs').input_schema);
    expect(vSearchFaqs({ query: '' })).toBe(false);
    expect(vSearchFaqs({})).toBe(false);

    const vReschedule = ajv.compile(toolsByName.get('reschedule_session').input_schema);
    expect(vReschedule({ session_id: 'S005', new_datetime: 'tomorrow' })).toBe(false);
    expect(vReschedule({ session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' })).toBe(true);

    const vEscalate = ajv.compile(toolsByName.get('escalate_to_coach').input_schema);
    expect(vEscalate({ student_id: 'ST009', reason: 'mentor_change' })).toBe(false);

    const vFeedback = ajv.compile(toolsByName.get('log_feedback').input_schema);
    expect(vFeedback({ student_id: 'ST010', text: '' })).toBe(false);
  });

  test('every tool description accurately documents purpose, timing, args, output, permissions, mutability, clarification, and safety boundaries', async () => {
    const res = await request(app).get('/tools');
    const byName = new Map(res.body.data.tools.map((t) => [t.name, t]));

    for (const tool of res.body.data.tools) {
      const desc = tool.description.toLowerCase();
      expect(desc).toContain('purpose:');
      expect(desc).toContain('when to call:');
      expect(desc).toContain('when not to call:');
      expect(desc).toContain('required arguments:');
      expect(desc).toContain('optional arguments:');
      expect(desc).toContain('valid values:');
      expect(desc).toContain('permissions');
      expect(desc).toContain('expected output:');
      expect(desc).toContain('errors:');
      expect(desc).toContain('state change:');
      expect(desc).toContain('clarification:');
    }

    expect(byName.get('list_students').description).toMatch(/accessible|authorized/i);
    expect(byName.get('list_students').description).toMatch(/read-only/i);

    expect(byName.get('get_roadmap').description).toMatch(/forbidden/i);
    expect(byName.get('get_roadmap').description).toMatch(/not_found/i);

    expect(byName.get('list_sessions').description).toMatch(/upcoming.*past/i);
    expect(byName.get('list_sessions').description).toMatch(/meta\.json/i);
    expect(byName.get('list_sessions').description).toMatch(/internal_note/i);

    expect(byName.get('get_progress').description).toMatch(/inclusive/i);
    expect(byName.get('get_progress').description).toMatch(/YYYY-MM-DD/);

    expect(byName.get('search_faqs').description).toMatch(/only supported/i);
    expect(byName.get('search_faqs').description).toMatch(/internal-audience/i);

    const rescheduleDesc = byName.get('reschedule_session').description;
    expect(rescheduleDesc).toMatch(/mutates persistent state/i);
    expect(rescheduleDesc).toMatch(/12 hours/i);
    expect(rescheduleDesc).toMatch(/3 reschedules/i);
    expect(rescheduleDesc).toMatch(/winter break/i);
    expect(rescheduleDesc).toMatch(/needs_clarification/);

    expect(byName.get('escalate_to_coach').description).toMatch(/internal follow-up task|internal task/i);
    expect(byName.get('escalate_to_coach').description).toMatch(/no email.*notification/i);

    expect(byName.get('log_feedback').description).toMatch(/verbatim/i);
    expect(byName.get('log_feedback').description).toMatch(/no email or notification/i);
  });

  test('preserves exact documented GET /tools JSON response envelope { ok: true, data: { tools: [...] } } and all eight tool keys', async () => {
    const res = await request(app).get('/tools');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(Object.keys(res.body).sort()).toEqual(['data', 'ok']);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(false);
    expect(Object.keys(res.body.data)).toEqual(['tools']);
    expect(res.body.data.tools.map((t) => t.name)).toEqual([
      'list_students',
      'get_roadmap',
      'list_sessions',
      'get_progress',
      'search_faqs',
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback'
    ]);
    for (const tool of res.body.data.tools) {
      expect(Object.keys(tool).sort()).toEqual(['description', 'input_schema', 'name']);
    }
  });
});

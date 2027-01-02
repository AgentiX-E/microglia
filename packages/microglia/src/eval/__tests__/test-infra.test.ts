/**
 * The test-infrastructure contract: recorded model responses, OTel span fixtures and the guards
 * that keep them honest.
 *
 * Each fixture is checked twice: once as the tree ships it (does the checked-in file satisfy the
 * contract?), and once through every defect the validator claims to reject, so a validator that
 * stopped discriminating fails here instead of looking clean. The OTel generator is invoked as a
 * real subprocess in `--check` mode, and against a tampered copy of the fixture directory, because
 * "the fixture regenerates byte for byte offline" is a claim about the command a contributor runs.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OTEL_FIXTURE_HOSTS,
  checkOtelTraceRequest,
  type OtlpTraceRequest,
} from '../otel-fixture.js';
import {
  MODEL_RESPONSE_CATEGORIES,
  MODEL_RESPONSE_SCHEMA,
  checkModelResponseFixture,
  type ModelResponseFixture,
} from '../model-response-fixture.js';

const ROOT = process.cwd();
const OTEL_DIR = join(ROOT, 'eval', 'fixtures', 'otel');

const temporary: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'microglia-fixtures-'));
  temporary.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Mutable = Record<string, unknown>;

function readOtel(host: string): Mutable {
  const text = readFileSync(join(OTEL_DIR, `${host}.otlp.json`), 'utf8');
  return JSON.parse(text) as Mutable;
}

function readModel(): Mutable {
  return JSON.parse(readFileSync(join(ROOT, 'eval', 'fixtures', 'model-responses.json'), 'utf8')) as Mutable;
}

function pathGet(root: unknown, keys: readonly (string | number)[]): unknown {
  let cursor: unknown = root;
  for (const key of keys) {
    if (typeof key === 'number') cursor = (cursor as unknown[])[key];
    else cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

function pathSet(root: unknown, keys: readonly (string | number)[], value: unknown): void {
  const parent = pathGet(root, keys.slice(0, -1));
  const last = keys[keys.length - 1] as string | number;
  if (typeof last === 'number') (parent as unknown[])[last] = value;
  else (parent as Record<string, unknown>)[last] = value;
}

function pathDelete(root: unknown, keys: readonly (string | number)[]): void {
  const parent = pathGet(root, keys.slice(0, -1));
  const last = keys[keys.length - 1] as string | number;
  if (typeof last === 'number') (parent as unknown[]).splice(last, 1);
  else delete (parent as Record<string, unknown>)[last];
}

function spansOf(doc: Mutable): Mutable[] {
  return pathGet(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'spans']) as Mutable[];
}

function spanIndex(doc: Mutable, name: string): number {
  return spansOf(doc).findIndex((span) => span.name === name);
}

const SPAN = (doc: Mutable, name: string): (string | number)[] => [
  'resourceSpans',
  0,
  'scopeSpans',
  0,
  'spans',
  spanIndex(doc, name),
];

const models = readModel();
const modelFixture = models as unknown as ModelResponseFixture;
const chatDoc = readOtel('example-chat') as unknown as OtlpTraceRequest;

describe('recorded model responses', () => {
  it('the checked-in fixture satisfies the contract and covers every category', () => {
    expect(checkModelResponseFixture(models)).toEqual([]);
    expect(models.schema).toBe(MODEL_RESPONSE_SCHEMA);
    expect(modelFixture.cases.length).toBeGreaterThanOrEqual(10);
    for (const category of MODEL_RESPONSE_CATEGORIES) {
      const cases = modelFixture.cases.filter((entry) => entry.category === category);
      expect(cases.length, `category ${category} has a recorded case`).toBeGreaterThan(0);
      for (const entry of cases) {
        if (category === 'valid') expect(entry.expect.kind).toBe('accept');
        else expect(entry.expect.kind).toBe('reject');
      }
    }
    const ids = new Set(modelFixture.cases.map((entry) => entry.id));
    expect(ids.size).toBe(modelFixture.cases.length);
  });

  it('the fixture carries no credential shape', () => {
    const text = readFileSync(join(ROOT, 'eval', 'fixtures', 'model-responses.json'), 'utf8');
    expect(text).not.toMatch(/sk-[A-Za-z0-9]{16,}|github_pat_|ghp_[A-Za-z0-9]{20,}/);
    expect(text).not.toMatch(/api[_-]?key/i);
  });

  it('rejects every defect the validator names', () => {
    const cases: [string, (doc: Mutable) => void, string][] = [
      ['not an object', () => undefined, 'fixture: expected an object'],
      ['wrong schema', (doc) => pathSet(doc, ['schema'], 'other/1'), 'fixture.schema'],
      ['cases not an array', (doc) => pathSet(doc, ['cases'], 'nope'), 'fixture.cases: expected a non-empty array'],
      ['empty cases', (doc) => pathSet(doc, ['cases'], []), 'fixture.cases: expected a non-empty array'],
      ['case not an object', (doc) => pathSet(doc, ['cases', 0], 7), 'fixture.cases[0]: expected an object'],
      ['missing id', (doc) => pathSet(doc, ['cases', 0, 'id'], ''), 'fixture.cases[0].id'],
      [
        'duplicate id',
        (doc) => pathSet(doc, ['cases', 1, 'id'], (models.cases as Mutable[])[0]?.id),
        'duplicate case id',
      ],
      ['unknown category', (doc) => pathSet(doc, ['cases', 0, 'category'], 'mystery'), 'fixture.cases[0].category'],
      ['empty response', (doc) => pathSet(doc, ['cases', 0, 'response'], ''), 'fixture.cases[0].response'],
      ['expect not an object', (doc) => pathSet(doc, ['cases', 0, 'expect'], 3), 'fixture.cases[0].expect'],
      [
        'accept on malformed',
        (doc) => pathSet(doc, ['cases', 4, 'expect'], { kind: 'accept' }),
        'category malformed cannot be accepted',
      ],
      [
        'reject on valid',
        (doc) => pathSet(doc, ['cases', 0, 'expect'], { kind: 'reject', reason: 'too-good' }),
        'a valid case cannot be rejected',
      ],
      [
        'reject without reason',
        (doc) => pathSet(doc, ['cases', 4, 'expect'], { kind: 'reject' }),
        'expect.reason: expected a non-empty string',
      ],
      [
        'accept carries a reason',
        (doc) => pathSet(doc, ['cases', 0, 'expect'], { kind: 'accept', reason: 'why-not' }),
        'an accepted case carries no reason',
      ],
      [
        'unknown expectation kind',
        (doc) => pathSet(doc, ['cases', 0, 'expect'], { kind: 'defer' }),
        'expect.kind: expected accept or reject',
      ],
      ['missing category coverage', (doc) => {
        const cases = (doc.cases as Mutable[]).filter((entry) => entry.category === 'valid');
        pathSet(doc, ['cases'], cases);
      }, 'no case covers malformed'],
    ];
    for (const [label, mutate, fragment] of cases) {
      const doc = readModel();
      if (label !== 'not an object') mutate(doc);
      const problems = checkModelResponseFixture(label === 'not an object' ? 'nope' : doc);
      expect(problems.some((problem) => problem.includes(fragment)), `${label}: ${problems.join('; ')}`).toBe(true);
    }
  });
});

describe('OTel span fixtures', () => {
  it('every placeholder host has a valid OTLP export', () => {
    const hosts = OTEL_FIXTURE_HOSTS.map((host) => {
      const doc = readOtel(host);
      expect(checkOtelTraceRequest(doc), host).toEqual([]);
      const attributes = pathGet(doc, ['resourceSpans', 0, 'resource', 'attributes']) as Mutable[];
      const service = attributes.find((entry) => entry.key === 'service.name');
      return (service?.value as Mutable).stringValue;
    });
    expect(hosts).toEqual([...OTEL_FIXTURE_HOSTS]);
    expect(checkOtelTraceRequest(chatDoc)).toEqual([]);
  });

  it('covers the shapes the ingestion layer must handle', () => {
    const chat = readOtel('example-chat');
    const support = readOtel('example-support');
    const ops = readOtel('example-ops');
    expect(spansOf(chat)).toHaveLength(5);
    expect(spansOf(support)).toHaveLength(9);
    expect(spansOf(ops)).toHaveLength(8);

    const refine = spansOf(chat).find((span) => span.name === 'skill.refine');
    expect(refine).toBeDefined();
    expect(spansOf(chat).filter((span) => span.traceId === refine?.traceId)).toHaveLength(1);

    const supportStatuses = spansOf(support).map((span) => (span.status as Mutable).code);
    expect(supportStatuses).toContain(2);
    expect(supportStatuses).toContain(0);
    const recoveredRoot = spansOf(support).find(
      (span) => span.name === 'invoke_agent' && (span.status as Mutable).code === 1,
    );
    expect(recoveredRoot).toBeDefined();
    expect(
      spansOf(support).some((span) => span.traceId === recoveredRoot?.traceId && (span.status as Mutable).code === 2),
    ).toBe(true);

    const depths = new Map<string, number>();
    const byId = new Map<string, Mutable>();
    for (const span of spansOf(ops)) byId.set(String(span.spanId), span);
    for (const span of spansOf(ops)) {
      let depth = 1;
      let parent = span.parentSpanId as string | undefined;
      while (parent !== undefined) {
        depth += 1;
        parent = byId.get(parent)?.parentSpanId as string | undefined;
      }
      depths.set(String(span.name), Math.max(depths.get(String(span.name)) ?? 0, depth));
    }
    expect(depths.get('chat')).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(ops)).toContain('arrayValue');
    expect(JSON.stringify(chat)).toContain('events');
  });

  it('rejects every defect the validator names', () => {
    const at = (doc: Mutable, name: string, field: string): (string | number)[] => [...SPAN(doc, name), field];
    const cases: [string, (doc: Mutable) => void, string][] = [
      ['request not an object', () => undefined, 'request: expected an object'],
      ['resourceSpans missing', (doc) => pathDelete(doc, ['resourceSpans']), 'resourceSpans: expected an array'],
      ['resourceSpans empty', (doc) => pathSet(doc, ['resourceSpans'], []), 'expected at least one entry'],
      ['resource entry not an object', (doc) => pathSet(doc, ['resourceSpans', 0], 42), 'resourceSpans[0]: expected an object'],
      ['resource missing', (doc) => pathDelete(doc, ['resourceSpans', 0, 'resource']), 'resource: expected an object'],
      [
        'resource attributes missing',
        (doc) => pathDelete(doc, ['resourceSpans', 0, 'resource', 'attributes']),
        'resource.attributes: expected an array',
      ],
      [
        'resource attributes empty',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'resource', 'attributes'], []),
        'resource.attributes: expected at least one entry',
      ],
      [
        'service.name missing',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'resource', 'attributes'], [
          { key: 'other', value: { stringValue: 'x' } },
        ]),
        'service.name must be a non-empty string',
      ],
      [
        'service.name empty',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'resource', 'attributes'], [
          { key: 'service.name', value: { stringValue: '' } },
        ]),
        'service.name must be a non-empty string',
      ],
      [
        'duplicate resource attribute',
        (doc) => {
          const attributes = pathGet(doc, ['resourceSpans', 0, 'resource', 'attributes']) as Mutable[];
          pathSet(doc, ['resourceSpans', 0, 'resource', 'attributes'], [...attributes, attributes[0]]);
        },
        'duplicate attribute',
      ],
      ['scopeSpans missing', (doc) => pathDelete(doc, ['resourceSpans', 0, 'scopeSpans']), 'scopeSpans: expected an array'],
      ['scopeSpans empty', (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans'], []), 'expected at least one entry'],
      [
        'scopeSpans entry not an object',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans', 0], 7),
        'scopeSpans[0]: expected an object',
      ],
      ['scope missing', (doc) => pathDelete(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'scope']), '.scope: expected an object'],
      [
        'scope name missing',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'scope'], {}),
        'scope.name: expected a non-empty string',
      ],
      [
        'scope version not a string',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'scope', 'version'], 7),
        'scope.version: expected a non-empty string',
      ],
      [
        'spans missing',
        (doc) => pathDelete(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'spans']),
        '.spans: expected an array',
      ],
      [
        'spans empty',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'spans'], []),
        '.spans: expected at least one entry',
      ],
      [
        'span not an object',
        (doc) => pathSet(doc, ['resourceSpans', 0, 'scopeSpans', 0, 'spans', 0], 5),
        '.spans[0]: expected an object',
      ],
      ['traceId malformed', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'traceId'), 'xyz'), 'traceId: expected 32 lowercase hex'],
      [
        'traceId zero',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'traceId'), '0'.repeat(32)),
        'traceId: expected 32 lowercase hex',
      ],
      ['spanId malformed', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'spanId'), 'zz'), 'spanId: expected 16 lowercase hex'],
      [
        'spanId zero',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'spanId'), '0'.repeat(16)),
        'spanId: expected 16 lowercase hex',
      ],
      [
        'duplicate spanId',
        (doc) => pathSet(doc, at(doc, 'chat', 'spanId'), pathGet(doc, at(doc, 'invoke_agent', 'spanId'))),
        'duplicate span id in trace',
      ],
      [
        'parentSpanId malformed',
        (doc) => pathSet(doc, at(doc, 'chat', 'parentSpanId'), 'short'),
        'parentSpanId: expected 16 lowercase hex',
      ],
      [
        'self parent',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'parentSpanId'), pathGet(doc, at(doc, 'invoke_agent', 'spanId'))),
        'a span cannot parent itself',
      ],
      [
        'orphan parent',
        (doc) => pathSet(doc, at(doc, 'chat', 'parentSpanId'), 'deadbeefdeadbeef'),
        'parent deadbeefdeadbeef is not in trace',
      ],
      ['name empty', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'name'), ''), '.name: expected a non-empty string'],
      ['kind out of range', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'kind'), 6), 'kind: expected an OTLP span kind'],
      ['kind not an integer', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'kind'), 2.5), 'kind: expected an OTLP span kind'],
      ['kind not a number', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'kind'), '2'), 'kind: expected an OTLP span kind'],
      ['start time malformed', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'startTimeUnixNano'), 'soon'), 'startTimeUnixNano'],
      ['end time malformed', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'endTimeUnixNano'), 'later'), 'endTimeUnixNano'],
      [
        'end before start',
        (doc) => {
          const start = pathGet(doc, at(doc, 'invoke_agent', 'startTimeUnixNano'));
          pathSet(doc, at(doc, 'invoke_agent', 'startTimeUnixNano'), pathGet(doc, at(doc, 'invoke_agent', 'endTimeUnixNano')));
          pathSet(doc, at(doc, 'invoke_agent', 'endTimeUnixNano'), start);
        },
        'endTimeUnixNano precedes startTimeUnixNano',
      ],
      ['span attributes not an array', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), 'nope'), '.attributes: expected an array'],
      [
        'span attribute entry not an object',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [7]),
        '.attributes[0]: expected an object',
      ],
      [
        'span attribute key empty',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: '', value: { stringValue: 'x' } }]),
        '.key: expected a non-empty string',
      ],
      [
        'span attribute value not an object',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: 'x' }]),
        '.value: expected an object',
      ],
      [
        'duplicate span attribute',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [
          { key: 'k', value: { stringValue: 'a' } },
          { key: 'k', value: { stringValue: 'b' } },
        ]),
        'duplicate attribute',
      ],
      [
        'unknown AnyValue key',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { bytesValue: 'x' } }]),
        'unknown value key(s) bytesValue',
      ],
      [
        'two AnyValue keys',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [
          { key: 'k', value: { stringValue: 'a', boolValue: true } },
        ]),
        'expected exactly one value key, found 2',
      ],
      [
        'stringValue wrong type',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { stringValue: 7 } }]),
        '.stringValue: expected a string',
      ],
      [
        'boolValue wrong type',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { boolValue: 'yes' } }]),
        '.boolValue: expected a boolean',
      ],
      [
        'intValue not decimal',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { intValue: '1.5' } }]),
        '.intValue: expected a decimal string',
      ],
      [
        'doubleValue wrong type',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { doubleValue: 'wide' } }]),
        '.doubleValue: expected a finite number',
      ],
      [
        'arrayValue not an object',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [{ key: 'k', value: { arrayValue: 7 } }]),
        '.arrayValue: expected an object',
      ],
      [
        'arrayValue element not an object',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [
          { key: 'k', value: { arrayValue: { values: ['x'] } } },
        ]),
        '.arrayValue.values[0]: expected an object',
      ],
      [
        'arrayValue values missing',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [
          { key: 'k', value: { arrayValue: {} } },
        ]),
        '.arrayValue.values: expected an array',
      ],
      [
        'arrayValue element invalid',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'attributes'), [
          { key: 'k', value: { arrayValue: { values: [{ intValue: 3 }] } } },
        ]),
        '.arrayValue.values[0].intValue: expected a decimal string',
      ],
      ['events not an array', (doc) => pathSet(doc, at(doc, 'chat', 'events'), 'nope'), '.events: expected an array'],
      ['event not an object', (doc) => pathSet(doc, at(doc, 'chat', 'events'), [5]), '.events[0]: expected an object'],
      [
        'event time malformed',
        (doc) => pathSet(doc, at(doc, 'chat', 'events'), [{ timeUnixNano: 'now', name: 'x', attributes: [] }]),
        '.events[0].timeUnixNano: expected a nanosecond string',
      ],
      [
        'event name empty',
        (doc) => pathSet(doc, at(doc, 'chat', 'events'), [{ timeUnixNano: '1767225600000000001', name: '', attributes: [] }]),
        '.events[0].name: expected a non-empty string',
      ],
      [
        'event outside interval',
        (doc) => pathSet(doc, at(doc, 'chat', 'events'), [{ timeUnixNano: '1', name: 'x', attributes: [] }]),
        'outside the span interval',
      ],
      [
        'event attributes invalid',
        (doc) => pathSet(doc, at(doc, 'chat', 'events'), [
          { timeUnixNano: '1767225600000000001', name: 'x', attributes: [{ key: 'a', value: { boolValue: 'no' } }] },
        ]),
        '.events[0].attributes[0].value.boolValue: expected a boolean',
      ],
      ['status not an object', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'status'), 5), '.status: expected an object'],
      ['status code out of range', (doc) => pathSet(doc, at(doc, 'invoke_agent', 'status'), { code: 9 }), '.status.code: expected 0, 1 or 2'],
      [
        'status message not a string',
        (doc) => pathSet(doc, at(doc, 'invoke_agent', 'status'), { code: 2, message: 7 }),
        '.status.message: expected a string',
      ],
    ];
    for (const [label, mutate, fragment] of cases) {
      const doc = readOtel('example-chat');
      if (label !== 'request not an object') mutate(doc);
      const problems = checkOtelTraceRequest(label === 'request not an object' ? 'nope' : doc);
      expect(problems.some((problem) => problem.includes(fragment)), `${label}: ${problems.join('; ')}`).toBe(true);
    }
  });

  it('accepts omitted optional fields and valid array values', () => {
    const doc = readOtel('example-chat');
    pathDelete(doc, [...SPAN(doc, 'invoke_agent'), 'attributes']);
    pathDelete(doc, [...SPAN(doc, 'invoke_agent'), 'status']);
    pathDelete(doc, [...SPAN(doc, 'chat'), 'events']);
    expect(checkOtelTraceRequest(doc)).toEqual([]);

    const withArray = readOtel('example-chat');
    pathSet(withArray, [...SPAN(withArray, 'invoke_agent'), 'attributes'], [
      { key: 'tags', value: { arrayValue: { values: [{ stringValue: 'a' }, { boolValue: true }] } } },
    ]);
    expect(checkOtelTraceRequest(withArray)).toEqual([]);
  });
});

describe('the OTel fixture generator', () => {
  const run = (args: string[]) =>
    spawnSync('node', ['scripts/gen-otel-fixtures.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

  it('reports the committed files as current, offline', () => {
    const result = run(['--check']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('3 files, 22 spans match the generated bytes');
    for (const host of OTEL_FIXTURE_HOSTS) {
      const text = readFileSync(join(OTEL_DIR, `${host}.otlp.json`), 'utf8');
      expect(text).not.toMatch(/sk-[A-Za-z0-9]{16,}|github_pat_|ghp_[A-Za-z0-9]{20,}/);
    }
  });

  it('rejects a missing, extra or drifted fixture', () => {
    const dir = tempDir();
    for (const host of OTEL_FIXTURE_HOSTS) copyFileSync(join(OTEL_DIR, `${host}.otlp.json`), join(dir, `${host}.otlp.json`));
    expect(run(['--check', '--dir', dir]).status).toBe(0);

    const drifted = join(dir, 'example-chat.otlp.json');
    writeFileSync(drifted, `${readFileSync(drifted, 'utf8')} `);
    const drift = run(['--check', '--dir', dir]);
    expect(drift.status).toBe(1);
    expect(drift.stderr).toContain('bytes differ from the generated output');

    writeFileSync(join(dir, 'stray.otlp.json'), '{}');
    expect(run(['--check', '--dir', dir]).stderr).toContain('not produced by the generator');
    rmSync(join(dir, 'stray.otlp.json'));
    rmSync(drifted);
    expect(run(['--check', '--dir', dir]).stderr).toContain('missing');
  });

  it('writes the same bytes it checks, and refuses bad usage', () => {
    const dir = tempDir();
    const written = run(['--write', '--dir', dir]);
    expect(written.status, written.stderr).toBe(0);
    expect(written.stdout).toContain('wrote 3 files, 22 spans');
    for (const host of OTEL_FIXTURE_HOSTS) {
      expect(readFileSync(join(dir, `${host}.otlp.json`), 'utf8')).toBe(
        readFileSync(join(OTEL_DIR, `${host}.otlp.json`), 'utf8'),
      );
    }
    expect(run(['--bogus']).status).toBe(2);
    expect(run(['--dir']).stderr).toContain('--dir needs a directory');
    const nested = join(dir, 'nested', 'deeper');
    mkdirSync(nested, { recursive: true });
    expect(run(['--write', '--dir', join(nested, 'out')]).status).toBe(0);
  });
});

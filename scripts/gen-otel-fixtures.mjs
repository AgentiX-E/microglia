#!/usr/bin/env node
/**
 * Record the OTel span fixtures with the official OpenTelemetry SDK, offline and byte for byte.
 *
 * The ingestion layer is tested against spans that an actual SDK produced, not against a
 * hand-written JSON sketch of what a span might look like. This script builds that evidence at
 * development time: it creates real spans with `@opentelemetry/sdk-trace-node`, collects them with
 * `InMemorySpanExporter`, converts the finished `ReadableSpan`s into the OTLP/HTTP JSON body an
 * exporter would POST to `/v1/traces`, and writes one file per placeholder host under
 * `eval/fixtures/otel/`.
 *
 * Three properties make the fixture a test input rather than a screenshot:
 *
 *  1. **Deterministic.** The id generator is a counter, every clock reading is an explicit `Date`,
 *     attribute keys are sorted and spans are sorted by (trace, start, span). Running the generator
 *     twice produces identical bytes; `--check` fails when the committed files differ by even a
 *     whitespace, so a fixture cannot drift from the code that claims to have produced it.
 *  2. **Offline and credential-free.** No exporter leaves the process, no network is touched and no
 *     provider key is read: the SDK writes into an in-memory exporter.
 *  3. **Real shapes.** The fixtures cover multi-span traces, a failed tool call inside an OK trace,
 *     usage reported on both child and root spans, an independent `skill.refine` trace, missing
 *     usage, unset status, events, and attributes of every JSON value type.
 *
 * Usage:
 *   node scripts/gen-otel-fixtures.mjs --write [--dir <dir>]
 *   node scripts/gen-otel-fixtures.mjs --check [--dir <dir>]
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  AlwaysOnSampler,
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-node';
import { resourceFromAttributes } from '@opentelemetry/resources';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DIR = join(ROOT, 'eval', 'fixtures', 'otel');
const SDK_VERSION = '2.12.2';

function anyValueOf(value) {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('attribute must be finite');
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(anyValueOf) } };
  throw new Error(`unsupported attribute value type: ${typeof value}`);
}

function keyValuesOf(attributes) {
  const source = attributes ?? {};
  return Object.keys(source)
    .sort()
    .map((key) => ({ key, value: anyValueOf(source[key]) }));
}

function nanoOf(hrTime) {
  return (BigInt(hrTime[0]) * 1_000_000_000n + BigInt(hrTime[1])).toString();
}

function spanToOtlp(span) {
  const attributes = keyValuesOf(span.attributes);
  const events = (span.events ?? []).map((event) => ({
    timeUnixNano: nanoOf(event.time),
    name: event.name,
    attributes: keyValuesOf(event.attributes),
  }));
  const parentSpanId = span.parentSpanContext?.spanId;
  return {
    traceId: span.spanContext().traceId,
    spanId: span.spanContext().spanId,
    ...(parentSpanId === undefined ? {} : { parentSpanId }),
    name: span.name,
    kind: span.kind + 1,
    startTimeUnixNano: nanoOf(span.startTime),
    endTimeUnixNano: nanoOf(span.endTime),
    ...(attributes.length === 0 ? {} : { attributes }),
    ...(events.length === 0 ? {} : { events }),
    status: { code: span.status.code, ...(span.status.message ? { message: span.status.message } : {}) },
  };
}

function createRecorder(host, baseIso) {
  let traceCounter = 0;
  let spanCounter = 0;
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      'service.name': host,
      'service.version': '1.2.0',
      'deployment.environment.name': 'fixture',
      'telemetry.sdk.name': 'opentelemetry',
      'telemetry.sdk.language': 'nodejs',
      'telemetry.sdk.version': SDK_VERSION,
    }),
    sampler: new AlwaysOnSampler(),
    idGenerator: {
      generateTraceId: () => (++traceCounter).toString(16).padStart(32, '0'),
      generateSpanId: () => (++spanCounter).toString(16).padStart(16, '0'),
    },
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  const tracer = provider.getTracer('example-instrumentation', '0.1.0');
  const base = Date.parse(baseIso);
  const at = (millis) => new Date(base + millis);
  return { tracer, at, exporter };
}

function beginSpan(record, options) {
  const parentContext =
    options.parent === undefined
      ? context.active()
      : trace.setSpan(context.active(), options.parent);
  return record.tracer.startSpan(
    options.name,
    {
      kind: options.kind,
      attributes: options.attributes ?? {},
      startTime: record.at(options.startMs),
    },
    parentContext,
  );
}

function finishSpan(record, span, options) {
  if (options.status !== undefined) span.setStatus(options.status);
  span.end(record.at(options.endMs));
  return span;
}

function recordSpan(record, options) {
  const span = beginSpan(record, options);
  for (const event of options.events ?? []) {
    span.addEvent(event.name, event.attributes ?? {}, record.at(event.atMs));
  }
  return finishSpan(record, span, options);
}

function deviceChat() {
  const record = createRecorder('example-chat', '2026-01-01T00:00:00.000Z');
  const chatAttributes = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.system': 'example-provider',
    'gen_ai.request.model': 'example-chat-model',
    'gen_ai.response.model': 'example-chat-model',
  };

  const root = beginSpan(record, {
    name: 'invoke_agent',
    kind: SpanKind.SERVER,
    startMs: 0,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'example-chat',
      'gen_ai.conversation.id': 'conv-0001',
      'example.task.type': 'question-answering',
    },
  });
  recordSpan(record, {
    name: 'chat',
    parent: root,
    kind: SpanKind.CLIENT,
    startMs: 5,
    endMs: 820,
    attributes: { ...chatAttributes, 'gen_ai.usage.input_tokens': 184, 'gen_ai.usage.output_tokens': 42 },
    events: [
      {
        atMs: 10,
        name: 'gen_ai.content.prompt',
        attributes: { 'gen_ai.prompt': 'What is the status of order 42?' },
      },
      {
        atMs: 810,
        name: 'gen_ai.content.completion',
        attributes: { 'gen_ai.completion': 'Order 42 shipped on Tuesday.' },
      },
    ],
    status: { code: SpanStatusCode.OK },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: root,
    kind: SpanKind.INTERNAL,
    startMs: 830,
    endMs: 1180,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'lookup_order',
      'gen_ai.tool.call.id': 'call-0001',
      'gen_ai.tool.type': 'function',
      'example.tool.arguments': '{"order":"42"}',
      'example.tool.result': '{"status":"shipped"}',
    },
    status: { code: SpanStatusCode.OK },
  });
  finishSpan(record, root, { endMs: 1250, status: { code: SpanStatusCode.OK } });

  recordSpan(record, {
    name: 'chat',
    kind: SpanKind.CLIENT,
    startMs: 3_600_000,
    endMs: 3_600_450,
    attributes: {
      ...chatAttributes,
      'gen_ai.usage.input_tokens': 96,
      'gen_ai.usage.output_tokens': 17,
      'gen_ai.usage.cache_read.input_tokens': 64,
    },
    status: { code: SpanStatusCode.OK },
  });

  recordSpan(record, {
    name: 'skill.refine',
    kind: SpanKind.INTERNAL,
    startMs: 7_200_000,
    endMs: 7_202_000,
    attributes: {
      'gen_ai.operation.name': 'skill.refine',
      'gen_ai.request.model': 'example-chat-model',
      'gen_ai.usage.input_tokens': 512,
      'gen_ai.usage.output_tokens': 128,
      'example.skill.name': 'refund-policy',
      'example.skill.revision': 3,
    },
    status: { code: SpanStatusCode.OK },
  });

  return record.exporter.getFinishedSpans();
}

function deviceSupport() {
  const record = createRecorder('example-support', '2026-01-01T01:00:00.000Z');
  const chatAttributes = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.system': 'example-provider',
    'gen_ai.request.model': 'example-support-model',
    'gen_ai.response.model': 'example-support-model',
  };
  const toolAttributes = (callId) => ({
    'gen_ai.operation.name': 'execute_tool',
    'gen_ai.tool.name': 'lookup_ticket',
    'gen_ai.tool.call.id': callId,
    'gen_ai.tool.type': 'function',
  });

  const failedRoot = beginSpan(record, {
    name: 'invoke_agent',
    kind: SpanKind.SERVER,
    startMs: 0,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'example-support',
      'gen_ai.conversation.id': 'conv-0100',
      'example.task.type': 'ticket-triage',
    },
  });
  recordSpan(record, {
    name: 'chat',
    parent: failedRoot,
    kind: SpanKind.CLIENT,
    startMs: 5,
    endMs: 900,
    attributes: { ...chatAttributes, 'gen_ai.usage.input_tokens': 320, 'gen_ai.usage.output_tokens': 90 },
    status: { code: SpanStatusCode.OK },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: failedRoot,
    kind: SpanKind.INTERNAL,
    startMs: 910,
    endMs: 1200,
    attributes: toolAttributes('call-0101'),
    events: [
      {
        atMs: 1180,
        name: 'exception',
        attributes: { 'exception.type': 'ToolError', 'exception.message': 'ticket not found' },
      },
    ],
    status: { code: SpanStatusCode.ERROR, message: 'ticket not found' },
  });
  finishSpan(record, failedRoot, { endMs: 1400, status: { code: SpanStatusCode.ERROR, message: 'tool failed' } });

  const recoveredRoot = beginSpan(record, {
    name: 'invoke_agent',
    kind: SpanKind.SERVER,
    startMs: 3_600_000,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'example-support',
      'gen_ai.conversation.id': 'conv-0101',
      'example.task.type': 'ticket-triage',
    },
  });
  recordSpan(record, {
    name: 'chat',
    parent: recoveredRoot,
    kind: SpanKind.CLIENT,
    startMs: 3_600_005,
    endMs: 3_600_700,
    attributes: { ...chatAttributes, 'gen_ai.usage.input_tokens': 240, 'gen_ai.usage.output_tokens': 55 },
    status: { code: SpanStatusCode.OK },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: recoveredRoot,
    kind: SpanKind.INTERNAL,
    startMs: 3_600_710,
    endMs: 3_601_000,
    attributes: toolAttributes('call-0102'),
    events: [
      {
        atMs: 3_600_990,
        name: 'exception',
        attributes: { 'exception.type': 'ToolError', 'exception.message': 'ticket not found' },
      },
    ],
    status: { code: SpanStatusCode.ERROR, message: 'ticket not found' },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: recoveredRoot,
    kind: SpanKind.INTERNAL,
    startMs: 3_601_010,
    endMs: 3_601_300,
    attributes: { ...toolAttributes('call-0102-retry'), 'example.retry.attempt': 2 },
    status: { code: SpanStatusCode.OK },
  });
  recordSpan(record, {
    name: 'chat',
    parent: recoveredRoot,
    kind: SpanKind.CLIENT,
    startMs: 3_601_310,
    endMs: 3_602_200,
    attributes: { ...chatAttributes, 'gen_ai.usage.input_tokens': 260, 'gen_ai.usage.output_tokens': 70 },
    status: { code: SpanStatusCode.OK },
  });
  finishSpan(record, recoveredRoot, { endMs: 3_602_400, status: { code: SpanStatusCode.OK } });

  recordSpan(record, {
    name: 'chat',
    kind: SpanKind.CLIENT,
    startMs: 7_200_000,
    endMs: 7_200_300,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.system': 'example-provider',
      'gen_ai.request.model': 'example-support-model',
    },
  });

  return record.exporter.getFinishedSpans();
}

function deviceOps() {
  const record = createRecorder('example-ops', '2026-01-01T02:00:00.000Z');
  const opsChat = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.system': 'example-provider',
    'gen_ai.request.model': 'example-ops-model',
    'gen_ai.response.model': 'example-ops-model',
  };

  const root = beginSpan(record, {
    name: 'invoke_agent',
    kind: SpanKind.SERVER,
    startMs: 0,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'example-ops',
      'gen_ai.conversation.id': 'conv-0200',
      'example.task.type': 'runbook',
    },
  });
  const plan = beginSpan(record, {
    name: 'plan',
    parent: root,
    kind: SpanKind.INTERNAL,
    startMs: 5,
    attributes: { 'example.retry.enabled': true, 'example.temperature': 0.2 },
  });

  const tool = beginSpan(record, {
    name: 'execute_tool',
    parent: plan,
    kind: SpanKind.INTERNAL,
    startMs: 270,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'run_command',
      'gen_ai.tool.call.id': 'call-0201',
      'gen_ai.tool.type': 'function',
      'example.tags': ['ops', 'nightly'],
      'example.command.exit_code': 0,
    },
  });
  recordSpan(record, {
    name: 'chat',
    parent: tool,
    kind: SpanKind.CLIENT,
    startMs: 300,
    endMs: 4_700,
    attributes: { ...opsChat, 'gen_ai.usage.input_tokens': 700, 'gen_ai.usage.output_tokens': 180 },
    events: [{ atMs: 4_650, name: 'gen_ai.content.completion', attributes: { 'gen_ai.completion': 'done' } }],
    status: { code: SpanStatusCode.OK },
  });
  finishSpan(record, tool, { endMs: 4_800, status: { code: SpanStatusCode.OK } });
  finishSpan(record, plan, { endMs: 4_900, status: { code: SpanStatusCode.OK } });
  finishSpan(record, root, { endMs: 5_000, status: { code: SpanStatusCode.OK } });

  const batchRoot = beginSpan(record, {
    name: 'invoke_agent',
    kind: SpanKind.SERVER,
    startMs: 3_600_000,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'example-ops',
      'gen_ai.conversation.id': 'conv-0201',
      'example.task.type': 'runbook',
      'gen_ai.usage.input_tokens': 1000,
      'gen_ai.usage.output_tokens': 300,
    },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: batchRoot,
    kind: SpanKind.INTERNAL,
    startMs: 3_600_005,
    endMs: 3_602_000,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'run_command',
      'gen_ai.tool.call.id': 'call-0202',
    },
    status: { code: SpanStatusCode.OK },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: batchRoot,
    kind: SpanKind.INTERNAL,
    startMs: 3_602_010,
    endMs: 3_604_000,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'run_command',
      'gen_ai.tool.call.id': 'call-0203',
    },
    events: [
      {
        atMs: 3_603_990,
        name: 'exception',
        attributes: { 'exception.type': 'CommandFailed', 'exception.message': 'exit code 1' },
      },
    ],
    status: { code: SpanStatusCode.ERROR, message: 'exit code 1' },
  });
  recordSpan(record, {
    name: 'execute_tool',
    parent: batchRoot,
    kind: SpanKind.INTERNAL,
    startMs: 3_604_010,
    endMs: 3_606_000,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'run_command',
      'gen_ai.tool.call.id': 'call-0204',
    },
    status: { code: SpanStatusCode.OK },
  });
  finishSpan(record, batchRoot, { endMs: 3_606_200 });

  return record.exporter.getFinishedSpans();
}

function buildFixture(host, spans) {
  const ordered = spans.map(spanToOtlp).sort((left, right) => {
    if (left.traceId !== right.traceId) return left.traceId < right.traceId ? -1 : 1;
    const leftStart = BigInt(left.startTimeUnixNano);
    const rightStart = BigInt(right.startTimeUnixNano);
    if (leftStart !== rightStart) return leftStart < rightStart ? -1 : 1;
    return left.spanId < right.spanId ? -1 : left.spanId > right.spanId ? 1 : 0;
  });
  const first = spans[0];
  const scope = first.instrumentationScope;
  const payload = {
    resourceSpans: [
      {
        resource: { attributes: keyValuesOf(first.resource.attributes) },
        scopeSpans: [
          {
            scope: { name: scope.name, ...(scope.version === undefined ? {} : { version: scope.version }) },
            spans: ordered,
          },
        ],
      },
    ],
  };
  return { host, payload, spans: ordered.length };
}

/** Build every fixture in memory: the single source both `--write` and `--check` read. */
function buildOtelFixtures() {
  const hosts = [
    ['example-chat', deviceChat()],
    ['example-support', deviceSupport()],
    ['example-ops', deviceOps()],
  ];
  return hosts.map(([host, spans]) => buildFixture(host, spans)).map((fixture) => ({
    ...fixture,
    fileName: `${fixture.host}.otlp.json`,
    text: `${JSON.stringify(fixture.payload, null, 2)}\n`,
  }));
}

function parseArgs(argv) {
  let mode = 'check';
  let dir = DEFAULT_DIR;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--write' || arg === '--check') mode = arg.slice(2);
    else if (arg === '--dir') {
      const next = argv[index + 1];
      if (next === undefined) throw new Error('--dir needs a directory');
      dir = resolve(next);
      index += 1;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return { mode, dir };
}

function runCheck(fixtures, dir) {
  const problems = [];
  const present = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  const expected = fixtures.map((fixture) => fixture.fileName).sort();
  for (const name of expected) {
    if (!present.includes(name)) problems.push(`${name}: missing`);
  }
  for (const name of present) {
    if (!expected.includes(name)) problems.push(`${name}: not produced by the generator`);
  }
  for (const fixture of fixtures) {
    if (!present.includes(fixture.fileName)) continue;
    const actual = readFileSync(join(dir, fixture.fileName), 'utf8');
    if (actual !== fixture.text) {
      problems.push(`${fixture.fileName}: bytes differ from the generated output (run with --write)`);
    }
  }
  return problems;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`otel fixtures: ${error.message}\n`);
    process.stderr.write('usage: node scripts/gen-otel-fixtures.mjs --write|--check [--dir <dir>]\n');
    process.exit(2);
  }
  const fixtures = buildOtelFixtures();
  const spanCount = fixtures.reduce((total, fixture) => total + fixture.spans, 0);
  if (options.mode === 'write') {
    mkdirSync(options.dir, { recursive: true });
    for (const fixture of fixtures) writeFileSync(join(options.dir, fixture.fileName), fixture.text);
    process.stdout.write(
      `otel fixtures: wrote ${String(fixtures.length)} files, ${String(spanCount)} spans, ${String(
        fixtures.map((fixture) => fixture.host).join(', '),
      )}\n`,
    );
    return;
  }
  const problems = runCheck(fixtures, options.dir);
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`otel fixtures: ${problem}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `otel fixtures: ${String(fixtures.length)} files, ${String(spanCount)} spans match the generated bytes\n`,
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

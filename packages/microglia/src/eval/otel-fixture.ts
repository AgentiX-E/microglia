/**
 * The OTLP trace fixture contract.
 *
 * The ingestion layer (`./ingest`, PR6 onward) is validated against spans produced by the official
 * OpenTelemetry SDK and recorded as OTLP/HTTP JSON. A fixture is only useful as a test input if it
 * is structurally what a real exporter sends: valid 16/32-hex identifiers, nanosecond timestamps
 * that do not end before they start, parents that exist in the same trace, and attribute values in
 * the `AnyValue` shape the OTLP JSON mapping defines.
 *
 * Checking that shape here — once, in a module with no Node imports and no I/O — keeps the ingest
 * tests from each inventing their own half-validation. The validator returns a list of
 * path-prefixed problems rather than throwing: a fixture with four defects should report four
 * paths, not hide three behind the first throw.
 *
 * Only the subset the fixtures use is modelled. Unknown fields are rejected inside an `AnyValue`
 * because OTLP has a closed value union; unknown fields elsewhere are ignored, which is what a
 * receiver does when an exporter ships a newer semantic convention.
 */

/** The placeholder host names the fixtures cover; none of them is a real product. */
export const OTEL_FIXTURE_HOSTS = ['example-chat', 'example-support', 'example-ops'] as const;

/** One host name used by the span fixtures. */
export type OtelFixtureHost = (typeof OTEL_FIXTURE_HOSTS)[number];

/** The OTLP JSON `AnyValue` union used for resource and span attributes. */
export type OtlpAnyValue = {
  readonly stringValue?: string;
  readonly boolValue?: boolean;
  readonly intValue?: string;
  readonly doubleValue?: number;
  readonly arrayValue?: { readonly values?: readonly OtlpAnyValue[] };
};

/** One OTLP attribute entry. */
export type OtlpKeyValue = {
  readonly key?: string;
  readonly value?: OtlpAnyValue;
};

/** One span event in OTLP JSON form. */
export type OtlpSpanEvent = {
  readonly timeUnixNano?: string;
  readonly name?: string;
  readonly attributes?: readonly OtlpKeyValue[];
};

/** The OTLP span status: 0 unset, 1 ok, 2 error. */
export type OtlpSpanStatus = {
  readonly code?: number;
  readonly message?: string;
};

/** One span in OTLP JSON form, holding the fields the fixtures exercise. */
export type OtlpSpan = {
  readonly traceId?: string;
  readonly spanId?: string;
  readonly parentSpanId?: string;
  readonly name?: string;
  readonly kind?: number;
  readonly startTimeUnixNano?: string;
  readonly endTimeUnixNano?: string;
  readonly attributes?: readonly OtlpKeyValue[];
  readonly events?: readonly OtlpSpanEvent[];
  readonly status?: OtlpSpanStatus;
};

/** One instrumentation scope's spans. */
export type OtlpScopeSpans = {
  readonly scope?: { readonly name?: string; readonly version?: string };
  readonly spans?: readonly OtlpSpan[];
};

/** One resource's scope spans. */
export type OtlpResourceSpans = {
  readonly resource?: { readonly attributes?: readonly OtlpKeyValue[] };
  readonly scopeSpans?: readonly OtlpScopeSpans[];
};

/** An OTLP `ExportTraceServiceRequest` in JSON form, as posted to `/v1/traces`. */
export type OtlpTraceRequest = {
  readonly resourceSpans?: readonly OtlpResourceSpans[];
};

const HEX32 = /^[0-9a-f]{32}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const NANOS = /^\d{1,20}$/;
const INTEGER = /^-?\d+$/;
const ZERO_TRACE = '0'.repeat(32);
const ZERO_SPAN = '0'.repeat(16);
const ANY_VALUE_KEYS = ['stringValue', 'boolValue', 'intValue', 'doubleValue', 'arrayValue'] as const;

type RecordOf = Record<string, unknown>;

function isRecord(value: unknown): value is RecordOf {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordAt(value: unknown, path: string, problems: string[]): RecordOf | undefined {
  if (isRecord(value)) return value;
  problems.push(`${path}: expected an object`);
  return undefined;
}

function arrayAt(
  value: unknown,
  path: string,
  problems: string[],
  nonEmpty: boolean,
): readonly unknown[] | undefined {
  if (!Array.isArray(value)) {
    problems.push(`${path}: expected an array`);
    return undefined;
  }
  if (nonEmpty && value.length === 0) {
    problems.push(`${path}: expected at least one entry`);
    return undefined;
  }
  return value;
}

function stringAt(value: unknown, path: string, problems: string[]): string | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    problems.push(`${path}: expected a non-empty string`);
    return undefined;
  }
  return value;
}

function checkArrayValue(value: unknown, path: string, problems: string[]): void {
  const record = recordAt(value, path, problems);
  if (record === undefined) return;
  const values = arrayAt(record.values, `${path}.values`, problems, false);
  if (values === undefined) return;
  values.forEach((entry, index) => checkAnyValue(entry, `${path}.values[${index}]`, problems));
}

function checkAnyValue(value: unknown, path: string, problems: string[]): void {
  const record = recordAt(value, path, problems);
  if (record === undefined) return;
  const keys = Object.keys(record);
  const unknown = keys.filter((key) => !(ANY_VALUE_KEYS as readonly string[]).includes(key));
  if (unknown.length > 0) problems.push(`${path}: unknown value key(s) ${unknown.join(', ')}`);
  const present = keys.filter((key) => (ANY_VALUE_KEYS as readonly string[]).includes(key));
  if (present.length !== 1) {
    problems.push(`${path}: expected exactly one value key, found ${String(present.length)}`);
    return;
  }
  const key = present[0] as (typeof ANY_VALUE_KEYS)[number];
  const inner = record[key];
  switch (key) {
    case 'stringValue':
      if (typeof inner !== 'string') problems.push(`${path}.stringValue: expected a string`);
      return;
    case 'boolValue':
      if (typeof inner !== 'boolean') problems.push(`${path}.boolValue: expected a boolean`);
      return;
    case 'intValue':
      if (typeof inner !== 'string' || !INTEGER.test(inner)) {
        problems.push(`${path}.intValue: expected a decimal string`);
      }
      return;
    case 'doubleValue':
      if (typeof inner !== 'number' || !Number.isFinite(inner)) {
        problems.push(`${path}.doubleValue: expected a finite number`);
      }
      return;
    case 'arrayValue':
      checkArrayValue(inner, `${path}.arrayValue`, problems);
      return;
  }
}

function checkAttributeList(
  value: unknown,
  path: string,
  problems: string[],
  required: boolean,
): Map<string, OtlpAnyValue> {
  const entries = required ? arrayAt(value, path, problems, true) : optionalArrayAt(value, path, problems);
  const attributes = new Map<string, OtlpAnyValue>();
  if (entries === undefined) return attributes;
  entries.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    const record = recordAt(entry, at, problems);
    if (record === undefined) return;
    const key = stringAt(record.key, `${at}.key`, problems);
    if (key !== undefined) {
      if (attributes.has(key)) problems.push(`${at}.key: duplicate attribute ${JSON.stringify(key)}`);
    }
    const valuePath = `${at}.value`;
    const valid = isRecord(record.value);
    if (!valid) {
      problems.push(`${valuePath}: expected an object`);
      return;
    }
    checkAnyValue(record.value, valuePath, problems);
    if (key !== undefined) attributes.set(key, record.value as OtlpAnyValue);
  });
  return attributes;
}

function optionalArrayAt(value: unknown, path: string, problems: string[]): readonly unknown[] | undefined {
  if (value === undefined) return [];
  return arrayAt(value, path, problems, false);
}

function checkTimestamps(
  startRaw: unknown,
  endRaw: unknown,
  path: string,
  problems: string[],
): boolean {
  const startValid = typeof startRaw === 'string' && NANOS.test(startRaw);
  const endValid = typeof endRaw === 'string' && NANOS.test(endRaw);
  if (!startValid) problems.push(`${path}.startTimeUnixNano: expected a nanosecond string`);
  if (!endValid) problems.push(`${path}.endTimeUnixNano: expected a nanosecond string`);
  if (!startValid || !endValid) return false;
  if (BigInt(startRaw as string) > BigInt(endRaw as string)) {
    problems.push(`${path}: endTimeUnixNano precedes startTimeUnixNano`);
    return false;
  }
  return true;
}

function checkEvents(
  value: unknown,
  path: string,
  problems: string[],
  bounds: { start: bigint; end: bigint } | undefined,
): void {
  const events = optionalArrayAt(value, path, problems);
  if (events === undefined) return;
  events.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    const record = recordAt(entry, at, problems);
    if (record === undefined) return;
    const time = record.timeUnixNano;
    const timeValid = typeof time === 'string' && NANOS.test(time);
    if (!timeValid) problems.push(`${at}.timeUnixNano: expected a nanosecond string`);
    stringAt(record.name, `${at}.name`, problems);
    checkAttributeList(record.attributes, `${at}.attributes`, problems, false);
    if (timeValid && bounds !== undefined) {
      const nanos = BigInt(time as string);
      if (nanos < bounds.start || nanos > bounds.end) {
        problems.push(`${at}.timeUnixNano: outside the span interval`);
      }
    }
  });
}

type PendingParent = { readonly traceId: string; readonly parentSpanId: string; readonly path: string };

type SpanIndex = {
  readonly byTrace: Map<string, Map<string, string>>;
  readonly parents: PendingParent[];
};

function checkSpan(span: unknown, path: string, problems: string[], index: SpanIndex): void {
  const record = recordAt(span, path, problems);
  if (record === undefined) return;
  const traceId = record.traceId;
  const traceValid = typeof traceId === 'string' && HEX32.test(traceId) && traceId !== ZERO_TRACE;
  if (!traceValid) problems.push(`${path}.traceId: expected 32 lowercase hex characters`);
  const spanId = record.spanId;
  const spanValid = typeof spanId === 'string' && HEX16.test(spanId) && spanId !== ZERO_SPAN;
  if (!spanValid) problems.push(`${path}.spanId: expected 16 lowercase hex characters`);
  if (traceValid && spanValid) {
    const seen = index.byTrace.get(traceId as string) ?? new Map<string, string>();
    if (seen.has(spanId as string)) {
      problems.push(`${path}.spanId: duplicate span id in trace ${traceId as string}`);
    }
    seen.set(spanId as string, path);
    index.byTrace.set(traceId as string, seen);
  }
  const parent = record.parentSpanId;
  if (parent !== undefined) {
    const parentValid = typeof parent === 'string' && HEX16.test(parent) && parent !== ZERO_SPAN;
    if (!parentValid) {
      problems.push(`${path}.parentSpanId: expected 16 lowercase hex characters`);
    } else if (traceValid) {
      if (parent === spanId) problems.push(`${path}.parentSpanId: a span cannot parent itself`);
      index.parents.push({ traceId: traceId as string, parentSpanId: parent, path });
    }
  }
  stringAt(record.name, `${path}.name`, problems);
  const kind = record.kind;
  if (!(typeof kind === 'number' && Number.isInteger(kind) && kind >= 1 && kind <= 5)) {
    problems.push(`${path}.kind: expected an OTLP span kind between 1 and 5`);
  }
  const bounded = checkTimestamps(record.startTimeUnixNano, record.endTimeUnixNano, path, problems);
  const bounds = bounded
    ? {
        start: BigInt(record.startTimeUnixNano as string),
        end: BigInt(record.endTimeUnixNano as string),
      }
    : undefined;
  checkAttributeList(record.attributes, `${path}.attributes`, problems, false);
  checkEvents(record.events, `${path}.events`, problems, bounds);
  if (record.status !== undefined) checkStatus(record.status, `${path}.status`, problems);
}

function checkStatus(value: unknown, path: string, problems: string[]): void {
  const record = recordAt(value, path, problems);
  if (record === undefined) return;
  const code = record.code;
  if (!(typeof code === 'number' && Number.isInteger(code) && code >= 0 && code <= 2)) {
    problems.push(`${path}.code: expected 0, 1 or 2`);
  }
  if (record.message !== undefined && typeof record.message !== 'string') {
    problems.push(`${path}.message: expected a string`);
  }
}

function checkScopeSpans(value: unknown, path: string, problems: string[], index: SpanIndex): void {
  const record = recordAt(value, path, problems);
  if (record === undefined) return;
  const scope = recordAt(record.scope, `${path}.scope`, problems);
  if (scope !== undefined) {
    stringAt(scope.name, `${path}.scope.name`, problems);
    if (scope.version !== undefined) stringAt(scope.version, `${path}.scope.version`, problems);
  }
  const spans = arrayAt(record.spans, `${path}.spans`, problems, true);
  if (spans === undefined) return;
  spans.forEach((span, spanIndex) => checkSpan(span, `${path}.spans[${spanIndex}]`, problems, index));
}

function checkResourceSpans(value: unknown, path: string, problems: string[], index: SpanIndex): void {
  const record = recordAt(value, path, problems);
  if (record === undefined) return;
  const resource = recordAt(record.resource, `${path}.resource`, problems);
  if (resource !== undefined) {
    const attributes = checkAttributeList(
      resource.attributes,
      `${path}.resource.attributes`,
      problems,
      true,
    );
    const service = attributes.get('service.name');
    if (service?.stringValue === undefined || service.stringValue.length === 0) {
      problems.push(`${path}.resource.attributes: service.name must be a non-empty string`);
    }
  }
  const scopes = arrayAt(record.scopeSpans, `${path}.scopeSpans`, problems, true);
  if (scopes === undefined) return;
  scopes.forEach((entry, scopeIndex) =>
    checkScopeSpans(entry, `${path}.scopeSpans[${scopeIndex}]`, problems, index),
  );
}

function pendingParentProblems(index: SpanIndex, problems: string[]): void {
  for (const pending of index.parents) {
    const spanIds = index.byTrace.get(pending.traceId);
    if (spanIds === undefined || !spanIds.has(pending.parentSpanId)) {
      problems.push(
        `${pending.path}.parentSpanId: parent ${pending.parentSpanId} is not in trace ${pending.traceId}`,
      );
    }
  }
}

/**
 * Check one OTLP trace export against the fixture contract.
 *
 * Returns `[]` when the document is a valid OTLP export with at least one resource, one scope, one
 * span per scope and one `service.name`; otherwise one path-prefixed sentence per problem.
 */
export function checkOtelTraceRequest(value: unknown): string[] {
  const problems: string[] = [];
  const request = recordAt(value, 'request', problems);
  if (request === undefined) return problems;
  const resources = arrayAt(request.resourceSpans, 'request.resourceSpans', problems, true);
  if (resources === undefined) return problems;
  const index: SpanIndex = { byTrace: new Map(), parents: [] };
  resources.forEach((entry, resourceIndex) =>
    checkResourceSpans(entry, `resourceSpans[${resourceIndex}]`, problems, index),
  );
  pendingParentProblems(index, problems);
  return problems;
}

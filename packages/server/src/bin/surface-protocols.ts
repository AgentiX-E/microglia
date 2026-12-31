/**
 * R487: the two surfaces this round added, measured over the real handlers rather than quoted from types.
 *
 * Claims, each of which a different kind of drift would fake:
 *   1. **MCP 2026-07-28** — the same `POST /v1/mcp` answers `server/discover`, `tools/list` and `tools/call`
 *      statelessly (no handshake, no session), and every negative case returns the status and code the
 *      revision names (`406`, `-32020`, `-32022`, `-32601`, `-32602`).
 *   2. **Both eras on one path** — a legacy `initialize` still negotiates `2025-06-18`, and a modern
 *      `initialize` is refused with a pointer to `server/discover`.
 *   3. **AG-UI sixteen** — the vocabulary is sixteen types, one success stream and one failed stream
 *      between them use all sixteen, and a tool call decodes back to its arguments and result.
 *   4. **A2UI v0.9** — the bundled screen encodes to two messages and decodes to the same tree.
 *
 *   tsx packages/server/src/bin/surface-protocols.ts            # write eval/results/poc-surface-protocols-r487.json
 *   tsx packages/server/src/bin/surface-protocols.ts --check    # recompute and compare, exit 1 on drift
 *
 * Cost: zero. No model is called; every number is read back from a response.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EmbeddedMemory, MemoryJournal } from '@agentix-e/microglia/memory';
import { openMicroglia } from '@agentix-e/microglia';
import {
  AGUI_EVENT_TYPES,
  A2UI_VERSION,
  CATALOG,
  bundledNodes,
  decodeAgUi,
  fromA2ui,
  sameTree,
  toA2ui,
  toA2uiJsonl,
  toolCallEvents,
  type AgUiEvent,
} from '@agentix-e/microglia-ui';
import { createApp } from '../app.js';
import {
  MCP_META_KEYS,
  MODERN_PROTOCOL,
  RPC_UNSUPPORTED_PROTOCOL_VERSION,
  createModernMcpHandler,
  type ModernBody,
} from '../mcp-modern.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT = join(REPO, 'eval', 'results', 'poc-surface-protocols-r487.json');

const ACCEPT = 'application/json, text/event-stream';

const CLIENT_META = {
  [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL,
  [MCP_META_KEYS.clientInfo]: { name: 'surface-protocols', version: '1' },
  [MCP_META_KEYS.clientCapabilities]: {},
};

type CaseResult = {
  readonly case: string;
  readonly status: number;
  readonly code: number | null;
};

type Reading = {
  readonly schema: string;
  readonly note: string;
  readonly mcp: {
    readonly protocol: string;
    readonly discover: {
      readonly status: number;
      readonly resultType: string;
      readonly supportedVersions: readonly string[];
      readonly ttlMs: number;
      readonly cacheScope: string;
      readonly hasServerInfo: boolean;
    };
    readonly toolsList: {
      readonly status: number;
      readonly tools: readonly string[];
      readonly ttlMs: number;
      readonly cacheScope: string;
    };
    readonly toolsCall: {
      readonly status: number;
      readonly resultType: string;
      readonly isError: boolean;
      readonly protocolVersion: string;
    };
    readonly refusals: readonly CaseResult[];
    readonly legacyInitialize: { readonly status: number; readonly protocolVersion: string };
  };
  readonly agui: {
    readonly eventTypes: number;
    readonly coveredByTwoStreams: number;
    readonly decodeProblems: number;
    readonly toolCalls: number;
    readonly toolCallArgs: string;
    readonly toolCallResult: string;
  };
  readonly a2ui: {
    readonly version: string;
    readonly messages: number;
    readonly jsonlLines: number;
    readonly components: number;
    readonly roundTrip: boolean;
    readonly problems: number;
  };
  readonly cost: { readonly model_calls: number; readonly cny: number };
};

function envelope(method: string, params: Record<string, unknown> = {}): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: CLIENT_META } });
}

const PROPOSAL = { command: 'cycle.promote', cycleId: 'cyc_1', suiteRevision: 's1' };

const FACT = {
  title: 'Refund flywheel',
  subtitle: 'cycle cyc_1',
  metricLabel: 'pass^1',
  value: 0.4,
  uncertainty: 0.02,
  verdict: 'REGRESSION',
  reason: 'interval excludes zero',
} as const;

async function readingOf(): Promise<Reading> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  const microglia = await openMicroglia({
    app: 'surface-protocols',
    namespace: 'acme',
    store,
    clock: { now: () => 1_700_000_000_000 },
  });
  const app = createApp({ microglia });
  const post = async (
    headers: Record<string, string>,
    body: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    };
  };
  const modern = (method: string, extra: Record<string, string> = {}) => ({
    accept: ACCEPT,
    'mcp-protocol-version': MODERN_PROTOCOL,
    'mcp-method': method,
    ...extra,
  });
  const errorCode = (body: Record<string, unknown>): number | null => {
    const error = body['error'];
    if (error === null || typeof error !== 'object') return null;
    const code = (error as Record<string, unknown>)['code'];
    return typeof code === 'number' ? code : null;
  };

  const discover = await post(modern('server/discover'), envelope('server/discover'));
  const list = await post(modern('tools/list'), envelope('tools/list'));
  const call = await post(
    modern('tools/call', { 'mcp-name': 'microglia_recall' }),
    envelope('tools/call', {
      name: 'microglia_recall',
      arguments: { taskType: 'chart.recommend', question: 'which chart?' },
    }),
  );

  const refusal = async (
    name: string,
    headers: Record<string, string>,
    body: string,
  ): Promise<CaseResult> => {
    const reply = await post(headers, body);
    return { case: name, status: reply.status, code: errorCode(reply.body) };
  };

  const refusals: CaseResult[] = [
    await refusal(
      'missing-protocol-header',
      { accept: ACCEPT, 'mcp-method': 'tools/list' },
      envelope('tools/list'),
    ),
    await refusal(
      'protocol-header-disagrees-with-meta',
      { ...modern('tools/list'), 'mcp-protocol-version': '2025-11-25' },
      envelope('tools/list'),
    ),
    await refusal('missing-mcp-method', { accept: ACCEPT, 'mcp-protocol-version': MODERN_PROTOCOL }, envelope('tools/list')),
    await refusal(
      'missing-mcp-name',
      modern('tools/call'),
      envelope('tools/call', { name: 'microglia_recall', arguments: {} }),
    ),
    await refusal(
      'missing-client-info',
      modern('tools/list'),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL,
            [MCP_META_KEYS.clientCapabilities]: {},
          },
        },
      }),
    ),
    await refusal('initialize-modern', modern('initialize'), envelope('initialize')),
    await refusal('unknown-method', modern('resources/list'), envelope('resources/list')),
    await refusal('accept-without-event-stream', { ...modern('tools/list'), accept: 'application/json' }, envelope('tools/list')),
  ];

  // A version this endpoint does not serve is answered by the handler directly: the HTTP path routes
  // `2025-11-25` to the legacy era instead, so the only way to ask is to call the handler.
  const direct = createModernMcpHandler({ microglia });
  const unsupportedVersion = await direct({
    headers: { accept: ACCEPT, protocolVersion: '2025-11-25', method: 'tools/list' },
    raw: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: { _meta: { ...CLIENT_META, [MCP_META_KEYS.protocolVersion]: '2025-11-25' } },
    }),
  });
  const unsupported = unsupportedVersion.body as ModernBody;
  const unsupportedCode =
    'error' in unsupported && typeof unsupported.error === 'object' ? unsupported.error.code : null;
  if (unsupportedCode !== RPC_UNSUPPORTED_PROTOCOL_VERSION) {
    throw new Error('the modern handler accepted a version it does not serve');
  }

  const legacy = await post(
    { 'content-type': 'application/json' },
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
  );

  const discoverResult = discover.body['result'] as Record<string, unknown>;
  const listResult = list.body['result'] as Record<string, unknown>;
  const callResult = call.body['result'] as Record<string, unknown>;
  const callMeta = callResult['_meta'] as Record<string, unknown>;
  const legacyResult = legacy.body['result'] as Record<string, unknown>;

  const toolStream: readonly AgUiEvent[] = [
    { type: 'RUN_STARTED', runId: 'run_1', threadId: 'thread_1' },
    { type: 'MESSAGES_SNAPSHOT', messages: [{ id: 'm1', role: 'user', content: 'hi' }] },
    ...toolCallEvents({
      toolCallId: 'call_1',
      toolCallName: 'microglia_recall',
      args: '{"taskType":"chart.recommend"}',
      result: '{"ids":[]}',
    }),
    { type: 'STATE_SNAPSHOT', snapshot: { catalog: CATALOG.components.map((spec) => spec.name), report: {} } },
    { type: 'STEP_STARTED', stepName: 'recall' },
    { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/report/value', value: 0.4 }] },
    { type: 'STEP_FINISHED', stepName: 'recall' },
    { type: 'TEXT_MESSAGE_START', messageId: 'msg_1', role: 'assistant' },
    { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg_1', delta: 'root = Card(["header", "metric", "gate"])' },
    { type: 'TEXT_MESSAGE_END', messageId: 'msg_1' },
    {
      type: 'CUSTOM',
      name: 'interrupt',
      value: { actionId: 'act_1', question: 'Promote?', proposal: PROPOSAL, contentHash: 'h' },
    },
    { type: 'RUN_FINISHED', runId: 'run_1' },
  ];
  const failedStream: readonly AgUiEvent[] = [
    { type: 'RUN_STARTED', runId: 'run_2', threadId: 'thread_2' },
    { type: 'RUN_ERROR', message: 'provider refused', code: 'rate_limit' },
  ];
  const decoded = decodeAgUi(toolStream, CATALOG);
  const failedDecoded = decodeAgUi(failedStream);
  const covered = new Set([...toolStream, ...failedStream].map((event) => event.type));
  const call0 = decoded.toolCalls[0];
  if (call0 === undefined) throw new Error('the tool stream decoded to no tool call');

  const named = bundledNodes(FACT);
  const messages = toA2ui(named, 'main');
  const jsonl = toA2uiJsonl(named, 'main');
  const back = fromA2ui(messages);
  const update = messages[1];
  if (update === undefined || !('updateComponents' in update)) {
    throw new Error('the encoder wrote no updateComponents message');
  }

  return {
    schema: 'microglia.surface-protocols/1',
    note:
      'product-surface protocols read back over the real handlers: MCP 2026-07-28 stateless envelopes and ' +
      'refusals on the dual-era POST /v1/mcp, the sixteen-event AG-UI vocabulary, and the A2UI v0.9 round trip.',
    mcp: {
      protocol: MODERN_PROTOCOL,
      discover: {
        status: discover.status,
        resultType: String(discoverResult['resultType']),
        supportedVersions: discoverResult['supportedVersions'] as string[],
        ttlMs: discoverResult['ttlMs'] as number,
        cacheScope: String(discoverResult['cacheScope']),
        hasServerInfo:
          (discoverResult['_meta'] as Record<string, unknown>)[MCP_META_KEYS.serverInfo] !== undefined,
      },
      toolsList: {
        status: list.status,
        tools: (listResult['tools'] as { name: string }[]).map((tool) => tool.name),
        ttlMs: listResult['ttlMs'] as number,
        cacheScope: String(listResult['cacheScope']),
      },
      toolsCall: {
        status: call.status,
        resultType: String(callResult['resultType']),
        isError: callResult['isError'] as boolean,
        protocolVersion: String(callMeta[MCP_META_KEYS.protocolVersion]),
      },
      refusals: [
        ...refusals,
        { case: 'unsupported-protocol-version', status: unsupportedVersion.status, code: unsupportedCode },
      ],
      legacyInitialize: {
        status: legacy.status,
        protocolVersion: String(legacyResult['protocolVersion']),
      },
    },
    agui: {
      eventTypes: AGUI_EVENT_TYPES.length,
      coveredByTwoStreams: covered.size,
      decodeProblems: decoded.problems.length + failedDecoded.problems.length,
      toolCalls: decoded.toolCalls.length,
      toolCallArgs: call0.args,
      toolCallResult: call0.result ?? '',
    },
    a2ui: {
      version: A2UI_VERSION,
      messages: messages.length,
      jsonlLines: jsonl.split('\n').length,
      components: update.updateComponents.components.length,
      roundTrip: sameTree(named[0]?.node ?? null, back.root),
      problems: back.problems.length,
    },
    cost: { model_calls: 0, cny: 0 },
  };
}

async function main(): Promise<void> {
  const reading = await readingOf();
  if (process.argv.includes('--check')) {
    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as Reading;
    if (JSON.stringify(committed) !== JSON.stringify(reading)) {
      process.stderr.write('the surface-protocols artefact drifted from what the code produces\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('r487: the surface protocols recompute to themselves\n');
    return;
  }
  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(reading, null, 2)}\n`);
  process.stdout.write(
    `mcp:   discover ${String(reading.mcp.discover.status)}, tools ${reading.mcp.toolsList.tools.join(', ')}, ` +
      `${String(reading.mcp.refusals.length)} refusals\n` +
      `agui:  ${String(reading.agui.eventTypes)} types, ${String(reading.agui.coveredByTwoStreams)} covered\n` +
      `a2ui:  ${String(reading.a2ui.messages)} messages, round trip ${String(reading.a2ui.roundTrip)}\n`,
  );
}

await main();

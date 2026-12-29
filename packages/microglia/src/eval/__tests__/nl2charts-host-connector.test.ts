import { describe, expect, it } from 'vitest';
import { createPipeline, type LlmProvider, type SchemaTable } from '@agentix-e/nl2charts-ai';
import { fixedClock } from '@agentix-e/microglia';
import { openMicroglia, type Microglia } from '@agentix-e/microglia/capture';
import { EmbeddedMemory, MemoryJournal } from '@agentix-e/microglia/memory';
import { createHostConnector } from '../nl2charts-host-connector.js';
import { HOST_RULE_STATEMENT, hostRuleInterpreter } from '../nl2charts-host-pack.js';

const AT = 1_700_000_000_000;
const SCHEMA: readonly SchemaTable[] = [
  { table: 'orders', columns: [{ name: 'id', type: 'INTEGER' }, { name: 'amount', type: 'INTEGER' }] },
];
const QUESTION = 'What was the revenue from the north region?';

async function openMemory(interpreter?: typeof hostRuleInterpreter): Promise<Microglia> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  return openMicroglia({
    app: 'host-connector-test',
    namespace: 'host-lane',
    store,
    clock: fixedClock(AT),
    ...(interpreter === undefined ? {} : { interpreter }),
  });
}

function scripted(replies: readonly string[], seen: string[][] = []): LlmProvider {
  let call = 0;
  return {
    id: 'scripted',
    model: 'scripted',
    async complete(request) {
      seen.push(request.messages.map((message) => message.content));
      const reply = replies[call] ?? replies[replies.length - 1];
      call += 1;
      return { text: `\`\`\`sql\n${reply ?? ''}\n\`\`\``, model: 'scripted' };
    },
  };
}

async function teachHouseRule(mg: Microglia): Promise<void> {
  const task = mg.openTask({ taskId: 'teach-1', taskType: 'query' });
  const run = task.begin({ attempt: 1, input: { domain: 'sales', intent: 'revenue' } });
  await run.complete({ sql: 'SELECT amount FROM orders' });
  await run.edit({ sql: "SELECT amount FROM orders WHERE status = 'paid'" });
  await task.complete({ status: 'accepted' });
  await mg.distill();
}

describe('the host connector through the published pipeline', () => {
  it('records a failed guard attempt, returns no pack from an empty store, and records the repair', async () => {
    const mg = await openMemory();
    const seen: string[][] = [];
    const connector = createHostConnector({
      microglia: mg,
      task: 'query',
      model: 'scripted',
      promptVersion: 'v1',
      domainPack: 'host-lane',
    });
    const pipeline = createPipeline({
      provider: scripted(['DELETE FROM orders', 'SELECT 1'], seen),
      maxRepairs: 1,
      linking: false,
      observability: connector.observability,
      onTraceStart: connector.onTraceStart,
      recallOnFailure: connector.recallOnFailure,
    });
    const result = await pipeline.ask({ question: QUESTION, schema: SCHEMA });
    expect(result.attempts).toBe(2);
    expect(result.sql).toBe('SELECT 1');
    expect(result.traceId).toBeDefined();
    const repairUser = seen[1]?.[seen[1].length - 1] ?? '';
    expect(repairUser).not.toContain(HOST_RULE_STATEMENT);
    await connector.record(result.traceId as string, { sql: result.sql });
    await expect(connector.record(result.traceId as string, { sql: result.sql })).rejects.toThrow(
      'already recorded',
    );
    await connector.rate(result.traceId as string, 'up');
    await connector.edit(result.traceId as string, { sql: 'SELECT 2' }, 'note');
    await connector.edit(result.traceId as string, { sql: 'SELECT 3' });
    await mg.close();
  });

  it('delivers a recalled pack on a failure when the store holds the house rule', async () => {
    const mg = await openMemory(hostRuleInterpreter);
    await teachHouseRule(mg);
    const connector = createHostConnector({
      microglia: mg,
      task: 'query',
      scopeOf: (question) =>
        question === QUESTION ? { domain: 'sales', intent: 'revenue' } : undefined,
    });
    const seen: string[][] = [];
    const pipeline = createPipeline({
      provider: scripted(['DELETE FROM orders', 'SELECT 1'], seen),
      maxRepairs: 1,
      linking: false,
      observability: connector.observability,
      onTraceStart: connector.onTraceStart,
      recallOnFailure: connector.recallOnFailure,
    });
    const result = await pipeline.ask({ question: QUESTION, schema: SCHEMA });
    expect(result.sql).toBe('SELECT 1');
    const repairUser = seen[1]?.[seen[1].length - 1] ?? '';
    expect(repairUser).toContain(HOST_RULE_STATEMENT);
    await connector.record(result.traceId as string, { sql: result.sql });
    await mg.close();
  });
});

describe('host connector state isolation', () => {
  it('ignores empty trace ids and non-generation events, and records a failure mark', async () => {
    const mg = await openMemory();
    const reports: string[] = [];
    const connector = createHostConnector({
      microglia: mg,
      onError: (error, operation) => {
        reports.push(`${operation}:${error instanceof Error ? error.message : String(error)}`);
        throw new Error('reporter throws');
      },
    });
    connector.onTraceStart({ traceId: '', question: QUESTION, schema: SCHEMA });
    connector.onTraceStart({ traceId: 'tr-1', question: QUESTION, schema: SCHEMA });
    connector.observability.onEvent?.({ traceId: '', kind: 'stage', phase: 'start', stage: 'generate' } as never);
    connector.observability.onEvent?.({ traceId: 'tr-1', kind: 'llm' } as never);
    connector.observability.onEvent?.({ traceId: 'tr-1', kind: 'stage', phase: 'end', stage: 'generate' } as never);
    connector.observability.onEvent?.({ traceId: 'tr-1', kind: 'stage', phase: 'start', stage: 'guard' } as never);
    connector.observability.onEvent?.({ traceId: 'unknown', kind: 'stage', phase: 'start', stage: 'generate' } as never);
    connector.observability.onFailure?.({ traceId: '', failureClass: 'guard', stage: 'guard', terminal: false } as never);
    connector.observability.onFailure?.({
      traceId: 'tr-1',
      failureClass: undefined,
      stage: 'guard',
      terminal: false,
    } as never);
    connector.observability.onFailure?.({
      traceId: 'tr-2',
      failureClass: 'guard',
      errorCode: 'E_GUARD',
      stage: 'guard',
      terminal: false,
    } as never);
    // Two stage starts open exactly one attempt; a second generate start does not open another.
    connector.observability.onEvent?.({ traceId: 'tr-1', kind: 'stage', phase: 'start', stage: 'generate' } as never);
    connector.observability.onEvent?.({ traceId: 'tr-1', kind: 'stage', phase: 'start', stage: 'generate' } as never);
    expect(await connector.recallOnFailure({ traceId: '', question: QUESTION } as never)).toBeUndefined();
    expect(await connector.recallForReason('', 'values', QUESTION)).toBeUndefined();
    // tr-2 has no open attempt: recall closes nothing and record opens the final attempt itself.
    expect(
      await connector.recallOnFailure({
        traceId: 'tr-2',
        question: QUESTION,
        failureClass: 'guard',
        attempt: 1,
        diagnosis: 'd',
        sql: 'x',
      } as never),
    ).toBeUndefined();
    await connector.record('tr-2', { sql: 'SELECT 1' });
    await connector.rate('tr-2', 'down', ['values']);
    await mg.close();
    expect(reports).toEqual([]);
  });

  it('reports recall and feedback failures without throwing into the query', async () => {
    const mg = await openMemory();
    const reports: string[] = [];
    const connector = createHostConnector({
      microglia: mg,
      onError: (error, operation) => {
        reports.push(`${operation}:${error instanceof Error ? error.message : String(error)}`);
        throw new Error('reporter throws');
      },
    });
    connector.onTraceStart({ traceId: 'open-trace', question: QUESTION, schema: SCHEMA });
    expect(await connector.recallForReason('open-trace', 'values', QUESTION)).toBeUndefined();
    await expect(connector.edit('open-trace', { sql: 'SELECT 1' })).rejects.toThrow(
      'before feedback',
    );
    await expect(connector.rate('open-trace', 'down', ['values'])).rejects.toThrow('before feedback');
    await expect(connector.edit('missing', { sql: 'SELECT 1' })).rejects.toThrow('no trace');
    await expect(connector.record('missing', { sql: 'SELECT 1' })).rejects.toThrow('no trace');
    await mg.close();
    expect(
      await connector.recallOnFailure({
        traceId: 'after-close',
        question: QUESTION,
        failureClass: 'guard',
        attempt: 1,
        diagnosis: 'd',
        sql: 'x',
      } as never),
    ).toBeUndefined();
    expect(await connector.recallForReason('after-close-recall', 'values', QUESTION)).toBeUndefined();
    connector.onTraceStart({ traceId: 'after-close-2', question: QUESTION, schema: SCHEMA });
    connector.observability.onEvent?.({
      traceId: 'open-trace',
      kind: 'stage',
      phase: 'start',
      stage: 'generate',
    } as never);
    connector.observability.onEvent?.({
      traceId: 'after-close-3',
      kind: 'stage',
      phase: 'start',
      stage: 'generate',
    } as never);
    connector.observability.onFailure?.({
      traceId: 'after-close-4',
      failureClass: 'guard',
      stage: 'guard',
      terminal: false,
    } as never);
    expect(reports.filter((line) => line.startsWith('recall:'))).toHaveLength(2);
    expect(reports.some((line) => line.startsWith('feedback:'))).toBe(true);
    expect(reports.some((line) => line.startsWith('trace:'))).toBe(true);
  });

  it('falls back to the scope passed at the call when no trace scope was bound', async () => {
    const mg = await openMemory(hostRuleInterpreter);
    await teachHouseRule(mg);
    const withScope = createHostConnector({
      microglia: mg,
      scopeOf: () => ({ domain: 'sales', intent: 'revenue' }),
    });
    const text = await withScope.recallForReason('unknown-trace', 'values', QUESTION);
    expect(text).toContain(HOST_RULE_STATEMENT);
    const bound = createHostConnector({
      microglia: mg,
      scopeOf: () => ({ domain: 'sales', intent: 'revenue' }),
    });
    bound.onTraceStart({ traceId: 'bound', question: QUESTION, schema: SCHEMA });
    expect(await bound.recallForReason('bound', 'values', QUESTION)).toContain(HOST_RULE_STATEMENT);
    const noScope = createHostConnector({ microglia: mg });
    expect(await noScope.recallForReason('no-scope-trace', 'values', QUESTION)).toContain(HOST_RULE_STATEMENT);
    bound.onTraceStart({ traceId: '', question: QUESTION, schema: SCHEMA });
    await mg.close();
  });
});

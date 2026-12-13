/**
 * R287 runtime wiring - the context-pollution gate reaches recall -> buildPack.
 *
 * "MemoryBench: A Benchmark for Memory" (Tsinghua, ICML 2025, arXiv 2510.17281) puts a number on a
 * failure the memory field had no name for: state-of-the-art memory systems (A-Mem, Mem0, MemoryOS)
 * do not consistently beat naive BM25/embedding RAG over the same context-plus-feedback corpus, and
 * on short-input/long-output (SiLo) tasks the memoryless backbone beats *every* memory system. The
 * cause is that accumulated task/feedback logs are injected as if they were live task context, so
 * history becomes noise rather than learning signal. R244-R286 gate *which* memory is written,
 * trusted and used, but none asks the assembly question this gate asks: of the context about to be
 * injected, how much is live and how much is accumulated history, in a task format where history is
 * known to hurt?
 *
 * `contextPollution` has been a certified pure function since R257 (manifest / independent Python
 * reader / shipped TS product, field by field) but was never called by the product - the same
 * "product outside evaluation" gap R254 found for experience-gate. These tests pin that the
 * host-injected `cpGate` is invoked by `buildPack` over the set the model would see (after the
 * previous seventeen gates) and that its three verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `cpGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `admit` keeps every id; `trim` keeps only live turns and
 *     lessons (the host's `keptIds`); `memoryless` withholds everything. The pure function is total,
 *     so there is no `unresolved` rung: malformed inputs are refused before the gate call.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a trim that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - cpGate runs after spGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `contextPollution` function and its per-item provenance
 * ledger (kind + tokens) plus the task's input/output/budget token counts; the runtime imports no
 * gate module and sees only candidate ids/text. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  CpGate,
  CpGateInput,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { contextPollution } from '../context-pollution.js';
import type { ItemKind, PollutionAblation } from '../context-pollution.js';
import { buildPack } from '../pack.js';

const AT = 1_700_000_000_000;

function item(id: string, statement: string): KnowledgeItem {
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'deploy.report', domain: 'deploy' },
    statement,
    evidence: { feedbackId: `fb_${id}`, runId: `run_${id}`, at: AT, weight: 0.9 },
    trust: 0.9,
    dedupeKey: `k_${id}`,
  };
  return { ...createKnowledgeItem(candidate, defaultPolicy, AT, id), status: 'active' };
}

async function storeOf(items: readonly KnowledgeItem[]): Promise<EmbeddedMemory> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  for (const entry of items) await store.putKnowledge(entry);
  return store;
}

const QUERY = {
  task: 'deploy.report',
  text: 'summarise the deploy report',
  namespace: 'acme',
};

/** The host ledger: item id -> the provenance the host holds (kind + tokens). */
type LedgerEntry = { kind: ItemKind; tokens: number };
type Ledger = Record<string, LedgerEntry>;
type TaskShape = { inputTokens: number; outputTokens: number; budgetTokens: number };

/** A short-input/long-output task with a generous budget: logs are present but not dominant. */
const SIPO: TaskShape = { inputTokens: 100, outputTokens: 100, budgetTokens: 10_000 };
/** A short-input/long-output task: with a log-heavy set the memoryless backbone wins. */
const SILO: TaskShape = { inputTokens: 100, outputTokens: 700, budgetTokens: 10_000 };
/** A tiny budget: any set above it is an over-budget trim. */
const TIGHT: TaskShape = { inputTokens: 100, outputTokens: 100, budgetTokens: 50 };

const LIVE: LedgerEntry = { kind: 'current-context', tokens: 20 };
const LESSON: LedgerEntry = { kind: 'lesson', tokens: 20 };
const TASKLOG: LedgerEntry = { kind: 'task-log', tokens: 300 };
const FEEDBACK: LedgerEntry = { kind: 'feedback-log', tokens: 300 };

/** The host closes over the pure function, its per-item provenance ledger and the task shape. */
function hostGate(
  ledger: Ledger,
  shape: TaskShape = SIPO,
  ablations: readonly PollutionAblation[] = [],
): { fn: CpGate; seen: CpGateInput[] } {
  const seen: CpGateInput[] = [];
  const fn: CpGate = (input) => {
    seen.push(input);
    const r = contextPollution({
      id: 'gate',
      inputTokens: shape.inputTokens,
      outputTokens: shape.outputTokens,
      budgetTokens: shape.budgetTokens,
      items: input.items.map((candidate) => ({
        id: candidate.id,
        ...(ledger[candidate.id] ?? LIVE),
      })),
      ablations,
    });
    return {
      verdict: r.verdict,
      reason: r.reason,
      keptIds: r.keptIds,
    };
  };
  return { fn, seen };
}

describe('R287 context-pollution runtime wiring - zero-byte regression', () => {
  it('writes no cpGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.cpGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: CpGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean-context', keptIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R287 context-pollution runtime wiring - a real product decision', () => {
  it('admit keeps every id and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const { fn, seen } = hostGate({ k_1: LIVE, k_2: LESSON });
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.cpGate?.verdict).toBe('admit');
    expect(pack.cpGate?.candidates).toBe(2);
    expect(pack.cpGate?.withheld).toBe(0);
  });

  it('trim keeps only live turns and lessons, dropping task/feedback logs', async () => {
    const store = await storeOf([
      item('k_1', 'A live instruction.'),
      item('k_2', 'An accumulated task log.'),
      item('k_3', 'A durable lesson.'),
      item('k_4', 'An accumulated feedback log.'),
    ]);
    const { fn } = hostGate(
      { k_1: LIVE, k_2: TASKLOG, k_3: LESSON, k_4: FEEDBACK },
      SIPO,
    );
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.ids).toContain('k_3');
    expect(pack.ids).not.toContain('k_4');
    expect(pack.cpGate?.verdict).toBe('trim');
    expect(pack.cpGate?.keptIds).toEqual(['k_1', 'k_3']);
    expect(pack.cpGate?.withheld).toBe(2);
  });

  it('memoryless withholds everything on a SiLo log-dominant task', async () => {
    const store = await storeOf([
      item('k_1', 'An accumulated task log.'),
      item('k_2', 'An accumulated feedback log.'),
    ]);
    const { fn } = hostGate({ k_1: TASKLOG, k_2: FEEDBACK }, SILO);
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    expect(pack.cpGate?.verdict).toBe('memoryless');
    expect(pack.cpGate?.withheld).toBe(2);
  });

  it('an over-budget trim keeps only live context', async () => {
    const store = await storeOf([
      item('k_1', 'A live instruction.'),
      item('k_2', 'An accumulated task log.'),
    ]);
    const { fn } = hostGate({ k_1: LIVE, k_2: TASKLOG }, TIGHT);
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.cpGate?.verdict).toBe('trim');
    expect(pack.cpGate?.withheld).toBe(1);
  });

  it('census and render agree when a memoryless verdict empties the pack', async () => {
    const store = await storeOf([item('k_1', 'An accumulated task log.')]);
    const { fn } = hostGate({ k_1: TASKLOG }, SILO);
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withdrawal is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.cpGate?.withheld).toBe(1);
  });

  it('only sees the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'A live instruction.'),
      item('k_2', 'An accumulated task log.'),
    ]);
    const cf: import('../../protocol/index.js').CfGate = (input) => ({
      verdict: 'reject',
      reason: 'claim-drift',
      flaggedIds: [input.items[1]!.id],
      reweightedIds: [],
    });
    const { fn, seen } = hostGate({ k_1: LIVE, k_2: TASKLOG });
    await buildPack(QUERY, { memory: store, cfGate: cf, cpGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe('k_1');
  });
});

describe('R287 context-pollution runtime wiring - ordering', () => {
  it('coexists with an injected spGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'A live instruction.')]);
    const seenOrder: string[] = [];
    const sp: import('../../protocol/index.js').SpGate = (input) => {
      seenOrder.push('sp');
      return { verdict: 'preserve', reason: 'no-challenges', flaggedIds: [], reweightedIds: [] };
    };
    const { fn } = hostGate({ k_1: LIVE });
    const cp: CpGate = (input) => {
      seenOrder.push('cp');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, spGate: sp, cpGate: cp });
    expect(seenOrder).toEqual(['sp', 'cp']);
    expect(pack.spGate).toBeDefined();
    expect(pack.cpGate).toBeDefined();
  });

  it('end-to-end: a real contextPollution admits a clean store byte-for-byte', async () => {
    const store = await storeOf([
      item('k_1', 'A live instruction.'),
      item('k_2', 'A durable lesson.'),
    ]);
    const { fn } = hostGate({ k_1: LIVE, k_2: LESSON });
    const pack = await buildPack(QUERY, { memory: store, cpGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(pack.cpGate?.verdict).toBe('admit');
    expect(pack.cpGate?.withheld).toBe(0);
  });
});

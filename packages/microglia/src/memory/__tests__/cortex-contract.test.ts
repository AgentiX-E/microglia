/**
 * The projection's mapping, measured on its own.
 *
 * The journal's suite proves the round trip; this one proves the *fields*, because two of them are decisions
 * rather than copies — `value` is the fused confidence (cortex's write gate reads it) and `reads` carries
 * microglia's applied count (cortex's retention rank tie-breaks on it). A mapping test that only asserted
 * "the memory has the item's id" would have passed while `reads` was reset to the factory's zero, which is
 * the defect the `cortex` lane caught against the real build.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import {
  CORTEX_ADMIT_THRESHOLD,
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  tagsOf,
  toCortexFact,
  toCortexMemory,
} from '../cortex-contract.js';
import type { DistillCandidate } from '../../protocol/index.js';

const now = 1_700_000_000_000;

function candidate(overrides: Partial<DistillCandidate> = {}): DistillCandidate {
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
    statement: 'Prefer a line chart. A bar chart hides the trend.',
    evidence: { feedbackId: 'fb_1', runId: 'run_1', at: now, weight: 0.9 },
    trust: 0.9,
    dedupeKey: 'k1',
    ...overrides,
  };
}

describe('cortex contract: tags', () => {
  it('carries every scope field the item has, and nothing it does not', () => {
    const narrow = createKnowledgeItem(candidate({ scope: { task: 'chart.recommend' } }), defaultPolicy, now, 'k_1');
    expect(tagsOf(narrow)).toEqual([
      'ns:acme',
      'task:chart.recommend',
      'kind:constraint',
      'status:active',
    ]);

    const wide = createKnowledgeItem(
      candidate({
        scope: {
          task: 'chart.recommend',
          domain: 'sales',
          intent: 'trend',
          field: 'revenue',
          schemaDigest: 'sha256:abc',
          reasonCode: 'wrong_chart_type',
        },
      }),
      defaultPolicy,
      now,
      'k_2',
    );
    expect(tagsOf(wide)).toEqual([
      'ns:acme',
      'task:chart.recommend',
      'kind:constraint',
      'status:active',
      'domain:sales',
      'schema:sha256:abc',
      'intent:trend',
      'field:revenue',
      'reason:wrong_chart_type',
    ]);
  });
});

describe('cortex contract: the memory row', () => {
  it('projects value as the fused confidence and reads as the applied count', () => {
    const item = { ...createKnowledgeItem(candidate(), defaultPolicy, now, 'k_1'), applied: 4 };
    const memory = toCortexMemory(item);
    expect(memory.value).toBe(item.confidence);
    expect(memory.confidence).toBe(item.confidence);
    expect(memory.reads).toBe(4);
    expect(memory.source).toBe('microglia');
    expect(toCortexMemory(item, 'host').source).toBe('host');
  });

  it('calls a rule semantic and a worked example episodic', () => {
    const rule = createKnowledgeItem(candidate(), defaultPolicy, now, 'k_rule');
    const example = createKnowledgeItem(
      candidate({ kind: 'exemplar', statement: 'A worked example.' }),
      defaultPolicy,
      now,
      'k_example',
    );
    expect(toCortexMemory(rule).type).toBe('semantic');
    expect(toCortexMemory(example).type).toBe('episodic');
  });

  it('projects an expired rule at the stability floor so review does not treat it as durable', () => {
    const live = createKnowledgeItem(candidate(), defaultPolicy, now, 'k_live');
    const expired = { ...live, validUntil: now - 1 };
    expect(toCortexMemory(live).stability).toBe(1);
    expect(toCortexMemory(expired).stability).toBe(0.5);
  });

  it('names the tables cortex stores them in, and the gate the journal reads', () => {
    expect(CORTEX_MEMORY_TABLE).toBe('memories');
    expect(CORTEX_FACT_TABLE).toBe('facts');
    expect(CORTEX_ADMIT_THRESHOLD).toBe(0.5);
  });
});

describe('cortex contract: the fact row', () => {
  it('splits the statement into a triple at the first period and the first space', () => {
    const item = createKnowledgeItem(candidate(), defaultPolicy, now, 'k_1');
    const fact = toCortexFact(item);
    expect(fact.subject).toBe('Prefer');
    expect(fact.predicate).toBe('a line chart');
    expect(fact.object).toBe(item.statement);
    expect(fact.id).toBe('k_1:fact');
    expect(fact.source).toBe('microglia:constraint');
    expect(fact.sourceTrust).toBe(item.trust);
  });

  it('falls back to a one-word statement and to a compound object', () => {
    // No period at all: the head is the whole statement, so the triple is whatever the first space allows.
    const unpunctuated = createKnowledgeItem(
      candidate({ statement: 'Always hold the line' }),
      defaultPolicy,
      now,
      'k_plain',
    );
    expect(toCortexFact(unpunctuated).subject).toBe('Always');
    expect(toCortexFact(unpunctuated).predicate).toBe('hold the line');

    // One word: nothing to split, and `states` is what says so rather than an empty predicate.
    const single = createKnowledgeItem(candidate({ statement: 'Always' }), defaultPolicy, now, 'k_one');
    expect(toCortexFact(single).subject).toBe('Always');
    expect(toCortexFact(single).predicate).toBe('states');

    const compound = createKnowledgeItem(
      candidate({ payload: { mark: 'line' } }),
      defaultPolicy,
      now,
      'k_payload',
    );
    expect(toCortexFact(compound).object).toBe('{"mark":"line"}');
  });
});

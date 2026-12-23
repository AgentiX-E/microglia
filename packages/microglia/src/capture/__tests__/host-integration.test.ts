/**
 * The generic host integration contract, exercised through the real facade.
 *
 * These cases exist because the lifecycle a host needs is spread across
 * `capture/run.ts`, `capture/task.ts`, `distill/rules.ts` and
 * `protocol/knowledge.ts`, and a host reading those files can get three things
 * wrong without any test failing:
 *
 *  - it can pass a session id as `taskId`, so every question shares one
 *    corroboration identity and the store never activates a rule;
 *  - it can record a rating with its own reason vocabulary, then recall with a
 *    failure class as the filter, and never reach the rule it wrote;
 *  - it can assume a stored scope with fewer fields rejects a query carrying
 *    more, when the matching is deliberately asymmetric.
 *
 * The activation counts below (8 distinct tasks for an outcome code, 17 for a
 * down-rating with a reason) are arithmetic over the default policy:
 * `base prior 0.35`, `activationThreshold 0.6`, `minSupport 0.8`, an untested
 * item scored with empirical 0.5. If any of those constants moves, these tests
 * fail and the host integration guide has to be updated with them.
 */
import { describe, expect, it } from 'vitest';
import { fixedClock, mulberry32 } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { openMicroglia, type Microglia } from '../index.js';

const AT = 1_700_000_000_000;
const TASK = 'ticket.classify';

async function host(): Promise<{ mg: Microglia; store: EmbeddedMemory }> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  const mg = await openMicroglia({
    app: 'my-app',
    namespace: 'acme',
    store,
    clock: fixedClock(AT),
    random: mulberry32(11),
  });
  return { mg, store };
}

/**
 * One trace: open a task, run one attempt, complete, record one outcome.
 * `taskId` is the corroboration identity the guide tells the host to keep
 * stable per trace and distinct across traces.
 */
async function outcomeTrace(mg: Microglia, taskId: string): Promise<void> {
  const task = mg.openTask({ taskId, taskType: TASK });
  const run = task.begin({ attempt: 1, input: { question: `question for ${taskId}` } });
  await run.complete({ answer: `answer for ${taskId}` });
  await run.outcome(false, 'E_TIMEOUT');
  await task.complete({ status: 'abandoned', reasonCode: 'E_TIMEOUT' });
  await mg.distill();
}

async function ratingTrace(mg: Microglia, taskId: string, reason: string): Promise<void> {
  const task = mg.openTask({ taskId, taskType: TASK });
  const run = task.begin({ attempt: 1, input: { question: `question for ${taskId}` } });
  await run.complete({ answer: `answer for ${taskId}` });
  await run.rate('down', [reason]);
  await task.complete({ status: 'escalated' });
  await mg.distill();
}

const RECALL_TEXT = 'answers in this task are rejected avoid that failure mode E_TIMEOUT';

describe('activation needs distinct tasks, and the counts are arithmetic', () => {
  it('a negative outcome code activates on the eighth distinct task, not the seventh', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 7; i += 1) await outcomeTrace(mg, `trace-${i}`);
    const before = await mg.recall({ task: TASK, text: RECALL_TEXT, scope: { reasonCode: 'E_TIMEOUT' } });
    expect(before.ids).toEqual([]);
    await outcomeTrace(mg, 'trace-8');
    const after = await mg.recall({ task: TASK, text: RECALL_TEXT, scope: { reasonCode: 'E_TIMEOUT' } });
    expect(after.ids).toHaveLength(1);
    expect(after.rendered).toContain('E_TIMEOUT');
    await mg.close();
  });

  it('a down-rating with a reason activates on the seventeenth distinct task, not the sixteenth', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 16; i += 1) await ratingTrace(mg, `trace-${i}`, 'too_narrow');
    const before = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for too_narrow avoid that failure mode',
      scope: { reasonCode: 'too_narrow' },
    });
    expect(before.ids).toEqual([]);
    await ratingTrace(mg, 'trace-17', 'too_narrow');
    const after = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for too_narrow avoid that failure mode',
      scope: { reasonCode: 'too_narrow' },
    });
    expect(after.ids).toHaveLength(1);
    expect(after.rendered).toContain('too_narrow');
    await mg.close();
  });

  it('many attempts under one task id never corroborate', async () => {
    const { mg } = await host();
    // A host that passes its conversation id as the taskId: twenty attempts, one identity.
    const task = mg.openTask({ taskId: 'session-1', taskType: TASK });
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const run = task.begin({ attempt, input: { question: `question ${attempt}` } });
      await run.complete({ answer: `answer ${attempt}` });
      await run.outcome(false, 'E_TIMEOUT');
      await mg.distill();
    }
    const pack = await mg.recall({ task: TASK, text: RECALL_TEXT, scope: { reasonCode: 'E_TIMEOUT' } });
    expect(pack.ids).toEqual([]);
    await mg.close();
  });

  it('a clarification or an abstention activates on the second distinct task', async () => {
    for (const kind of ['clarify', 'abstain'] as const) {
      const { mg, store } = await host();
      for (let i = 1; i <= 2; i += 1) {
        const task = mg.openTask({ taskId: `trace-${i}`, taskType: TASK });
        const run = task.begin({ attempt: 1, input: { question: `question ${i}` } });
        await run.complete({ answer: `answer ${i}` });
        if (kind === 'clarify') await run.clarify('what is active?', 'ordered in the last 90 days');
        else await run.abstain('no source covers this');
        await mg.distill();
        const items = await store.listKnowledge({ namespace: 'acme', status: 'all' });
        const item = items.find((entry) => entry.kind === (kind === 'clarify' ? 'lexicon' : 'abstention'));
        expect(item?.status).toBe(i === 1 ? 'candidate' : 'active');
        expect(item?.trust).toBe(0.8);
      }
      await mg.close();
    }
  });
});

describe('scope matching is asymmetric, and the host reason reach gap', () => {
  it('a stored rule without schemaDigest still matches a query that carries one', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 8; i += 1) await outcomeTrace(mg, `trace-${i}`);
    const pack = await mg.recall({
      task: TASK,
      text: RECALL_TEXT,
      scope: { schemaDigest: 'sha256:abc', reasonCode: 'E_TIMEOUT' },
    });
    expect(pack.ids).toHaveLength(1);
    await mg.close();
  });

  it('a conflicting present reasonCode rejects the rule, which is the reach gap', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 17; i += 1) await ratingTrace(mg, `trace-${i}`, 'grader_bucket_b');
    // The rule is active and reachable when the reason matches.
    const direct = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for grader_bucket_b',
      scope: { reasonCode: 'grader_bucket_b' },
    });
    expect(direct.ids).toHaveLength(1);
    // A failure hook carrying its own closed vocabulary cannot reach it...
    const gapped = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for grader_bucket_b',
      scope: { reasonCode: 'E_TIMEOUT' },
    });
    expect(gapped.ids).toEqual([]);
    // ...unless it pre-recalls with the reasonCode dimension omitted.
    const fallback = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for grader_bucket_b',
      scope: { domain: 'billing' },
    });
    expect(fallback.rendered).toContain('grader_bucket_b');
    await mg.close();
  });

  it('reasonCodes closes the reach gap without a task-only pre-recall', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 17; i += 1) await ratingTrace(mg, `trace-${i}`, 'grader_bucket_b');
    // The failure hook carries its own closed class and lists the host reason it may accept.
    const reached = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for grader_bucket_b',
      scope: { reasonCode: 'E_TIMEOUT' },
      reasonCodes: ['grader_bucket_b'],
    });
    expect(reached.ids).toHaveLength(1);
    expect(reached.rendered).toContain('grader_bucket_b');
    // A code that is neither the exact filter nor listed stays rejected.
    const refused = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for grader_bucket_b',
      scope: { reasonCode: 'E_TIMEOUT' },
      reasonCodes: ['E_SCHEMA'],
    });
    expect(refused.ids).toEqual([]);
    await mg.close();
  });

  it('mapping a host reason to the failure class at record time closes the gap', async () => {
    const { mg } = await host();
    for (let i = 1; i <= 17; i += 1) await ratingTrace(mg, `trace-${i}`, 'E_TIMEOUT');
    const found = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for E_TIMEOUT',
      scope: { reasonCode: 'E_TIMEOUT' },
    });
    expect(found.ids).toHaveLength(1);
    const other = await mg.recall({
      task: TASK,
      text: 'answers in this task are rejected for E_TIMEOUT',
      scope: { reasonCode: 'E_SCHEMA' },
    });
    expect(other.ids).toEqual([]);
    await mg.close();
  });
});

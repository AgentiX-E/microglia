import { describe, expect, it } from 'vitest';
import {
  JUDGE_REPAIR_CONFIG,
  JUDGE_REPAIR_LIMITATIONS,
  JUDGE_REPAIR_SCHEMA,
  buildJudgeTailRepair,
  isJudgeTailItem,
  judgeRepairLines,
  planJudgeTailRepair,
  promptSha256,
  replayJudgeTailRepair,
  type JudgeTailRepairRecord,
  type RepairArmRecord,
  type RepairItemInput,
  type RepairMethod,
  type RepairPlannedItem,
  type RepairSource,
  type RepairSourceItem,
} from '../judge-tail-repair.js';

function sourceItem(
  id: string,
  verdict: 'yes' | 'no' | 'unparsed',
  options: { readonly parsed?: boolean; readonly reply?: string; readonly tokens?: number } = {},
): RepairSourceItem {
  const tail = verdict === 'unparsed';
  return {
    id,
    parsed: options.parsed ?? true,
    judgeVerdict: verdict,
    judgeReply: options.reply ?? (tail ? '' : verdict),
    judgeCompletionTokens: options.tokens ?? (tail ? 512 : 12),
    judgePromptSha256: `sha-${id}`,
    candidate: `cand-${id}`,
  };
}

function sources(): readonly RepairSource[] {
  return [
    {
      id: 'a1',
      arm: 'arm-one',
      record: 'rec-one',
      tasks: 10,
      storedYes: 6,
      items: [sourceItem('t1', 'unparsed'), sourceItem('c2', 'yes'), sourceItem('c3', 'no'), sourceItem('c1', 'yes')],
    },
    {
      id: 'a2',
      arm: 'arm-two',
      record: 'rec-two',
      tasks: 10,
      storedYes: 7,
      items: [sourceItem('u1', 'unparsed'), sourceItem('d1', 'yes'), sourceItem('d3', 'no'), sourceItem('d2', 'no')],
    },
    {
      id: 'a3',
      arm: 'arm-three',
      record: 'rec-three',
      tasks: 10,
      storedYes: 5,
      items: [sourceItem('e1', 'yes'), sourceItem('e2', 'no')],
    },
  ];
}

function arms(plan: readonly RepairPlannedItem[]): RepairArmRecord[] {
  return sources().map((source) => ({
    id: source.id,
    arm: source.arm,
    record: source.record,
    tasks: source.tasks,
    storedYes: source.storedYes,
    tails: plan.filter((planned) => planned.arm === source.id && planned.kind === 'tail').length,
    controls: plan.filter((planned) => planned.arm === source.id && planned.kind === 'control').length,
  }));
}

type ReplyRule = (planned: RepairPlannedItem, method: RepairMethod) => string;

/** Default replies: every method resolves tails yes and keeps every control's stored verdict. */
const baseReplies: ReplyRule = (planned) => (planned.kind === 'tail' ? 'yes' : planned.storedVerdict);

function itemsFor(
  plan: readonly RepairPlannedItem[],
  replies: ReplyRule = baseReplies,
  band: 'peak' | 'off_peak' = 'off_peak',
): RepairItemInput[] {
  const items: RepairItemInput[] = [];
  let index = 0;
  for (const method of ['thinking-off-512', 'thinking-on-2048'] as const) {
    for (const planned of plan) {
      items.push({
        arm: planned.arm,
        taskId: planned.taskId,
        kind: planned.kind,
        storedVerdict: planned.storedVerdict,
        method,
        promptSha256: planned.promptSha256,
        reply: replies(planned, method),
        usage: { promptTokens: 700, cachedTokens: index === 0 ? 100 : 0, completionTokens: 24 },
        band: index === 0 ? band : 'off_peak',
        calls: 1,
      });
      index += 1;
    }
  }
  return items;
}

function baseRecord(
  replies: ReplyRule = baseReplies,
  band: 'peak' | 'off_peak' = 'off_peak',
): JudgeTailRepairRecord {
  const plan = planJudgeTailRepair(sources());
  return buildJudgeTailRepair({
    model: 'deepseek-flash',
    ceiling: { calls: 160, cny: 0.2 },
    stop: 'completed',
    sources: arms(plan),
    pair: { primary: 'a1', treatment: 'a2' },
    items: itemsFor(plan, replies, band),
  });
}

describe('isJudgeTailItem', () => {
  it('accepts only an unparsed verdict with an empty reply at the 512 cap', () => {
    expect(isJudgeTailItem(sourceItem('x', 'unparsed'))).toBe(true);
    expect(isJudgeTailItem(sourceItem('x', 'yes'))).toBe(false);
    expect(isJudgeTailItem(sourceItem('x', 'unparsed', { parsed: false }))).toBe(false);
    expect(isJudgeTailItem(sourceItem('x', 'unparsed', { reply: 'maybe' }))).toBe(false);
    expect(isJudgeTailItem(sourceItem('x', 'unparsed', { tokens: 400 }))).toBe(false);
    expect(isJudgeTailItem(sourceItem('x', 'unparsed', { tokens: 512, reply: '' }))).toBe(true);
  });
});

describe('planJudgeTailRepair', () => {
  it('plans every tail sorted by task id and one yes and one no control per source', () => {
    const plan = planJudgeTailRepair(sources());
    expect(plan.map((planned) => `${planned.arm}:${planned.kind}:${planned.taskId}`)).toEqual([
      'a1:tail:t1',
      'a1:control:c1',
      'a1:control:c3',
      'a2:tail:u1',
      'a2:control:d1',
      'a2:control:d2',
      'a3:control:e1',
      'a3:control:e2',
    ]);
    expect(plan[0]).toEqual({
      arm: 'a1',
      taskId: 't1',
      kind: 'tail',
      storedVerdict: 'unparsed',
      promptSha256: 'sha-t1',
      candidate: 'cand-t1',
    });
  });

  it('sorts multiple tails into a stable order', () => {
    const source: RepairSource = {
      id: 's',
      arm: 'arm',
      record: 'rec',
      tasks: 5,
      storedYes: 2,
      items: [
        sourceItem('z', 'unparsed'),
        sourceItem('m', 'unparsed'),
        sourceItem('b', 'yes'),
        sourceItem('a', 'no'),
        sourceItem('q', 'yes'),
      ],
    };
    const plan = planJudgeTailRepair([source]);
    expect(plan.map((planned) => planned.taskId)).toEqual(['m', 'z', 'b', 'a']);
  });

  it('refuses an empty source list', () => {
    expect(() => planJudgeTailRepair([])).toThrow('at least one source is required');
  });

  it('refuses duplicate source arms and invalid task counts', () => {
    const source = sources()[0] as RepairSource;
    expect(() => planJudgeTailRepair([source, source])).toThrow('duplicate source arm a1');
    expect(() => planJudgeTailRepair([{ ...source, tasks: 0 }])).toThrow('invalid task count');
    expect(() => planJudgeTailRepair([{ ...source, tasks: 1.5 }])).toThrow('invalid task count');
  });

  it('refuses duplicate task ids in a source', () => {
    const source = sources()[0] as RepairSource;
    const copy = { ...(source.items[0] as RepairSourceItem), id: 'c1' };
    expect(() => planJudgeTailRepair([{ ...source, items: [...source.items, copy] }])).toThrow('duplicate task c1');
  });

  it('refuses a source without a non-tail yes control or without a no control', () => {
    const source = sources()[2] as RepairSource;
    expect(() =>
      planJudgeTailRepair([{ ...source, items: [sourceItem('e1', 'yes'), sourceItem('e2', 'yes')] }]),
    ).toThrow('no non-tail no control');
    expect(() =>
      planJudgeTailRepair([{ ...source, items: [sourceItem('e1', 'no'), sourceItem('e2', 'no')] }]),
    ).toThrow('no non-tail yes control');
  });
});

describe('buildJudgeTailRepair', () => {
  it('summarises both methods, repairs the claimed arm and prefers the cheaper qualifying method', () => {
    const record = baseRecord(baseReplies, 'peak');
    expect(record.schema).toBe(JUDGE_REPAIR_SCHEMA);
    expect(record.config).toEqual(JUDGE_REPAIR_CONFIG);
    expect(record.limitations).toEqual(JUDGE_REPAIR_LIMITATIONS);
    expect(record.methods.map((method) => method.method)).toEqual(['thinking-off-512', 'thinking-on-2048']);
    for (const method of record.methods) {
      expect(method.tailItems).toBe(2);
      expect(method.tailYes).toBe(2);
      expect(method.tailNo).toBe(0);
      expect(method.tailUnparsed).toBe(0);
      expect(method.tailResolved).toBe(2);
      expect(method.tailResolution).toBe(1);
      expect(method.controlItems).toBe(6);
      expect(method.controlAgree).toBe(6);
      expect(method.controlDisagree).toBe(0);
      expect(method.controlAgreement).toBe(1);
      expect(method.controlFlips).toEqual([]);
      expect(method.calls).toBe(8);
      expect(method.cny).toBeGreaterThan(0);
    }
    expect(record.items[0]?.band).toBe('peak');
    expect(record.items[0]?.usd).toBeGreaterThan(0);
    expect(record.items[8]?.verdict).toBe('yes');
    expect(record.repaired.arms.map((arm) => [arm.id, arm.storedCorrect, arm.tailYes, arm.repairedCorrect, arm.repairedAccuracyPp])).toEqual([
      ['a1', 6, 1, 7, 70],
      ['a2', 7, 1, 8, 80],
      ['a3', 5, 0, 5, 50],
    ]);
    expect(record.repaired.pair).toEqual({
      primary: 'a1',
      treatment: 'a2',
      baselineStored: 6,
      treatmentStored: 7,
      deltaStoredPp: 10,
      baselineRepaired: 7,
      treatmentRepaired: 8,
      deltaRepairedPp: 10,
    });
    expect(record.verdict).toMatchObject({
      tailResolutionA: true,
      tailResolutionB: true,
      controlAgreementA: true,
      controlAgreementB: true,
      prefer: 'thinking-off-512',
      repairRecommended: true,
      dispatchRecommended: false,
    });
    expect(record.verdict.reason).toContain('prefer thinking-off-512');
    expect(record.cost).toEqual({
      calls: 16,
      cny: Math.round(record.items.reduce((sum, item) => sum + item.cny, 0) * 1_000_000) / 1_000_000,
    });
  });

  it('prefers the thinking-on method when method A flips controls', () => {
    const record = baseRecord((planned, method) => {
      if (planned.kind === 'tail') return 'yes';
      if (method === 'thinking-off-512') {
        return planned.storedVerdict === 'yes' ? 'no' : 'yes';
      }
      return planned.storedVerdict;
    });
    const a = record.methods[0];
    const b = record.methods[1];
    expect(a?.controlAgree).toBe(0);
    expect(a?.controlDisagree).toBe(6);
    expect(a?.controlAgreement).toBe(0);
    expect(a?.controlFlips).toHaveLength(6);
    expect(a?.controlFlips[0]).toEqual({ arm: 'a1', taskId: 'c1', stored: 'yes', repaired: 'no' });
    expect(a?.controlFlips[1]).toEqual({ arm: 'a1', taskId: 'c3', stored: 'no', repaired: 'yes' });
    expect(b?.controlAgreement).toBe(1);
    expect(record.verdict).toMatchObject({
      controlAgreementA: false,
      controlAgreementB: true,
      prefer: 'thinking-on-2048',
      repairRecommended: true,
    });
  });

  it('reports no preference and leaves the board stored when neither method qualifies', () => {
    const none = baseRecord((planned, method) => {
      if (planned.kind === 'tail') return method === 'thinking-off-512' ? 'maybe' : 'yes';
      return method === 'thinking-off-512' ? planned.storedVerdict : planned.storedVerdict === 'yes' ? 'no' : 'yes';
    });
    expect(none.methods[0]).toMatchObject({ tailResolved: 0, tailUnparsed: 2, tailResolution: 0, controlAgreement: 1 });
    expect(none.methods[1]).toMatchObject({ tailYes: 2, tailResolution: 1, controlAgreement: 0 });
    expect(none.verdict).toMatchObject({
      tailResolutionA: false,
      tailResolutionB: true,
      controlAgreementA: true,
      controlAgreementB: false,
      prefer: 'none',
      repairRecommended: false,
    });
    expect(none.repaired.arms.map((arm) => [arm.tailYes, arm.repairedCorrect])).toEqual([
      [0, 6],
      [0, 7],
      [0, 5],
    ]);
    expect(none.repaired.pair.deltaRepairedPp).toBe(10);
  });

  it('counts unparsed tail replies separately and reopens the numerator', () => {
    const record = baseRecord((planned, method) => {
      if (planned.kind === 'tail') return method === 'thinking-off-512' ? 'maybe' : '';
      return planned.storedVerdict;
    });
    expect(record.methods[0]).toMatchObject({ tailYes: 0, tailNo: 0, tailUnparsed: 2, tailResolved: 0 });
    expect(record.methods[1]).toMatchObject({ tailUnparsed: 2, tailResolved: 0 });
    expect(record.verdict.prefer).toBe('none');
  });

  it('handles a record with no tail items at all without dividing by zero', () => {
    const noTails: RepairSource[] = sources().map((source) => ({
      ...source,
      items: source.items.filter((item) => !isJudgeTailItem(item)),
    }));
    const plan = planJudgeTailRepair(noTails);
    const armsNoTails: RepairArmRecord[] = noTails.map((source) => ({
      id: source.id,
      arm: source.arm,
      record: source.record,
      tasks: source.tasks,
      storedYes: source.storedYes,
      tails: 0,
      controls: 2,
    }));
    const record = buildJudgeTailRepair({
      model: 'deepseek-flash',
      ceiling: { calls: 160, cny: 0.2 },
      stop: 'completed',
      sources: armsNoTails,
      pair: { primary: 'a1', treatment: 'a2' },
      items: itemsFor(plan),
    });
    expect(record.methods[0]).toMatchObject({ tailItems: 0, tailResolved: 0, tailResolution: 0 });
    expect(record.verdict).toMatchObject({ tailResolutionA: false, tailResolutionB: false, prefer: 'none' });
    expect(record.repaired.arms.map((arm) => arm.repairedCorrect)).toEqual([6, 7, 5]);
  });

  it('refuses duplicate arms and a malformed pair', () => {
    const plan = planJudgeTailRepair(sources());
    const armList = arms(plan);
    const input = {
      model: 'deepseek-flash',
      ceiling: { calls: 160, cny: 0.2 },
      stop: 'completed' as const,
      sources: armList,
      pair: { primary: 'a1', treatment: 'a2' },
      items: itemsFor(plan),
    };
    expect(() => buildJudgeTailRepair({ ...input, sources: [...armList, armList[0] as RepairArmRecord] })).toThrow(
      'duplicate arm a1',
    );
    expect(() => buildJudgeTailRepair({ ...input, pair: { primary: 'nope', treatment: 'a2' } })).toThrow(
      'pair must name two different planned arms',
    );
    expect(() => buildJudgeTailRepair({ ...input, pair: { primary: 'a1', treatment: 'nope' } })).toThrow(
      'pair must name two different planned arms',
    );
    expect(() => buildJudgeTailRepair({ ...input, pair: { primary: 'a1', treatment: 'a1' } })).toThrow(
      'pair must name two different planned arms',
    );
  });

  it('refuses items outside the plan, unknown methods, duplicates and misplaced stored verdicts', () => {
    const plan = planJudgeTailRepair(sources());
    const input = {
      model: 'deepseek-flash',
      ceiling: { calls: 160, cny: 0.2 },
      stop: 'completed' as const,
      sources: arms(plan),
      pair: { primary: 'a1', treatment: 'a2' },
      items: itemsFor(plan),
    };
    const first = input.items[0] as RepairItemInput;
    expect(() => buildJudgeTailRepair({ ...input, items: [...input.items, { ...first, arm: 'ghost' }] })).toThrow(
      'item arm ghost is not planned',
    );
    expect(() =>
      buildJudgeTailRepair({ ...input, items: [...input.items, { ...first, method: 'weird' as RepairMethod }] }),
    ).toThrow('unknown method weird');
    expect(() => buildJudgeTailRepair({ ...input, items: [...input.items, first] })).toThrow('duplicate item');
    expect(() =>
      buildJudgeTailRepair({ ...input, items: [...input.items, { ...first, taskId: 'new-task', storedVerdict: 'yes' }] }),
    ).toThrow('must be stored unparsed');
    const control = input.items.find((item) => item.kind === 'control') as RepairItemInput;
    expect(() =>
      buildJudgeTailRepair({
        ...input,
        items: [...input.items, { ...control, taskId: 'new-control', storedVerdict: 'unparsed' }],
      }),
    ).toThrow('must be stored yes or no');
  });

  it('refuses arm counts and control signatures that disagree with the plan', () => {
    const plan = planJudgeTailRepair(sources());
    const input = {
      model: 'deepseek-flash',
      ceiling: { calls: 160, cny: 0.2 },
      stop: 'completed' as const,
      sources: arms(plan),
      pair: { primary: 'a1', treatment: 'a2' },
      items: itemsFor(plan),
    };
    const wrongTails = input.sources.map((arm) => (arm.id === 'a1' ? { ...arm, tails: 2 } : arm));
    expect(() => buildJudgeTailRepair({ ...input, sources: wrongTails })).toThrow('tail count disagrees');
    const wrongControls = input.sources.map((arm) => (arm.id === 'a3' ? { ...arm, controls: 3 } : arm));
    expect(() => buildJudgeTailRepair({ ...input, sources: wrongControls })).toThrow('control count disagrees');
    const a3Control = input.items.find((item) => item.arm === 'a3' && item.kind === 'control') as RepairItemInput;
    const bothYes = input.items.map((item) =>
      item.arm === 'a3' && item.kind === 'control' ? { ...item, storedVerdict: 'yes' as const } : item,
    );
    expect(a3Control.storedVerdict).toBe('yes');
    expect(() => buildJudgeTailRepair({ ...input, items: bothYes })).toThrow('needs one yes and one no control');
  });
});

describe('replayJudgeTailRepair and judgeRepairLines', () => {
  it('replays a record to itself and refuses a drifted reply or bill', () => {
    const record = baseRecord();
    expect(replayJudgeTailRepair(record)).toEqual(record);
    const drifted: JudgeTailRepairRecord = {
      ...record,
      items: record.items.map((item, index) => (index === 0 ? { ...item, reply: 'no' } : item)),
    };
    expect(() => replayJudgeTailRepair(drifted)).toThrow('replay does not reproduce the stored record');
    const billed: JudgeTailRepairRecord = {
      ...record,
      items: record.items.map((item, index) => (index === 0 ? { ...item, cny: item.cny + 1 } : item)),
    };
    expect(() => replayJudgeTailRepair(billed)).toThrow('replay does not reproduce the stored record');
  });

  it('renders the readback lines', () => {
    const lines = judgeRepairLines(baseRecord());
    expect(lines[0]).toBe('metric judge-tail-repair@tail-resolution-and-control-agreement@deepseek-flash/1');
    expect(lines[1]).toContain('cost calls 16 cny');
    expect(lines[2]).toContain('method thinking-off-512 tails resolved 2/2');
    expect(lines[3]).toContain('method thinking-on-2048 tails resolved 2/2');
    expect(lines[4]).toContain('repaired a2 7 -> 8 (+1 tail yes) 80 pp');
    expect(lines[5]).toContain('pair a1 -> a2 stored 6 -> 7 (10 pp) repaired 7 -> 8 (10 pp)');
    expect(lines[6]).toContain('verdict prefer thinking-off-512 repairRecommended true');
  });

  it('hashes prompts deterministically', () => {
    expect(promptSha256('hello')).toBe(promptSha256('hello'));
    expect(promptSha256('hello')).not.toBe(promptSha256('hello!'));
    expect(promptSha256('hello')).toHaveLength(64);
  });
});

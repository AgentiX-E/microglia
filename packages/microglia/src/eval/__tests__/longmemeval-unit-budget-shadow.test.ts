import { describe, expect, it } from 'vitest';
import {
  LME_UNIT_SHADOW_METRIC,
  LME_UNIT_SHADOW_SCHEMA,
  UNIT_SHADOW_BASELINE,
  UNIT_SHADOW_CONFIGS,
  UNIT_SHADOW_FIXTURE_REL,
  buildUnitShadowRecord,
  checkUnitShadowRecord,
  deriveUnitShadowFixture,
  unitShadowLines,
  validateUnitShadowFixture,
  type UnitShadowRecord,
} from '../longmemeval-unit-budget-shadow.js';
import {
  LME_LEVER_SHADOW_FIXTURE_SCHEMA,
  LEVER_SHADOW_GATES,
  type LeverShadowConfig,
  type LeverShadowConfigRows,
  type LeverShadowCounts,
  type LeverShadowFixture,
  type LeverShadowTaskRow,
} from '../longmemeval-lever-shadow.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { LME_FACT_LOCUS_SCHEMA, type LmeFactLocusTask } from '../longmemeval-fact-locus.js';
import { tokenHash } from '../longmemeval-fact-coverage.js';

type Cls = 'full' | 'truncated' | 'unretGold' | 'unretOther' | 'computed' | 'numeric' | 'unscored';

const COUNTS: Readonly<Record<Cls, LeverShadowCounts>> = {
  full: [1, 0, 0, 0, 0, 0],
  truncated: [0, 1, 0, 0, 0, 0],
  unretGold: [0, 0, 1, 0, 0, 0],
  unretOther: [0, 0, 0, 1, 0, 0],
  computed: [0, 0, 0, 0, 1, 0],
  numeric: [0, 0, 0, 0, 0, 1],
  unscored: [0, 0, 0, 0, 0, 0],
};

function rowFor(id: string, cls: Cls, extras: Partial<LeverShadowTaskRow> = {}): LeverShadowTaskRow {
  return {
    id,
    scored: cls !== 'unscored',
    counts: COUNTS[cls],
    chars: 100,
    hits: 10,
    units: 5,
    goldVisible: true,
    goldRank: 1,
    ...extras,
  };
}

function templateOf(name: string): LeverShadowConfig {
  const template = UNIT_SHADOW_CONFIGS.find((config) => config.name === name);
  if (template === undefined) throw new Error(`no config ${name}`);
  return template;
}

function configRows(name: string, rows: readonly LeverShadowTaskRow[]): LeverShadowConfigRows {
  return { ...templateOf(name), tasks: rows };
}

function fixtureOf(
  configs: readonly LeverShadowConfigRows[],
  overrides: { readonly rows?: readonly { readonly id: string; readonly taskClass: string }[] } = {},
): LeverShadowFixture {
  return {
    schema: LME_LEVER_SHADOW_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S (cleaned release, 500-task official split)', tasks: 4, releaseSha256: 'a'.repeat(64) },
    provenance: {
      releaseSha256: 'a'.repeat(64),
      locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
      locusSha256: 'b'.repeat(64),
      baselinePath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
      baselineSha256: 'c'.repeat(64),
    },
    baseline: {
      record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
      arm: 'cortex-notes-window-stem-time-budget48k',
      sha256: 'c'.repeat(64),
      tasks: 4,
      scored: 3,
      correct: 2,
      accuracyPp: 66.67,
      accuracyByClass: {
        truncated: { tasks: 1, accuracyPp: 0 },
        unretGold: { tasks: 0, accuracyPp: 0 },
        unretOther: { tasks: 0, accuracyPp: 0 },
        computed: { tasks: 0, accuracyPp: 0 },
        numeric: { tasks: 1, accuracyPp: 100 },
        full: { tasks: 1, accuracyPp: 100 },
      },
      rows: overrides.rows ?? [
        { id: 't1', taskClass: 'full' },
        { id: 't2', taskClass: 'truncated' },
        { id: 't3', taskClass: 'numeric' },
        { id: 't4', taskClass: 'unscored' },
      ],
    },
    configs,
  };
}

function baseRows(): LeverShadowTaskRow[] {
  return [
    rowFor('t1', 'full'),
    rowFor('t2', 'truncated', { goldVisible: false, goldRank: 0, chars: 0 }),
    rowFor('t3', 'numeric', { goldRank: 3 }),
    rowFor('t4', 'unscored', { goldVisible: false, goldRank: 0 }),
  ];
}

function standardConfigs(): LeverShadowConfigRows[] {
  return [
    configRows(UNIT_SHADOW_BASELINE, baseRows()),
    configRows('window-1600-limit96', baseRows()),
    configRows('window-800-limit96', baseRows()),
    configRows('window-400-limit192', baseRows()),
    configRows('window-200-limit384', baseRows()),
    configRows('window-3200-limit24', baseRows()),
  ];
}

const SOURCE = { path: UNIT_SHADOW_FIXTURE_REL, sha256: 'd'.repeat(64) };

describe('unit-budget shadow configuration', () => {
  it('registers six configurations at the unchanged 48k budget', () => {
    expect(UNIT_SHADOW_CONFIGS).toHaveLength(6);
    expect(UNIT_SHADOW_CONFIGS[0]!.name).toBe(UNIT_SHADOW_BASELINE);
    expect(UNIT_SHADOW_CONFIGS[0]!.preset).toBe('cortex-notes-window-stem-time-budget48k');
    expect(UNIT_SHADOW_CONFIGS.map((config) => config.windowChars)).toEqual([1600, 1600, 800, 400, 200, 3200]);
    expect(UNIT_SHADOW_CONFIGS.map((config) => config.limit)).toEqual([48, 96, 96, 192, 384, 24]);
    expect(UNIT_SHADOW_CONFIGS.every((config) => config.maxChars === 48000)).toBe(true);
    expect(LME_UNIT_SHADOW_METRIC).toBe('longmemeval-unit-budget-shadow@write-unit-budget@zero-call/1');
  });

  it('accepts a fixture whose configs match the registered list', () => {
    const fixture = fixtureOf(standardConfigs());
    expect(validateUnitShadowFixture(fixture)).toBe(fixture);
  });

  it('rejects a fixture with a different config list', () => {
    const configs = standardConfigs();
    const shifted = [configs[0]!, { ...configs[1]!, limit: 95 }, ...configs.slice(2)];
    expect(() => validateUnitShadowFixture(fixtureOf(shifted))).toThrow(
      'fixture configs do not match the R504 registered list',
    );
  });

  it('rejects a fixture that is not in the shared fixture format', () => {
    expect(() => validateUnitShadowFixture({ schema: 'other' })).toThrow();
  });
});

describe('unit-budget shadow record', () => {
  it('summarises every configuration against the baseline', () => {
    const record = buildUnitShadowRecord(fixtureOf(standardConfigs()), SOURCE);
    expect(record.schema).toBe(LME_UNIT_SHADOW_SCHEMA);
    expect(record.metric).toBe(LME_UNIT_SHADOW_METRIC);
    expect(record.configs).toHaveLength(6);
    const base = record.configs[0]!;
    expect(base.name).toBe(UNIT_SHADOW_BASELINE);
    expect(base.taskVector).toBe('1/0/0/0/1/1');
    expect(base.projectedAccuracyPp).toBe(66.67);
    expect(base.projectedDeltaPp).toBe(0);
    expect(base.charsRatio).toBe(1);
    expect(base.meanChars).toBe(75);
    expect(base.emptyPacks).toBe(1);
    expect(base.goldVisible).toBe(2);
    expect(base.goldAtHead).toBe(1);
    expect(base.meanGoldDose).toBe(1);
    expect(base.qualifies).toBe(false);
    expect(record.baseline.agreementPp).toBe(100);
    expect(record.baseline.mismatches).toBe(0);
    expect(record.verdict.baselineReproduces).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.projectedTreatmentCny).toBe(3);
    expect(record.verdict.projectedPairCny).toBe(4.03);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
  });

  it('counts recovered truncated tasks and lost full tasks', () => {
    const configs = standardConfigs();
    const changed = baseRows();
    changed[0] = rowFor('t1', 'truncated');
    changed[1] = rowFor('t2', 'full');
    configs[2] = configRows('window-800-limit96', changed);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    const summary = record.configs[2]!;
    expect(summary.recoveredTruncated).toBe(1);
    expect(summary.baseTruncated).toBe(1);
    expect(summary.recoveryShare).toBe(1);
    expect(summary.lostFull).toBe(1);
    expect(summary.baseFullKept).toBe(0);
    expect(summary.netFull).toBe(0);
    expect(summary.projectedDeltaPp).toBe(0);
  });

  it('marks a candidate that clears the gate as qualifying and picks it', () => {
    const configs = standardConfigs();
    const lifted = baseRows();
    lifted[1] = rowFor('t2', 'full', { goldVisible: false, goldRank: 0, chars: 0 });
    configs[3] = configRows('window-400-limit192', lifted);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    const summary = record.configs[3]!;
    expect(summary.taskVector).toBe('0/0/0/0/1/2');
    expect(summary.projectedAccuracyPp).toBe(100);
    expect(summary.projectedDeltaPp).toBe(33.33);
    expect(summary.netFull).toBe(1);
    expect(summary.qualifies).toBe(true);
    expect(record.verdict.bestConfig).toBe('window-400-limit192');
    expect(record.verdict.bestDeltaPp).toBe(33.33);
    expect(record.verdict.projectedTreatmentCny).toBe(3);
    expect(record.verdict.projectedPairCny).toBe(4.03);
  });

  it('breaks a delta tie on the lower prompt ratio', () => {
    const configs = standardConfigs();
    const lifted = baseRows();
    lifted[1] = rowFor('t2', 'full', { goldVisible: false, goldRank: 0, chars: 0 });
    configs[2] = configRows('window-800-limit96', lifted.map((row) => ({ ...row, chars: 200 })));
    configs[3] = configRows('window-400-limit192', lifted);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    expect(record.configs[2]!.projectedDeltaPp).toBe(record.configs[3]!.projectedDeltaPp);
    expect(record.configs[3]!.charsRatio).toBeLessThan(record.configs[2]!.charsRatio);
    expect(record.verdict.bestConfig).toBe('window-400-limit192');
  });

  it('keeps the earlier configuration when delta and ratio tie', () => {
    const configs = standardConfigs();
    const lifted = baseRows();
    lifted[1] = rowFor('t2', 'full', { goldVisible: false, goldRank: 0, chars: 0 });
    configs[2] = configRows('window-800-limit96', lifted);
    configs[3] = configRows('window-400-limit192', lifted);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    expect(record.configs[2]!.charsRatio).toBe(record.configs[3]!.charsRatio);
    expect(record.verdict.bestConfig).toBe('window-800-limit96');
  });

  it('handles a configuration with no scored task and no gold', () => {
    const configs = standardConfigs();
    configs[2] = configRows('window-800-limit96', [
      rowFor('t1', 'unscored', { goldVisible: false, goldRank: 0 }),
      rowFor('t2', 'unscored', { goldVisible: false, goldRank: 0 }),
      rowFor('t3', 'unscored', { goldVisible: false, goldRank: 0 }),
      rowFor('t4', 'unscored', { goldVisible: false, goldRank: 0 }),
    ]);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    const summary = record.configs[2]!;
    expect(summary.projectedAccuracyPp).toBe(0);
    expect(summary.goldVisible).toBe(0);
    expect(summary.meanGoldDose).toBe(0);
    expect(summary.coveragePp).toBe(0);
    expect(summary.taskVector).toBe('0/0/0/0/0/0');
  });

  it('handles an empty baseline without scoring', () => {
    const configs = standardConfigs();
    const empty = [
      rowFor('t1', 'unscored', { goldVisible: false, goldRank: 0, chars: 0 }),
      rowFor('t2', 'unscored', { goldVisible: false, goldRank: 0, chars: 0 }),
      rowFor('t3', 'unscored', { goldVisible: false, goldRank: 0, chars: 0 }),
      rowFor('t4', 'unscored', { goldVisible: false, goldRank: 0, chars: 0 }),
    ];
    for (const [index, config] of configs.entries()) configs[index] = { ...config, tasks: empty };
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    expect(record.configs[0]!.projectedAccuracyPp).toBe(0);
    expect(record.configs[0]!.charsRatio).toBe(0);
    expect(record.configs[1]!.projectedDeltaPp).toBe(0);
  });

  it('counts baseline mismatches against the shadow replay', () => {
    const configs = standardConfigs();
    configs[0] = configRows(UNIT_SHADOW_BASELINE, [
      rowFor('t1', 'truncated'),
      rowFor('t2', 'truncated', { goldVisible: false, goldRank: 0, chars: 0 }),
      rowFor('t3', 'numeric', { goldRank: 3 }),
      rowFor('t4', 'unscored', { goldVisible: false, goldRank: 0 }),
    ]);
    const record = buildUnitShadowRecord(fixtureOf(configs), SOURCE);
    expect(record.baseline.agreementPp).toBe(75);
    expect(record.baseline.mismatches).toBe(1);
    expect(record.verdict.baselineReproduces).toBe(false);
  });

  it('refuses a fixture without the baseline configuration', () => {
    const configs = standardConfigs().slice(1);
    expect(() => buildUnitShadowRecord(fixtureOf(configs), SOURCE)).toThrow(
      `fixture has no baseline config ${UNIT_SHADOW_BASELINE}`,
    );
  });

  it('refuses a fixture with only the baseline configuration', () => {
    expect(() => buildUnitShadowRecord(fixtureOf([standardConfigs()[0]!]), SOURCE)).toThrow(
      'fixture has no candidate config beside the baseline',
    );
  });
});

describe('unit-budget shadow check and lines', () => {
  it('recomputes the record from its inputs', () => {
    const fixture = fixtureOf(standardConfigs());
    const record = buildUnitShadowRecord(fixture, SOURCE);
    expect(() => checkUnitShadowRecord(record, fixture, SOURCE)).not.toThrow();
  });

  it('rejects a drifted record, a wrong schema and a wrong source', () => {
    const fixture = fixtureOf(standardConfigs());
    const record = buildUnitShadowRecord(fixture, SOURCE);
    const drifted: UnitShadowRecord = { ...record, verdict: { ...record.verdict, bestDeltaPp: 1 } };
    expect(() => checkUnitShadowRecord(drifted, fixture, SOURCE)).toThrow('record drifted from inputs');
    expect(() => checkUnitShadowRecord({ ...record, schema: 'other' }, fixture, SOURCE)).toThrow('schema mismatch');
    expect(() => checkUnitShadowRecord(record, fixture, { ...SOURCE, sha256: 'e'.repeat(64) })).toThrow(
      'source sha256 mismatch',
    );
  });

  it('prints one line per configuration, the gates, the verdict and the cost', () => {
    const record = buildUnitShadowRecord(fixtureOf(standardConfigs()), SOURCE);
    const lines = unitShadowLines(record);
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe(`metric: ${LME_UNIT_SHADOW_METRIC}`);
    expect(lines[1]).toContain('shadow agreement 100 pp (0 mismatches)');
    expect(lines[2]).toContain(`config ${UNIT_SHADOW_BASELINE} (window 1600 limit 48 maxChars 48000)`);
    expect(lines[2]).toContain('qualifies false');
    expect(lines[7]).toContain('config window-3200-limit24 (window 3200 limit 24 maxChars 48000)');
    expect(lines[8]).toContain(`delta ${LEVER_SHADOW_GATES.deltaGatePp} pp`);
    expect(lines[9]).toContain('dispatch false');
    expect(lines[10]).toBe('cost: CNY 0, 0 calls');
  });

  it('prints a qualifying candidate as true', () => {
    const configs = standardConfigs();
    const lifted = baseRows();
    lifted[1] = rowFor('t2', 'full', { goldVisible: false, goldRank: 0, chars: 0 });
    configs[3] = configRows('window-400-limit192', lifted);
    const lines = unitShadowLines(buildUnitShadowRecord(fixtureOf(configs), SOURCE));
    expect(lines[5]).toContain('qualifies true');
  });
});

function laneRow(
  id: string,
  questionType: string,
  question: string,
  sessions: readonly { readonly id: string; readonly text: string }[],
): Record<string, unknown> {
  return {
    question_id: id,
    question_type: questionType,
    question,
    question_date: '2023/05/28',
    answer: 'the answer',
    answer_session_ids: [sessions[0]!.id],
    haystack_session_ids: sessions.map((session) => session.id),
    haystack_dates: sessions.map(() => '2023/05/28 (Sun) 18:12'),
    haystack_sessions: sessions.map((session) => [{ role: 'user', content: session.text }]),
  };
}

function locusTaskOf(
  id: string,
  type: string,
  answerSessions: readonly string[],
  tokens: readonly { readonly token: string; readonly numeric?: boolean; readonly sessions: readonly string[] }[],
  abstention = false,
): LmeFactLocusTask {
  return {
    id,
    type,
    answerSessions,
    abstention,
    tokens: tokens.map((token) => ({
      hash: tokenHash(token.token),
      numeric: token.numeric === true,
      sessions: token.sessions,
    })),
  };
}

async function deriveSample(): Promise<LeverShadowFixture> {
  const full = [
    laneRow('q1', 'single-session-user', 'kitchen drawer', [
      { id: 's1', text: 'I left the kitchen keys in the drawer.' },
      { id: 's2', text: 'unrelated noise about the weather' },
    ]),
    laneRow('q2', 'single-session-preference', 'green tea', [
      { id: 's3', text: 'I like green tea in the morning.' },
    ]),
    laneRow('q3_abs', 'multi-session', 'unknown', [{ id: 's4', text: 'nothing to see here' }]),
  ];
  const locus = {
    schema: LME_FACT_LOCUS_SCHEMA,
    config: {},
    dataset: { name: 'LongMemEval-S', tasks: 3, releaseSha256: 'a'.repeat(64) },
    primary: 'p',
    treatment: 'q',
    arms: [],
    tasks: [
      locusTaskOf('q1', 'single-session-user', ['s1'], [
        { token: 'kitchen', sessions: ['s1'] },
        { token: 'zebra', sessions: [] },
        { token: '42', numeric: true, sessions: [] },
      ]),
      locusTaskOf('q2', 'single-session-preference', ['s3'], []),
      locusTaskOf('q3_abs', 'multi-session', ['s4'], [{ token: 'nothing', sessions: ['s4'] }], true),
    ],
  };
  const baseline = {
    schema: MEMORY_LANE_DISPATCH_SCHEMA,
    lane: 'longmemeval-s',
    arm: 'cortex-notes-window-stem-time-budget48k',
    items: [
      { id: 'q1', pack: { rendered: '- [2023/05/28 (Sun) 18:12] (s1) user: kitchen drawer keys' }, correct: true },
      { id: 'q2', pack: { rendered: '' }, correct: false },
      { id: 'q3_abs', pack: { rendered: '- (s4) nothing' }, correct: true },
    ],
  };
  return deriveUnitShadowFixture(full, locus, baseline, {
    releaseSha256: 'a'.repeat(64),
    locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
    locusSha256: 'b'.repeat(64),
    baselinePath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
    baselineSha256: 'c'.repeat(64),
  });
}

describe('unit-budget shadow derivation', () => {
  it('replays the six registered configurations over a small fixture', async () => {
    const fixture = await deriveSample();
    expect(fixture.schema).toBe(LME_LEVER_SHADOW_FIXTURE_SCHEMA);
    expect(fixture.dataset.tasks).toBe(3);
    expect(fixture.configs).toHaveLength(6);
    expect(fixture.configs.map((config) => config.name)).toEqual(UNIT_SHADOW_CONFIGS.map((config) => config.name));
    for (const config of fixture.configs) {
      expect(config.tasks).toHaveLength(3);
      expect(config.tasks[0]!.scored).toBe(true);
      expect(config.tasks[2]!.scored).toBe(false);
    }
    expect(validateUnitShadowFixture(fixture)).toBe(fixture);
  });
});

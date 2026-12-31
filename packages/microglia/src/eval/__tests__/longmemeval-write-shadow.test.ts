import { describe, expect, it } from 'vitest';
import {
  LME_WRITE_SHADOW_FIXTURE_SCHEMA,
  LME_WRITE_SHADOW_METRIC,
  LME_WRITE_SHADOW_SCHEMA,
  WRITE_SHADOW_GATES,
  assertWriteShadowConfig,
  buildWriteShadowRecord,
  checkWriteShadowRecord,
  deriveWriteShadowFixture,
  isPlainStemTimePreset,
  shadowTaskRow,
  taskClassOfRow,
  validateWriteShadowFixture,
  writeShadowLines,
  type WriteShadowConfig,
  type WriteShadowConfigRows,
  type WriteShadowCounts,
  type WriteShadowFixture,
  type WriteShadowRecord,
  type WriteShadowTaskRow,
} from '../longmemeval-write-shadow.js';
import { cortexArmPresetOf } from '../memory-lane-cortex-arm.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';
import { LME_FACT_LOCUS_SCHEMA, type LmeFactLocusTask, type LmeLocusTaskClass } from '../longmemeval-fact-locus.js';
import { contentTokens, tokenHash } from '../longmemeval-fact-coverage.js';

type Cls = LmeLocusTaskClass | 'unscored';

const COUNTS: Readonly<Record<Cls, WriteShadowCounts>> = {
  full: [1, 0, 0, 0, 0, 0],
  truncated: [0, 1, 0, 0, 0, 0],
  unretGold: [0, 0, 1, 0, 0, 0],
  unretOther: [0, 0, 0, 1, 0, 0],
  computed: [0, 0, 0, 0, 1, 0],
  numeric: [0, 0, 0, 0, 0, 1],
  unscored: [0, 0, 0, 0, 0, 0],
};

function rowFor(id: string, cls: Cls, extras: Partial<WriteShadowTaskRow> = {}): WriteShadowTaskRow {
  return { id, scored: cls !== 'unscored', counts: COUNTS[cls], chars: 100, hits: 4, units: 2, goldVisible: true, ...extras };
}

function metaOf(name: string): Partial<WriteShadowConfig> {
  if (name === 'window-800-32') return { windowChars: 800, limit: 32 };
  if (name === 'window-3200') return { windowChars: 3200 };
  if (name === 'window-6400') return { windowChars: 6400 };
  if (name === 'turn-32') return { granularity: 'turn', limit: 32 };
  if (name === 'window-1600-budget32k') return { limit: 32, maxChars: 32000 };
  if (name === 'session-4-budget32k') return { granularity: 'session', limit: 4, maxChars: 32000 };
  if (name === 'session-4') return { granularity: 'session', limit: 4 };
  return {};
}

function configRows(
  name: string,
  classes: readonly Cls[],
  extras: { readonly meta?: Partial<WriteShadowConfig>; readonly rows?: Partial<WriteShadowTaskRow> } = {},
): WriteShadowConfigRows {
  const base: WriteShadowConfig = {
    name,
    granularity: 'window',
    windowChars: 1600,
    limit: 16,
    maxChars: 16000,
    preset: null,
    ...metaOf(name),
    ...extras.meta,
  };
  return { ...base, tasks: classes.map((cls, index) => rowFor(`t${index}`, cls, extras.rows)) };
}

function fixtureOf(
  configs: readonly WriteShadowConfigRows[],
  baselineClasses: readonly Cls[],
): WriteShadowFixture {
  const tasks = baselineClasses.length;
  return {
    schema: LME_WRITE_SHADOW_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S', tasks, releaseSha256: 'a'.repeat(64) },
    provenance: {
      releaseSha256: 'a'.repeat(64),
      locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
      locusSha256: 'b'.repeat(64),
      baselinePath: 'eval/results/poc-memory-lane-full-lme-window-r486.json',
      baselineSha256: 'c'.repeat(64),
    },
    baseline: {
      record: 'eval/results/poc-memory-lane-full-lme-window-r486.json',
      arm: 'cortex-notes-window-stem-time',
      sha256: 'c'.repeat(64),
      tasks,
      scored: baselineClasses.filter((cls) => cls !== 'unscored').length,
      correct: 0,
      accuracyPp: 0,
      accuracyByClass: {
        full: { tasks: 1, accuracyPp: 90 },
        truncated: { tasks: 1, accuracyPp: 70 },
        unretGold: { tasks: 1, accuracyPp: 0 },
        unretOther: { tasks: 1, accuracyPp: 90 },
        computed: { tasks: 1, accuracyPp: 100 },
        numeric: { tasks: 1, accuracyPp: 50 },
      },
      rows: baselineClasses.map((cls, index) => ({ id: `t${index}`, taskClass: cls })),
    },
    configs,
  };
}

const SOURCE = { path: 'eval/fixtures/longmemeval-write-shadow.json', sha256: 'd'.repeat(64) };

function fullScenario(): WriteShadowConfigRows[] {
  return [
    configRows('window-1600', ['full', 'truncated', 'truncated', 'unscored']),
    configRows('window-800-32', ['full', 'truncated', 'truncated', 'unscored']),
    configRows('window-3200', ['truncated', 'full', 'full', 'unscored']),
    configRows('window-6400', ['full', 'truncated', 'truncated', 'unscored']),
    configRows('turn-32', ['full', 'truncated', 'truncated', 'unscored']),
    configRows('session-4', ['full', 'full', 'truncated', 'unscored']),
    configRows('window-1600-budget32k', ['full', 'full', 'truncated', 'unscored'], { rows: { chars: 200 } }),
    configRows('session-4-budget32k', ['full', 'truncated', 'truncated', 'unscored'], { rows: { chars: 150 } }),
  ];
}

describe('write-shadow config validation', () => {
  it('accepts the eight registered configurations', () => {
    for (const config of fullScenario()) {
      expect(() => assertWriteShadowConfig(config)).not.toThrow();
    }
  });

  it('rejects malformed granularities, sizes and limits', () => {
    const base: WriteShadowConfig = {
      name: 'window-1600',
      granularity: 'window',
      windowChars: 1600,
      limit: 16,
      maxChars: 16000,
      preset: null,
    };
    expect(() =>
      assertWriteShadowConfig({ ...base, name: 'x', granularity: 'bogus' as unknown as 'window' }),
    ).toThrow(/unknown granularity/);
    expect(() => assertWriteShadowConfig({ ...base, name: 'x', windowChars: 0 })).toThrow(/at least 1/);
    expect(() => assertWriteShadowConfig({ ...base, name: 'x', windowChars: 1.5 })).toThrow(
      /non-negative integer/,
    );
    expect(() => assertWriteShadowConfig({ ...base, name: 'x', limit: 0 })).toThrow(/limit must be at least 1/);
    expect(() => assertWriteShadowConfig({ ...base, name: 'x', maxChars: 0 })).toThrow(/maxChars must be at least 1/);
  });

  it('requires a preset-replaying configuration to match its preset', () => {
    const configOfPreset = (name: string): WriteShadowConfig => {
      const preset = cortexArmPresetOf(name)!;
      return {
        name,
        granularity: preset.granularity,
        windowChars: 1600,
        limit: preset.limit,
        maxChars: preset.maxChars,
        preset: name,
      };
    };
    expect(() => assertWriteShadowConfig(configOfPreset('cortex-notes-window-stem-time'))).not.toThrow();
    expect(() => assertWriteShadowConfig(configOfPreset('cortex-notes-session-stem-time'))).not.toThrow();
    expect(() =>
      assertWriteShadowConfig({ ...configOfPreset('cortex-notes-window-stem-time'), preset: 'nope' }),
    ).toThrow(/unknown preset/);
    expect(() =>
      assertWriteShadowConfig({ ...configOfPreset('cortex-notes-window-stem-time'), granularity: 'session' }),
    ).toThrow(/does not match preset/);
    expect(() =>
      assertWriteShadowConfig({ ...configOfPreset('cortex-notes-window-stem-time'), limit: 3 }),
    ).toThrow(/does not match preset/);
    expect(() =>
      assertWriteShadowConfig({ ...configOfPreset('cortex-notes-window-stem-time'), windowChars: 800 }),
    ).toThrow(/preset window size/);
    expect(() => assertWriteShadowConfig(configOfPreset('cortex-notes-session-stem-time-hybrid'))).toThrow(
      /plain stemmed time arm/,
    );
    expect(() => assertWriteShadowConfig(configOfPreset('cortex-notes-window-stem-time-polarity'))).toThrow(
      /plain stemmed time arm/,
    );
    expect(() => assertWriteShadowConfig(configOfPreset('cortex-notes-stem-window-time'))).toThrow(
      /plain stemmed time arm/,
    );
  });

  it('recognises only plain stemmed time presets', () => {
    expect(isPlainStemTimePreset({ stemming: true, time: true })).toBe(true);
    expect(isPlainStemTimePreset({ stemming: false, time: true })).toBe(false);
    expect(isPlainStemTimePreset({ stemming: true })).toBe(false);
    expect(isPlainStemTimePreset({ stemming: true, time: true, semantic: {} })).toBe(false);
    expect(isPlainStemTimePreset({ stemming: true, time: true, polarityRead: 'head' })).toBe(false);
    expect(isPlainStemTimePreset({ stemming: true, time: true, validityField: true })).toBe(false);
    expect(isPlainStemTimePreset({ stemming: true, time: true, window: 1 })).toBe(false);
  });
});

describe('write-shadow fixture validation', () => {
  it('returns the fixture when every row is well formed, including an unscored baseline row', () => {
    const fixture = fixtureOf(fullScenario(), ['full', 'truncated', 'truncated', 'unscored']);
    expect(validateWriteShadowFixture(fixture)).toBe(fixture);
  });

  it('names the first malformed field', () => {
    const valid = fixtureOf(fullScenario(), ['full', 'truncated', 'truncated', 'unscored']);
    const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    const withBaseline = (patch: Record<string, unknown>): unknown => {
      const copy = clone(valid) as unknown as { baseline: Record<string, unknown> };
      Object.assign(copy.baseline, patch);
      return copy;
    };
    const withRow = (patch: Record<string, unknown>): unknown => {
      const copy = clone(valid) as unknown as { configs: { tasks: Record<string, unknown>[] }[] };
      Object.assign(copy.configs[0]!.tasks[0]!, patch);
      return copy;
    };
    const withConfig = (patch: Record<string, unknown>): unknown => {
      const copy = clone(valid) as unknown as { configs: Record<string, unknown>[] };
      Object.assign(copy.configs[0]!, patch);
      return copy;
    };
    const cases: readonly [string, unknown, RegExp][] = [
      ['non-object', null, /must be an object/],
      ['schema', { ...valid, schema: 'other' }, /fixture is not/],
      ['dataset tasks', { ...valid, dataset: { ...valid.dataset, tasks: 0 } }, /at least 1/],
      ['dataset name', { ...valid, dataset: { ...valid.dataset, name: '' } }, /dataset\.name/],
      ['dataset sha', { ...valid, dataset: { ...valid.dataset, releaseSha256: '' } }, /releaseSha256/],
      ['provenance', { ...valid, provenance: { ...valid.provenance, locusPath: '' } }, /provenance\.locusPath/],
      ['baseline string', withBaseline({ arm: '' }), /baseline\.arm/],
      ['baseline int', withBaseline({ scored: -1 }), /baseline\.scored/],
      ['baseline number', withBaseline({ accuracyPp: -1 }), /baseline\.accuracyPp/],
      ['baseline number finite', withBaseline({ accuracyPp: Number.POSITIVE_INFINITY }), /baseline\.accuracyPp/],
      ['baseline accuracy', withBaseline({ accuracyByClass: { ...valid.baseline.accuracyByClass, full: { tasks: 1, accuracyPp: 'x' } } }), /accuracyPp/],
      ['baseline rows', withBaseline({ rows: [] }), /baseline\.rows must carry/],
      ['baseline row object', withBaseline({ rows: [null, ...valid.baseline.rows.slice(1)] }), /must be an object/],
      ['baseline row id', withBaseline({ rows: [{ id: '', taskClass: 'full' }, ...valid.baseline.rows.slice(1)] }), /baseline\.rows\[0\]\.id/],
      ['baseline row class', withBaseline({ rows: [{ id: 't0', taskClass: 'weird' }, ...valid.baseline.rows.slice(1)] }), /taskClass is unknown/],
      ['configs empty', { ...valid, configs: [] }, /configs must be/],
      ['config rows', withConfig({ tasks: [] }), /one row per dataset task/],
      ['row scored', withRow({ scored: 'yes' }), /scored must be a boolean/],
      ['row goldVisible', withRow({ goldVisible: 'yes' }), /goldVisible must be a boolean/],
      ['row chars', withRow({ chars: -1 }), /\.chars must be/],
      ['row counts', withRow({ counts: [1, 2] }), /six classes/],
      ['row counts entry', withRow({ counts: [1, 2, 3, 4, 5, -1] }), /counts\[5\]/],
    ];
    for (const [label, value, pattern] of cases) {
      expect(() => validateWriteShadowFixture(value), label).toThrow(pattern);
    }
  });
});

describe('write-shadow record', () => {
  it('summarises coverage, recovery, projection and the registered verdict', () => {
    const fixture = fixtureOf(fullScenario(), ['full', 'truncated', 'truncated', 'unscored']);
    const record = buildWriteShadowRecord(fixture, SOURCE);
    expect(record.schema).toBe(LME_WRITE_SHADOW_SCHEMA);
    expect(record.metric).toBe(LME_WRITE_SHADOW_METRIC);
    expect(record.gates).toEqual(WRITE_SHADOW_GATES);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.baseline.agreementPp).toBe(100);
    expect(record.baseline.mismatches).toBe(0);
    const byName = new Map(record.configs.map((summary) => [summary.name, summary] as const));
    const base = byName.get('window-1600')!;
    expect(base.taskVector).toBe('2/0/0/0/0/1');
    expect(base.coveragePp).toBe(33.33);
    expect(base.tokenTotal).toBe(3);
    expect(base.recoveredTruncated).toBe(0);
    expect(base.netFull).toBe(0);
    expect(base.projectedDeltaPp).toBe(0);
    expect(base.charsRatio).toBe(1);
    const session = byName.get('session-4')!;
    expect(session.recoveredTruncated).toBe(1);
    expect(session.recoveryShare).toBe(0.5);
    expect(session.netFull).toBe(1);
    expect(session.qualifies).toBe(true);
    expect(session.projectedAccuracyPp).toBe(83.33);
    const wider = byName.get('window-3200')!;
    expect(wider.recoveredTruncated).toBe(2);
    expect(wider.lostFull).toBe(1);
    expect(wider.baseFullKept).toBe(0);
    expect(wider.netFull).toBe(1);
    expect(wider.qualifies).toBe(true);
    const budget = byName.get('window-1600-budget32k')!;
    expect(budget.charsRatio).toBe(2);
    expect(budget.qualifies).toBe(true);
    expect(byName.get('window-800-32')!.qualifies).toBe(false);
    expect(byName.get('turn-32')!.qualifies).toBe(false);
    const verdict = record.verdict;
    expect(verdict.baselineReproduces).toBe(true);
    expect(verdict.writeFormRecovers).toBe(true);
    expect(verdict.writeFormLosesBreadth).toBe(false);
    expect(verdict.widerWindowRecovers).toBe(true);
    expect(verdict.smallerChunksRecover).toBe(false);
    expect(verdict.budgetRecovers).toBe(true);
    expect(verdict.budgetDoublesPrompt).toBe(true);
    expect(verdict.dispatchRecommended).toBe(false);
    expect(verdict.nextPairCny).toBe(5.3237);
    expect(verdict.projectedBudgetArmCny).toBe(4.33);
    expect(verdict.reason).toContain('whole-session recovers 1');
    expect(verdict.reason).toContain('budget-32k recovers 1/2');
    expect(record.limitations.length).toBe(6);
  });

  it('reports a whole-session loss of breadth and a low baseline agreement', () => {
    const fixture = fixtureOf(
      [
        configRows('window-1600', ['full', 'truncated', 'truncated', 'unscored']),
        configRows('session-4', ['truncated', 'truncated', 'truncated', 'unscored']),
      ],
      ['full', 'truncated', 'full', 'unscored'],
    );
    const record = buildWriteShadowRecord(fixture, SOURCE);
    const session = record.configs.find((summary) => summary.name === 'session-4')!;
    expect(session.netFull).toBe(-1);
    expect(session.qualifies).toBe(false);
    expect(record.baseline.agreementPp).toBe(75);
    expect(record.baseline.mismatches).toBe(1);
    expect(record.verdict.baselineReproduces).toBe(false);
    expect(record.verdict.writeFormRecovers).toBe(false);
    expect(record.verdict.writeFormLosesBreadth).toBe(true);
    expect(record.verdict.widerWindowRecovers).toBe(false);
    expect(record.verdict.budgetRecovers).toBe(false);
    expect(record.verdict.budgetDoublesPrompt).toBe(false);
    expect(record.verdict.projectedBudgetArmCny).toBe(0);
    expect(record.verdict.reason).toContain('whole-session recovers 0');
    expect(record.verdict.reason).toContain('budget-32k recovers 0/2 at prompt x0');
  });

  it('handles a corpus with no scored task and empty packs', () => {
    const fixture = fixtureOf(
      [
        configRows('window-1600', ['unscored', 'unscored'], { rows: { chars: 0, hits: 0, units: 0, goldVisible: false } }),
        configRows('session-4', ['unscored', 'unscored'], { rows: { chars: 0, hits: 0, units: 0, goldVisible: false } }),
      ],
      ['unscored', 'unscored'],
    );
    const record = buildWriteShadowRecord(fixture, SOURCE);
    for (const summary of record.configs) {
      expect(summary.projectedAccuracyPp).toBe(0);
      expect(summary.emptyPacks).toBe(2);
      expect(summary.goldVisible).toBe(0);
      expect(summary.meanChars).toBe(0);
      expect(summary.tokenTotal).toBe(0);
      expect(summary.netFull).toBe(0);
      expect(summary.charsRatio).toBe(0);
    }
    expect(record.baseline.agreementPp).toBe(100);
    expect(record.verdict.reason).toContain('whole-session recovers 0 of 0');
  });

  it('names the absence of whole-session configurations in the verdict', () => {
    const fixture = fixtureOf(
      [configRows('window-1600', ['full', 'truncated', 'truncated', 'unscored'])],
      ['full', 'truncated', 'truncated', 'unscored'],
    );
    const record = buildWriteShadowRecord(fixture, SOURCE);
    expect(record.verdict.reason).toContain('whole-session recovers none of 2 truncated (net full none)');
    expect(record.verdict.writeFormRecovers).toBe(false);
    expect(record.verdict.writeFormLosesBreadth).toBe(false);
  });

  it('requires the baseline configuration in the fixture', () => {
    const fixture = fixtureOf([configRows('session-4', ['full'])], ['full']);
    expect(() => buildWriteShadowRecord(fixture, SOURCE)).toThrow(/no baseline config window-1600/);
  });

  it('checks a stored record against a rebuilt one', () => {
    const fixture = fixtureOf(fullScenario(), ['full', 'truncated', 'truncated', 'unscored']);
    const record = buildWriteShadowRecord(fixture, SOURCE);
    expect(() => checkWriteShadowRecord(record, fixture, SOURCE)).not.toThrow();
    expect(() =>
      checkWriteShadowRecord({ ...record, schema: 'other' } as unknown as WriteShadowRecord, fixture, SOURCE),
    ).toThrow(/schema mismatch/);
    expect(() => checkWriteShadowRecord(record, fixture, { ...SOURCE, sha256: 'e'.repeat(64) })).toThrow(
      /source sha256 mismatch/,
    );
    expect(() =>
      checkWriteShadowRecord({ ...record, cost: { calls: 1, cny: 1 } }, fixture, SOURCE),
    ).toThrow(/record drifted/);
  });

  it('prints one line per configuration plus the verdict', () => {
    const fixture = fixtureOf(fullScenario(), ['full', 'truncated', 'truncated', 'unscored']);
    const record = buildWriteShadowRecord(fixture, SOURCE);
    const lines = writeShadowLines(record);
    expect(lines[0]).toContain('metric:');
    expect(lines[1]).toContain('shadow agreement 100');
    expect(lines).toHaveLength(5 + record.configs.length);
    const joined = lines.join('\n');
    expect(joined).toContain('config window-1600 (window windowChars 1600 limit 16 maxChars 16000)');
    expect(joined).toContain('truncated->full 1/2 (0.5)');
    expect(joined).toContain('writeFormRecovers true');
    expect(joined).toContain('dispatch false');
    expect(joined).toContain('cost: CNY 0, 0 calls');
  });

  it('classifies rows with the R493 precedence and keeps unscored rows unscored', () => {
    expect(taskClassOfRow(rowFor('a', 'unscored'))).toBe('unscored');
    expect(taskClassOfRow(rowFor('a', 'truncated'))).toBe('truncated');
    expect(taskClassOfRow(rowFor('a', 'full'))).toBe('full');
    expect(taskClassOfRow(rowFor('a', 'numeric'))).toBe('numeric');
  });
});

function laneRow(
  id: string,
  type: string,
  answer: string,
  sessions: readonly { readonly id: string; readonly text: string }[],
): Record<string, unknown> {
  return {
    question_id: id,
    question_type: type,
    question: 'Where did I put the kitchen keys?',
    question_date: '2023/06/01 (Thu) 10:00',
    answer,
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

async function deriveSample(): Promise<{
  fixture: WriteShadowFixture;
  full: unknown;
  locus: unknown;
  baseline: unknown;
}> {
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
        { token: 'drawer', sessions: ['s1'] },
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
    arm: 'cortex-notes-window-stem-time',
    items: [
      { id: 'q1', pack: { rendered: '- [2023/05/28 (Sun) 18:12] (s1) user: kitchen drawer keys' }, correct: true },
      { id: 'q2', pack: { rendered: '' }, correct: false },
      { id: 'q3_abs', pack: { rendered: '- (s4) nothing' }, correct: true },
    ],
  };
  const fixture = await deriveWriteShadowFixture(full, locus, baseline, {
    releaseSha256: 'a'.repeat(64),
    locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
    locusSha256: 'b'.repeat(64),
    baselinePath: 'eval/results/poc-memory-lane-full-lme-window-r486.json',
    baselineSha256: 'c'.repeat(64),
  });
  return { fixture, full, locus, baseline };
}

describe('write-shadow derivation', () => {
  it('replays all eight configurations over a small fixture without storing text', async () => {
    const { fixture } = await deriveSample();
    expect(fixture.schema).toBe(LME_WRITE_SHADOW_FIXTURE_SCHEMA);
    expect(fixture.dataset.tasks).toBe(3);
    expect(fixture.configs).toHaveLength(8);
    expect(fixture.baseline.arm).toBe('cortex-notes-window-stem-time');
    expect(fixture.baseline.scored).toBe(1);
    expect(fixture.baseline.correct).toBe(1);
    expect(fixture.baseline.accuracyPp).toBe(100);
    expect(fixture.baseline.accuracyByClass).toEqual({
      full: { tasks: 0, accuracyPp: 0 },
      truncated: { tasks: 0, accuracyPp: 0 },
      unretGold: { tasks: 0, accuracyPp: 0 },
      unretOther: { tasks: 0, accuracyPp: 0 },
      computed: { tasks: 1, accuracyPp: 100 },
      numeric: { tasks: 0, accuracyPp: 0 },
    });
    expect(fixture.baseline.rows).toEqual([
      { id: 'q1', taskClass: 'computed' },
      { id: 'q2', taskClass: 'unscored' },
      { id: 'q3_abs', taskClass: 'unscored' },
    ]);
    expect(validateWriteShadowFixture(fixture)).toBe(fixture);
    for (const config of fixture.configs) {
      expect(config.tasks).toHaveLength(3);
      const scored = config.tasks[0]!;
      expect(scored.scored).toBe(true);
      expect(scored.counts.reduce((sum, value) => sum + value, 0)).toBe(4);
      for (const unscored of config.tasks.slice(1)) {
        expect(unscored.scored).toBe(false);
        expect(unscored.counts).toEqual([0, 0, 0, 0, 0, 0]);
      }
      expect(typeof config.tasks[2]!.goldVisible).toBe('boolean');
    }
  });

  it('rejects malformed inputs', async () => {
    const { full, locus, baseline } = await deriveSample();
    const provenance = {
      releaseSha256: 'a'.repeat(64),
      locusPath: 'l',
      locusSha256: 'b',
      baselinePath: 'p',
      baselineSha256: 'c',
    };
    await expect(deriveWriteShadowFixture({}, locus, baseline, provenance)).rejects.toThrow(
      /must be a list of tasks/,
    );
    await expect(deriveWriteShadowFixture(full, null, baseline, provenance)).rejects.toThrow(/must be an object/);
    await expect(deriveWriteShadowFixture(full, {}, baseline, provenance)).rejects.toThrow(/carries no tasks/);
    await expect(deriveWriteShadowFixture(full, { tasks: [] }, baseline, provenance)).rejects.toThrow(
      /carries no tasks/,
    );
    await expect(
      deriveWriteShadowFixture(
        full,
        locus,
        { ...(baseline as Record<string, unknown>), items: [] },
        provenance,
      ),
    ).rejects.toThrow(/must score every locus task/);
    const missingTask = {
      ...(locus as Record<string, unknown>),
      tasks: [
        ...(locus as { tasks: readonly unknown[] }).tasks,
        { id: 'zzz', type: 'multi-session', answerSessions: [], abstention: false, tokens: [] },
      ],
    };
    const baselineWithItem = {
      ...(baseline as Record<string, unknown>),
      items: [
        ...(baseline as { items: readonly unknown[] }).items,
        { id: 'zzz', pack: { rendered: '' }, correct: false },
      ],
    };
    await expect(deriveWriteShadowFixture(full, missingTask, baselineWithItem, provenance)).rejects.toThrow(
      /no task zzz/,
    );
    await expect(
      deriveWriteShadowFixture(full, locus, { ...(baseline as Record<string, unknown>), arm: '' }, provenance),
    ).rejects.toThrow(/baseline record arm/);
  });

  it('measures one task row directly', async () => {
    const { full, locus } = await deriveSample();
    const task = (locus as { tasks: readonly LmeFactLocusTask[] }).tasks[0]!;
    const laneTask = longMemEvalTasks(full).find((entry) => entry.id === task.id)!;
    const row = await shadowTaskRow(task, laneTask, {
      name: 'window-1600',
      granularity: 'window',
      windowChars: 1600,
      limit: 16,
      maxChars: 16000,
      preset: 'cortex-notes-window-stem-time',
    });
    expect(row.id).toBe('q1');
    expect(row.scored).toBe(true);
    expect(row.counts.reduce((sum, value) => sum + value, 0)).toBe(4);
    expect(contentTokens('kitchen drawer').map(tokenHash)).toContain(tokenHash('kitchen'));
  });
});

import { describe, expect, it } from 'vitest';
import {
  LEVER_SHADOW_BASELINE,
  LEVER_SHADOW_CONFIGS,
  LEVER_SHADOW_COST,
  LEVER_SHADOW_DEPTH_ONLY,
  LEVER_SHADOW_GATES,
  LEVER_SHADOW_RUNG,
  LME_LEVER_SHADOW_FIXTURE_SCHEMA,
  LME_LEVER_SHADOW_METRIC,
  LME_LEVER_SHADOW_SCHEMA,
  assertLeverShadowConfig,
  buildLeverShadowRecord,
  checkLeverShadowRecord,
  deriveLeverShadowFixture,
  leverShadowLines,
  leverTaskClassOf,
  leverTaskRow,
  validateLeverShadowFixture,
  type LeverShadowConfig,
  type LeverShadowConfigRows,
  type LeverShadowCounts,
  type LeverShadowFixture,
  type LeverShadowRecord,
  type LeverShadowTaskRow,
} from '../longmemeval-lever-shadow.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { LME_FACT_LOCUS_SCHEMA, type LmeFactLocusTask } from '../longmemeval-fact-locus.js';
import { contentTokens, tokenHash } from '../longmemeval-fact-coverage.js';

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
  return { id, scored: cls !== 'unscored', counts: COUNTS[cls], chars: 100, hits: 10, units: 5, goldVisible: true, goldRank: 1, ...extras };
}

function templateOf(name: string): LeverShadowConfig {
  const template = LEVER_SHADOW_CONFIGS.find((config) => config.name === name);
  if (template === undefined) throw new Error(`no config ${name}`);
  return template;
}

function configRows(
  name: string,
  classes: readonly Cls[],
  extras: { readonly meta?: Partial<LeverShadowConfig>; readonly rows?: Partial<LeverShadowTaskRow> } = {},
): LeverShadowConfigRows {
  return {
    ...templateOf(name),
    ...extras.meta,
    tasks: classes.map((cls, index) => rowFor(`t${index}`, cls, extras.rows)),
  };
}

function fixtureOf(
  configs: readonly LeverShadowConfigRows[],
  baselineClasses: readonly Cls[],
  accuracy: Partial<Record<Cls, number>> = {},
): LeverShadowFixture {
  const tasks = baselineClasses.length;
  return {
    schema: LME_LEVER_SHADOW_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S', tasks, releaseSha256: 'a'.repeat(64) },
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
      tasks,
      scored: baselineClasses.filter((cls) => cls !== 'unscored').length,
      correct: 0,
      accuracyPp: 0,
      accuracyByClass: {
        full: { tasks: 1, accuracyPp: accuracy.full ?? 90 },
        truncated: { tasks: 1, accuracyPp: accuracy.truncated ?? 70 },
        unretGold: { tasks: 1, accuracyPp: accuracy.unretGold ?? 0 },
        unretOther: { tasks: 1, accuracyPp: accuracy.unretOther ?? 90 },
        computed: { tasks: 1, accuracyPp: accuracy.computed ?? 100 },
        numeric: { tasks: 1, accuracyPp: accuracy.numeric ?? 50 },
      },
      rows: baselineClasses.map((cls, index) => ({ id: `t${index}`, taskClass: cls })),
    },
    configs,
  };
}

const SOURCE = { path: 'eval/fixtures/longmemeval-lever-shadow.json', sha256: 'd'.repeat(64) };

function repeat(cls: Cls, count: number): Cls[] {
  return Array.from({ length: count }, () => cls);
}

/**
 * The registered shape at miniature scale: 24 tasks (12 full, 6 truncated, 4 numeric, 2 unscored),
 * one truncated->full conversion at the 64k rung, inert read-side configs and a losing write form.
 */
function standardScenario(): LeverShadowConfigRows[] {
  const baseline = [...repeat('full', 12), ...repeat('truncated', 6), ...repeat('numeric', 4), ...repeat('unscored', 2)];
  const rung = [...repeat('full', 13), ...repeat('truncated', 5), ...repeat('numeric', 4), ...repeat('unscored', 2)];
  const losing = [...repeat('full', 11), ...repeat('truncated', 7), ...repeat('numeric', 4), ...repeat('unscored', 2)];
  return [
    configRows('window-1600-48k', baseline),
    configRows('window-1600-64k', rung, { rows: { chars: 140 } }),
    configRows('window-1600-48k-limit64', baseline, { rows: { chars: 100 } }),
    configRows('window-3200-48k', losing, { rows: { chars: 101 } }),
    configRows('window-800-48k', baseline, { rows: { chars: 99 } }),
    configRows('window-1600-48k-polarity-head', baseline, { rows: { chars: 104 } }),
    configRows('window-1600-48k-polarity-tail', baseline, { rows: { chars: 101 } }),
    configRows('window-1600-48k-validity', baseline, { rows: { chars: 110 } }),
    configRows('window-1600-48k-polarity-head-validity', baseline, { rows: { chars: 114 } }),
    configRows('window-3200-64k', losing, { rows: { chars: 102 } }),
  ];
}

describe('lever-shadow configurations', () => {
  it('names the claimed baseline, the next rung and the probe levers in table order', () => {
    expect(LEVER_SHADOW_BASELINE).toBe('window-1600-48k');
    expect(LEVER_SHADOW_RUNG).toBe('window-1600-64k');
    expect(LEVER_SHADOW_DEPTH_ONLY).toBe('window-1600-48k-limit64');
    expect(LEVER_SHADOW_CONFIGS).toHaveLength(10);
    expect(LEVER_SHADOW_CONFIGS[0]!.preset).toBe('cortex-notes-window-stem-time-budget48k');
    expect(LEVER_SHADOW_CONFIGS.filter((config) => config.preset !== null)).toHaveLength(1);
    for (const config of LEVER_SHADOW_CONFIGS) expect(() => assertLeverShadowConfig(config)).not.toThrow();
  });

  it('rejects a malformed configuration by the field that is wrong', () => {
    const base = templateOf('window-1600-48k-polarity-head');
    const broken = (patch: Record<string, unknown>): LeverShadowConfig =>
      ({ ...base, preset: null, ...patch }) as unknown as LeverShadowConfig;
    expect(() => assertLeverShadowConfig(broken({ granularity: 'turn' }))).toThrow(/window granularity/);
    expect(() => assertLeverShadowConfig(broken({ windowChars: 0 }))).toThrow(/windowChars must be at least 1/);
    expect(() => assertLeverShadowConfig(broken({ windowChars: -4 }))).toThrow(/non-negative integer/);
    expect(() => assertLeverShadowConfig(broken({ limit: 0 }))).toThrow(/limit must be at least 1/);
    expect(() => assertLeverShadowConfig(broken({ maxChars: 0 }))).toThrow(/maxChars must be at least 1/);
    expect(() => assertLeverShadowConfig(broken({ polarityRead: 'middle' }))).toThrow(/polarityRead must be head or tail/);
    expect(() => assertLeverShadowConfig(broken({ validityField: 'yes' }))).toThrow(/validityField must be a boolean/);
    expect(() => assertLeverShadowConfig({ ...templateOf('window-1600-48k'), preset: 'no-such-preset' })).toThrow(
      /names unknown preset no-such-preset/,
    );
  });

  it('refuses a preset that carries a different treatment than the config claims', () => {
    const baseline = templateOf('window-1600-48k');
    expect(() =>
      assertLeverShadowConfig({ ...baseline, windowChars: 3200 }),
    ).toThrow(/does not replay preset cortex-notes-window-stem-time-budget48k/);
    expect(() =>
      assertLeverShadowConfig({ ...baseline, limit: 16, maxChars: 16000, preset: 'cortex-notes-stem-window-time' }),
    ).toThrow(/does not replay preset cortex-notes-stem-window-time/);
    expect(() =>
      assertLeverShadowConfig({ ...baseline, limit: 16, maxChars: 16000, preset: 'cortex-notes-window-stem-time-hybrid-pre32' }),
    ).toThrow(/does not replay/);
    expect(() =>
      assertLeverShadowConfig({ ...baseline, limit: 16, maxChars: 16000, preset: 'cortex-notes-stem-window' }),
    ).toThrow(/does not replay/);
    expect(() =>
      assertLeverShadowConfig({ ...baseline, limit: 16, maxChars: 16000, preset: 'cortex-notes-window-stem-time-polarity' }),
    ).toThrow(/does not replay/);
    expect(() =>
      assertLeverShadowConfig({ ...baseline, limit: 16, maxChars: 16000, preset: 'cortex-notes-window-stem-time-polarity-validity' }),
    ).toThrow(/does not replay/);
    expect(() => assertLeverShadowConfig({ ...baseline, polarityRead: 'head' })).toThrow(/does not replay/);
    expect(() => assertLeverShadowConfig({ ...baseline, validityField: true })).toThrow(/does not replay/);
  });
});

describe('lever-shadow rows', () => {
  it('measures a rendered pack into token classes, size and gold rank', () => {
    const task: LmeFactLocusTask = {
      id: 'q1',
      type: 'single-session-user',
      answerSessions: ['s1'],
      abstention: false,
      tokens: [
        { hash: tokenHash('kitchen'), numeric: false, sessions: ['s1'] },
        { hash: tokenHash('zebra'), numeric: false, sessions: [] },
        { hash: tokenHash('12'), numeric: true, sessions: [] },
      ],
    };
    const row = leverTaskRow(
      task,
      {
        rendered: '- [2023/05/24 (Wed) 10:00] (s1) user: kitchen drawer\n- [2023/05/25 (Thu) 10:00] (s2) assistant: other',
        ids: ['q1#m0000', 'q1#m0001'],
      },
      7,
    );
    expect(row).toEqual({
      id: 'q1',
      scored: true,
      counts: [1, 0, 0, 0, 1, 1],
      chars: 101,
      hits: 7,
      units: 2,
      goldVisible: true,
      goldRank: 1,
    });
    expect(leverTaskClassOf(row)).toBe('computed');
  });

  it('keeps an unscored task unscored and tracks a missing gold session', () => {
    const task: LmeFactLocusTask = {
      id: 'q2',
      type: 'single-session-preference',
      answerSessions: ['s9'],
      abstention: false,
      tokens: [{ hash: tokenHash('tea'), numeric: false, sessions: ['s9'] }],
    };
    const row = leverTaskRow(task, { rendered: '- (s1) nothing', ids: ['q2#m0000'] }, 1);
    expect(row.scored).toBe(false);
    expect(row.counts).toEqual([0, 0, 0, 0, 0, 0]);
    expect(row.goldVisible).toBe(false);
    expect(row.goldRank).toBe(0);
    expect(leverTaskClassOf(row)).toBe('unscored');
  });

  it('classifies a scored row by the R493 precedence', () => {
    expect(leverTaskClassOf(rowFor('a', 'truncated'))).toBe('truncated');
    expect(leverTaskClassOf(rowFor('a', 'full'))).toBe('full');
    expect(leverTaskClassOf(rowFor('a', 'computed'))).toBe('computed');
  });
});

describe('lever-shadow validation', () => {
  function validFixture(): LeverShadowFixture {
    return fixtureOf(standardScenario(), [
      ...repeat('full', 12),
      ...repeat('truncated', 6),
      ...repeat('numeric', 4),
      ...repeat('unscored', 2),
    ]);
  }

  function rejects(mutate: (fixture: unknown) => unknown, pattern: RegExp): void {
    expect(() => validateLeverShadowFixture(mutate(validFixture()))).toThrow(pattern);
  }

  it('accepts a well-formed fixture', () => {
    const fixture = validFixture();
    expect(validateLeverShadowFixture(fixture)).toBe(fixture);
  });

  it('rejects a wrong schema and malformed top-level blocks', () => {
    expect(() => validateLeverShadowFixture(null)).toThrow(/fixture must be an object/);
    rejects((fixture) => ({ ...(fixture as object), schema: 'other' }), /fixture is not a/);
    rejects((fixture) => ({ ...(fixture as object), dataset: null }), /dataset must be an object/);
    rejects((fixture) => {
      const value = fixture as { dataset: Record<string, unknown> };
      return { ...value, dataset: { ...value.dataset, tasks: 0 } };
    }, /dataset.tasks must be at least 1/);
    rejects((fixture) => {
      const value = fixture as { dataset: Record<string, unknown> };
      return { ...value, dataset: { ...value.dataset, tasks: -1 } };
    }, /non-negative integer/);
    rejects((fixture) => {
      const value = fixture as { dataset: Record<string, unknown> };
      return { ...value, dataset: { ...value.dataset, name: '' } };
    }, /dataset.name must be a non-empty string/);
    rejects((fixture) => {
      const value = fixture as { provenance: Record<string, unknown> };
      return { ...value, provenance: { ...value.provenance, locusSha256: 7 } };
    }, /provenance.locusSha256 must be a non-empty string/);
  });

  it('rejects a malformed baseline block', () => {
    rejects((fixture) => {
      const value = fixture as { baseline: Record<string, unknown> };
      return { ...value, baseline: { ...value.baseline, accuracyPp: -1 } };
    }, /non-negative number/);
    rejects((fixture) => {
      const value = fixture as { baseline: Record<string, unknown> };
      return { ...value, baseline: { ...value.baseline, rows: {} } };
    }, /baseline.rows must carry one row per dataset task/);
    rejects((fixture) => {
      const value = fixture as { baseline: Record<string, unknown> };
      return { ...value, baseline: { ...value.baseline, rows: [] } };
    }, /baseline.rows must carry one row per dataset task/);
    rejects((fixture) => {
      const value = fixture as { baseline: { rows: { id: string; taskClass: string }[] } };
      return {
        ...(fixture as object),
        baseline: {
          ...value.baseline,
          rows: value.baseline.rows.map((row, index) => (index === 0 ? { ...row, taskClass: 'odd' } : row)),
        },
      };
    }, /taskClass is unknown: odd/);
    rejects((fixture) => {
      const value = fixture as { baseline: { accuracyByClass: Record<string, unknown> } };
      return {
        ...(fixture as object),
        baseline: { ...value.baseline, accuracyByClass: { ...value.baseline.accuracyByClass, full: null } },
      };
    }, /baseline.accuracyByClass.full must be an object/);
  });

  it('rejects malformed configuration rows', () => {
    rejects((fixture) => ({ ...(fixture as object), configs: {} }), /configs must be a non-empty list/);
    rejects((fixture) => ({ ...(fixture as object), configs: [] }), /configs must be a non-empty list/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: unknown }[] };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks: {} }, ...value.configs.slice(1)] };
    }, /configs\[0\].tasks must carry one row per dataset task/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: unknown }[] };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks: [] }, ...value.configs.slice(1)] };
    }, /configs\[0\].tasks must carry one row per dataset task/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, scored: 'yes' };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /configs\[0\].tasks\[0\].scored must be a boolean/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, goldVisible: 1 };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /configs\[0\].tasks\[0\].goldVisible must be a boolean/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, goldRank: 0.5 };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /configs\[0\].tasks\[0\].goldRank must be a non-negative integer/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, counts: {} };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /counts must list six classes/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, counts: [1, 1] };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /counts must list six classes/);
    rejects((fixture) => {
      const value = fixture as { configs: { tasks: Record<string, unknown>[] }[] };
      const tasks = [...value.configs[0]!.tasks];
      tasks[0] = { ...tasks[0]!, counts: [1, -1, 0, 0, 0, 0] };
      return { ...(fixture as object), configs: [{ ...value.configs[0]!, tasks }, ...value.configs.slice(1)] };
    }, /counts\[1\] must be a non-negative integer/);
  });
});

describe('lever-shadow record', () => {
  function standardRecord(): { fixture: LeverShadowFixture; record: LeverShadowRecord } {
    const fixture = fixtureOf(standardScenario(), [
      ...repeat('full', 12),
      ...repeat('truncated', 6),
      ...repeat('numeric', 4),
      ...repeat('unscored', 2),
    ]);
    return { fixture, record: buildLeverShadowRecord(fixture, SOURCE) };
  }

  it('summarizes every configuration and reaches the registered no-purchase verdict', () => {
    const { record } = standardRecord();
    expect(record.schema).toBe(LME_LEVER_SHADOW_SCHEMA);
    expect(record.metric).toBe(LME_LEVER_SHADOW_METRIC);
    expect(record.configs).toHaveLength(10);
    expect(record.baseline.agreementPp).toBe(100);
    expect(record.baseline.mismatches).toBe(0);
    const baseline = record.configs[0]!;
    expect(baseline.name).toBe('window-1600-48k');
    expect(baseline.projectedAccuracyPp).toBe(77.27);
    expect(baseline.projectedDeltaPp).toBe(0);
    expect(baseline.charsRatio).toBe(1);
    expect(baseline.polarityRead).toBeNull();
    expect(baseline.validityField).toBe(false);
    expect(baseline.goldAtHead).toBe(24);
    expect(baseline.meanGoldDose).toBe(0);
    expect(baseline.qualifies).toBe(false);
    const rung = record.configs[1]!;
    expect(rung.recoveredTruncated).toBe(1);
    expect(rung.netFull).toBe(1);
    expect(rung.projectedDeltaPp).toBe(0.91);
    expect(rung.charsRatio).toBe(1.4);
    expect(rung.qualifies).toBe(false);
    const head = record.configs[5]!;
    expect(head.polarityRead).toBe('head');
    expect(head.validityField).toBe(false);
    const combined = record.configs[8]!;
    expect(combined.polarityRead).toBe('head');
    expect(combined.validityField).toBe(true);
    const { verdict } = record;
    expect(verdict.baselineReproduces).toBe(true);
    expect(verdict.rungQualifies).toBe(false);
    expect(verdict.writeFormQualifies).toBe(false);
    expect(verdict.readSideQualifies).toBe(false);
    expect(verdict.depthOnlyDiffers).toBe(false);
    expect(verdict.bestConfig).toBe('window-1600-64k');
    expect(verdict.bestDeltaPp).toBe(0.91);
    expect(verdict.bestCharsRatio).toBe(1.4);
    expect(verdict.projectedTreatmentCny).toBe(4.19);
    expect(verdict.projectedPairCny).toBe(5.22);
    expect(verdict.dispatchRecommended).toBe(false);
    expect(verdict.reason).toContain('baseline agreement 100 pp (0 mismatches)');
    expect(verdict.reason).toContain('best candidate window-1600-64k projects 0.91 pp at prompt x1.4');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.gates).toEqual(LEVER_SHADOW_GATES);
  });

  it('qualifies a lever only when delta, prompt ratio and net full all clear their gates', () => {
    const baseline = [...repeat('full', 12), ...repeat('truncated', 6), ...repeat('numeric', 4), ...repeat('unscored', 2)];
    const warmed = [...repeat('full', 14), ...repeat('truncated', 4), ...repeat('numeric', 4), ...repeat('unscored', 2)];
    const expensive = [...repeat('full', 14), ...repeat('truncated', 4), ...repeat('numeric', 4), ...repeat('unscored', 2)];
    const drained = [...repeat('full', 9), ...repeat('computed', 5), ...repeat('truncated', 4), ...repeat('numeric', 4), ...repeat('unscored', 2)];
    const fixture = fixtureOf(
      [
        configRows('window-1600-48k', baseline),
        configRows('window-1600-64k', warmed, { rows: { chars: 140 } }),
        configRows('window-1600-48k-limit64', warmed, { rows: { chars: 100 } }),
        configRows('window-3200-48k', expensive, { rows: { chars: 170 } }),
        configRows('window-800-48k', drained, { rows: { chars: 130 } }),
      ],
      baseline,
    );
    const record = buildLeverShadowRecord(fixture, SOURCE);
    const byName = new Map(record.configs.map((config) => [config.name, config] as const));
    expect(byName.get('window-1600-64k')!.projectedDeltaPp).toBeGreaterThanOrEqual(LEVER_SHADOW_GATES.deltaGatePp);
    expect(byName.get('window-1600-64k')!.qualifies).toBe(true);
    expect(byName.get('window-3200-48k')!.qualifies).toBe(false);
    expect(byName.get('window-800-48k')!.qualifies).toBe(false);
    expect(byName.get('window-800-48k')!.netFull).toBeLessThan(0);
    expect(record.verdict.rungQualifies).toBe(true);
    expect(record.verdict.writeFormQualifies).toBe(false);
    expect(record.verdict.readSideQualifies).toBe(false);
    expect(record.verdict.depthOnlyDiffers).toBe(true);
    expect(record.verdict.reason).toContain('depth-only differs true');
  });

  it('reports an inert read-side set without rung or write-form candidates', () => {
    const baseline = [...repeat('full', 4), ...repeat('truncated', 2)];
    const fixture = fixtureOf(
      [
        configRows('window-1600-48k', baseline),
        configRows('window-1600-48k-polarity-head', baseline, { rows: { chars: 110 } }),
        configRows('window-1600-48k-validity', baseline, { rows: { chars: 100 } }),
      ],
      baseline,
    );
    const record = buildLeverShadowRecord(fixture, SOURCE);
    expect(record.verdict.rungQualifies).toBe(false);
    expect(record.verdict.depthOnlyDiffers).toBe(false);
    expect(record.verdict.readSideQualifies).toBe(false);
    expect(record.verdict.writeFormQualifies).toBe(false);
    expect(record.verdict.bestConfig).toBe('window-1600-48k-validity');
    expect(record.verdict.bestDeltaPp).toBe(0);
    expect(record.verdict.reason).toContain('64k rung projects 0 pp');
    expect(record.verdict.reason).toContain('read-side max 0 pp');
  });

  it('breaks a projected-delta tie by prompt ratio and then by table order', () => {
    const baseline = [...repeat('full', 3), ...repeat('numeric', 1)];
    const fixture = fixtureOf(
      [
        configRows('window-1600-48k', baseline),
        configRows('window-1600-48k-polarity-head', baseline, { rows: { chars: 110 } }),
        configRows('window-1600-48k-polarity-tail', baseline, { rows: { chars: 100 } }),
        configRows('window-1600-48k-validity', baseline, { rows: { chars: 100 } }),
      ],
      baseline,
    );
    const record = buildLeverShadowRecord(fixture, SOURCE);
    expect(record.verdict.bestConfig).toBe('window-1600-48k-polarity-tail');
    expect(record.verdict.bestCharsRatio).toBe(1);
  });

  it('handles empty packs, absent gold markers and an unscored-only fixture', () => {
    const fixture = fixtureOf(
      [
        configRows('window-1600-48k', ['unscored', 'full'], {
          rows: { chars: 0, hits: 0, units: 0, goldVisible: false, goldRank: 0 },
        }),
        configRows('window-1600-64k', ['full', 'full'], {
          rows: { chars: 0, hits: 0, units: 0, goldVisible: true, goldRank: 2 },
        }),
      ],
      ['unscored', 'full'],
    );
    const record = buildLeverShadowRecord(fixture, SOURCE);
    const baseline = record.configs[0]!;
    expect(baseline.emptyPacks).toBe(2);
    expect(baseline.goldVisible).toBe(0);
    expect(baseline.meanGoldDose).toBe(0);
    expect(baseline.coveragePp).toBe(100);
    expect(baseline.taskVector).toBe('0/0/0/0/0/1');
    expect(baseline.charsRatio).toBe(0);
    const rung = record.configs[1]!;
    expect(rung.goldVisible).toBe(2);
    expect(rung.goldAtHead).toBe(0);
    expect(rung.meanGoldDose).toBe(1);
    expect(rung.projectedAccuracyPp).toBe(90);

    const allUnscored = fixtureOf(
      [
        configRows('window-1600-48k', ['unscored'], { rows: { chars: 0, goldVisible: false, goldRank: 0 } }),
        configRows('window-1600-64k', ['unscored'], { rows: { chars: 0, goldVisible: false, goldRank: 0 } }),
      ],
      ['unscored'],
    );
    const none = buildLeverShadowRecord(allUnscored, SOURCE);
    expect(none.configs[0]!.projectedAccuracyPp).toBe(0);
    expect(none.configs[0]!.qualifies).toBe(false);
    expect(none.configs[0]!.coveragePp).toBe(0);
    expect(none.verdict.bestDeltaPp).toBe(0);
  });

  it('requires the baseline configuration and at least one candidate', () => {
    const fixture = fixtureOf([configRows('window-1600-64k', ['full'])], ['full']);
    expect(() => buildLeverShadowRecord(fixture, SOURCE)).toThrow(/no baseline config window-1600-48k/);
    const alone = fixtureOf([configRows('window-1600-48k', ['full'])], ['full']);
    expect(() => buildLeverShadowRecord(alone, SOURCE)).toThrow(/no candidate config beside the baseline/);
  });

  it('checks a stored record against a rebuilt one', () => {
    const { fixture, record } = standardRecord();
    expect(() => checkLeverShadowRecord(record, fixture, SOURCE)).not.toThrow();
    expect(() =>
      checkLeverShadowRecord({ ...record, schema: 'other' } as unknown as LeverShadowRecord, fixture, SOURCE),
    ).toThrow(/schema mismatch/);
    expect(() => checkLeverShadowRecord(record, fixture, { ...SOURCE, sha256: 'e'.repeat(64) })).toThrow(
      /source sha256 mismatch/,
    );
    expect(() => checkLeverShadowRecord({ ...record, cost: { calls: 1, cny: 1 } }, fixture, SOURCE)).toThrow(
      /record drifted/,
    );
  });

  it('prints one line per configuration plus the verdict and the cost', () => {
    const { record } = standardRecord();
    const lines = leverShadowLines(record);
    expect(lines).toHaveLength(5 + record.configs.length);
    const joined = lines.join('\n');
    expect(lines[0]).toContain('metric:');
    expect(lines[1]).toContain('shadow agreement 100 pp (0 mismatches)');
    expect(joined).toContain('config window-1600-48k (window 1600 limit 48 maxChars 48000)');
    expect(joined).toContain('config window-1600-48k-polarity-head (window 1600 limit 48 maxChars 48000 read=head)');
    expect(joined).toContain('config window-1600-48k-validity (window 1600 limit 48 maxChars 48000 read=none+validity)');
    expect(joined).toContain('read=head+validity');
    expect(joined).toContain('truncated->full 1/6 (0.1667)');
    expect(joined).toContain('rungQualifies false');
    expect(joined).toContain('dispatch false');
    expect(joined).toContain(`gates: agreement ${LEVER_SHADOW_GATES.agreementGate}`);
    expect(lines[lines.length - 1]).toBe('cost: CNY 0, 0 calls');
  });

  it('names the projected costs from the committed arm bills', () => {
    expect(LEVER_SHADOW_COST.baselineArmCny).toBe(2.9952);
    expect(LEVER_SHADOW_COST.freshBaselineArmCny).toBe(1.0253);
    expect(LEVER_SHADOW_COST.pairCeilingCny).toBe(9.4);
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

async function deriveSample(): Promise<{ fixture: LeverShadowFixture; full: unknown; locus: unknown; baseline: unknown }> {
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
    arm: 'cortex-notes-window-stem-time-budget48k',
    items: [
      { id: 'q1', pack: { rendered: '- [2023/05/28 (Sun) 18:12] (s1) user: kitchen drawer keys' }, correct: true },
      { id: 'q2', pack: { rendered: '' }, correct: false },
      { id: 'q3_abs', pack: { rendered: '- (s4) nothing' }, correct: true },
    ],
  };
  const fixture = await deriveLeverShadowFixture(full, locus, baseline, {
    releaseSha256: 'a'.repeat(64),
    locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
    locusSha256: 'b'.repeat(64),
    baselinePath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
    baselineSha256: 'c'.repeat(64),
  });
  return { fixture, full, locus, baseline };
}

describe('lever-shadow derivation', () => {
  it('replays all ten configurations over a small fixture without storing text', async () => {
    const { fixture } = await deriveSample();
    expect(fixture.schema).toBe(LME_LEVER_SHADOW_FIXTURE_SCHEMA);
    expect(fixture.dataset.tasks).toBe(3);
    expect(fixture.configs).toHaveLength(10);
    expect(fixture.baseline.arm).toBe('cortex-notes-window-stem-time-budget48k');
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
    expect(validateLeverShadowFixture(fixture)).toBe(fixture);
    for (const config of fixture.configs) {
      expect(config.tasks).toHaveLength(3);
      const scored = config.tasks[0]!;
      expect(scored.scored).toBe(true);
      expect(scored.counts.reduce((sum, value) => sum + value, 0)).toBe(4);
      expect(typeof scored.goldRank).toBe('number');
      for (const unscored of config.tasks.slice(1)) {
        expect(unscored.scored).toBe(false);
        expect(unscored.counts).toEqual([0, 0, 0, 0, 0, 0]);
      }
    }
    const record = buildLeverShadowRecord(fixture, SOURCE);
    expect(record.verdict.baselineReproduces).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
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
    await expect(deriveLeverShadowFixture({}, locus, baseline, provenance)).rejects.toThrow(/must be a list of tasks/);
    await expect(deriveLeverShadowFixture(full, null, baseline, provenance)).rejects.toThrow(/must be an object/);
    await expect(deriveLeverShadowFixture(full, {}, baseline, provenance)).rejects.toThrow(/carries no tasks/);
    await expect(deriveLeverShadowFixture(full, { tasks: [] }, baseline, provenance)).rejects.toThrow(/carries no tasks/);
    await expect(
      deriveLeverShadowFixture(full, locus, { ...(baseline as Record<string, unknown>), items: [] }, provenance),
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
    await expect(deriveLeverShadowFixture(full, missingTask, baselineWithItem, provenance)).rejects.toThrow(
      /no task zzz/,
    );
    await expect(
      deriveLeverShadowFixture(full, locus, { ...(baseline as Record<string, unknown>), arm: '' }, provenance),
    ).rejects.toThrow(/baseline record arm/);
  });

  it('shares one store per window size across configurations', async () => {
    const { fixture } = await deriveSample();
    const byName = new Map(fixture.configs.map((config) => [config.name, config] as const));
    const baseline = byName.get('window-1600-48k')!;
    const head = byName.get('window-1600-48k-polarity-head')!;
    const wider = byName.get('window-3200-48k')!;
    expect(baseline.tasks[0]!.units).toBeGreaterThanOrEqual(head.tasks[0]!.units);
    expect(wider.tasks[0]!.chars).toBeGreaterThan(0);
    expect(contentTokens('kitchen drawer').map(tokenHash)).toContain(tokenHash('kitchen'));
  });
});

/**
 * WikiTrace-style Gain/Regression projection, built only from committed evidence.
 *
 * TDD first: these tests state what the projection may claim before the module exists. A pair is
 * admitted only when the two arms' episodes cover the same games, the win flips are recounted from
 * the audited traces, the net delta equals the certified matrix delta, the harm count equals the
 * audited harm block, and the recovery curve follows the same anomaly semantics as the audit.
 * Gain and Regression are rate-over-eligible (not rate-over-all-games) with Wilson intervals, so
 * the capability-band asymmetry that a single averaged delta hides is made explicit.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../bin/lib.js';
import {
  GAIN_REGRESSION_SCHEMA,
  GAIN_REGRESSION_METRIC,
  CONTROL_ARM,
  TREATMENT_ARM,
  RECOVERY_KS,
  buildGainRegression,
  checkGainRegression,
  gainRegressionLines,
  type GainRegressionInput,
  type AuditLike,
  type CertifiedRow,
  type GainRegressionSource,
} from '../gain-regression.js';

const FLASH = 'deepseek-flash';
const PRO = 'deepseek-v4-pro';
const RAW = 'eval/results/history/alfworld-audit-r324.json';

type Row = readonly [string, string, boolean, number, number, boolean, boolean, string];

function row(game: string, kind: string, won: boolean, trace = '00'): Row {
  return [game, kind, won, won ? 12 : 50, won ? 12 : 50, !won, !won, trace];
}

/** Build a two-arm model with explicit win-flip counts; games named deterministically. */
function model(modelId: string, flips: {
  helped?: number; harmed?: number; bothWin?: number; bothLose?: number;
  harmTrace?: string;
}): { treatment: any; control: any; harm: any } {
  const helped = flips.helped ?? 0;
  const harmed = flips.harmed ?? 0;
  const bothWin = flips.bothWin ?? 0;
  const bothLose = flips.bothLose ?? 0;
  const games = helped + harmed + bothWin + bothLose;
  const harmTrace = flips.harmTrace ?? '000111111100000000';
  const treatment: Row[] = [];
  const control: Row[] = [];
  let index = 0;
  const add = (tWon: boolean, cWon: boolean, trace: string) => {
    const game = `${modelId}-game-${String(index).padStart(3, '0')}`;
    treatment.push(row(game, 'examine', tWon, tWon ? '00' : trace));
    control.push(row(game, 'examine', cWon));
    index += 1;
  };
  for (let i = 0; i < helped; i += 1) add(true, false, '00');
  for (let i = 0; i < harmed; i += 1) add(false, true, harmTrace);
  for (let i = 0; i < bothWin; i += 1) add(true, true, '00');
  for (let i = 0; i < bothLose; i += 1) add(false, false, '00');
  const cell = (arm: string, episodes: Row[]) => ({
    model: modelId,
    arm,
    games,
    actions: games * 12,
    anomalies: 0,
    cost: { usd: 1, calls: games * 12, slices: 1 },
    recovery: { anomalyEpisodes: 0, perK: {} },
    episodes,
  });
  const harmedGames = treatment.filter((r) => r[2] === false && control[treatment.indexOf(r)][2] === true);
  const harm = {
    games,
    helped,
    harmed,
    discordant: helped + harmed,
    helped_kinds: {},
    harm_kinds: { examine: harmed },
    all_harms_end_at_cap: harmedGames.every((r) => r[3] === 50),
    all_harms_calls_at_cap: harmedGames.every((r) => r[4] === 50),
    all_harms_budget_exhausted: harmedGames.every((r) => r[5] === true),
    budget_exhausted_harms: harmedGames.filter((r) => r[5] === true).length,
    env_done_at_cap_harms: harmedGames.filter((r) => r[5] === false).length,
    rows: harmedGames.map((r) => ({
      game: r[0],
      task_kind: r[1],
      treatment: { steps: r[3], calls: r[4], budget_exhausted: r[5], truncated: r[6] },
      control: { steps: 12, calls: 12, budget_exhausted: false, truncated: false },
    })),
  };
  return { treatment: cell(TREATMENT_ARM, treatment), control: cell(CONTROL_ARM, control), harm };
}

function source(path: string, kind: GainRegressionSource['kind']): GainRegressionSource {
  return { path, kind, sha256: 'a'.repeat(64) };
}

function fixture(overrides: Partial<GainRegressionInput> = {}): GainRegressionInput {
  const f = model(FLASH, { helped: 72, harmed: 5, bothWin: 192, bothLose: 5 });
  const p = model(PRO, { helped: 109, harmed: 5, bothWin: 11, bothLose: 149 });
  const audit: AuditLike = {
    schema: 'microglia.alfworld-audit/1',
    id: 'test-audit',
    no_op_chars: 16,
    max_steps: 50,
    recovery_ks: [...RECOVERY_KS],
    recovery_definition: 'test',
    cells: [f.treatment, f.control, p.treatment, p.control],
    harm: { [FLASH]: f.harm, [PRO]: p.harm },
  } as AuditLike;
  const certified: CertifiedRow[] = [
    { model: FLASH, deltaPp: 24.45, verdict: 'BENEFIT' },
    { model: PRO, deltaPp: 37.96, verdict: 'BENEFIT' },
  ];
  return {
    id: 'test-gain-regression',
    command: 'pnpm eval:gain-regression -- --record test-gain-regression --write',
    sources: [source(RAW, 'audit')],
    audit,
    certified,
    ...overrides,
  };
}

describe('the Gain/Regression projection', () => {
  it('carries the schema, the sources, the metric and a two-model census', () => {
    const record = buildGainRegression(fixture());
    expect(record.schema).toBe(GAIN_REGRESSION_SCHEMA);
    expect(record.metric).toBe(GAIN_REGRESSION_METRIC);
    expect(record.sources).toHaveLength(1);
    expect(record.census.models).toBe(2);
    expect(record.census.games).toBe(548);
  });

  it('recounts the four-cell contingency from the audited episodes', () => {
    const record = buildGainRegression(fixture());
    const flash = record.pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.contingency).toEqual({
      gain: 72, regression: 5, bothWin: 192, bothLose: 5,
      gainEligible: 77, regressionEligible: 197,
    });
  });

  it('defines Gain over control-fail tasks and Regression over control-win tasks', () => {
    const flash = buildGainRegression(fixture()).pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.gain.ratePct).toBeCloseTo(93.5065, 3);
    expect(flash.gain.eligible).toBe(77);
    expect(flash.regression.ratePct).toBeCloseTo(2.5381, 3);
    expect(flash.regression.eligible).toBe(197);
  });

  it('exposes the capability-band asymmetry the averaged delta hides', () => {
    const pro = buildGainRegression(fixture()).pairs.find((pair) => pair.model === PRO)!;
    // pro wins only 16 control games; 5 of them are lost under memory => 31.25% regression.
    expect(pro.regression.ratePct).toBeCloseTo(31.25, 3);
    expect(pro.regression.eligible).toBe(16);
    expect(pro.gain.ratePct).toBeCloseTo(42.2481, 3);
    expect(pro.regression.ratePct).toBeGreaterThan(pro.gain.ratePct / 13);
  });

  it('computes a Wilson interval for each rate, including the boundary case', () => {
    const pro = buildGainRegression(fixture()).pairs.find((pair) => pair.model === PRO)!;
    expect(pro.regression.ciLowPct).toBeGreaterThan(0);
    expect(pro.regression.ciHighPct).toBeLessThan(100);
    expect(pro.regression.ciLowPct).toBeLessThan(pro.regression.ratePct);
    expect(pro.regression.ciHighPct).toBeGreaterThan(pro.regression.ratePct);
  });

  it('recomputes the net delta as (gain - regression) / games', () => {
    const flash = buildGainRegression(fixture()).pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.netDeltaPp).toBeCloseTo(24.4526, 3);
    expect(flash.deltaGapPp).toBeLessThanOrEqual(0.01);
  });

  it('cross-checks the net delta against the certified matrix delta', () => {
    const record = buildGainRegression(fixture());
    for (const pair of record.pairs) expect(pair.deltaGapPp).toBeLessThanOrEqual(0.01);
  });

  it('cross-checks the harm count against the audited harm block', () => {
    const record = buildGainRegression(fixture());
    for (const pair of record.pairs) {
      expect(pair.regression.count).toBe(pair.harmBlockHarmed);
      expect(pair.gain.count).toBe(pair.harmBlockHelped);
    }
  });

  it('derives the recovery curve with the audit anomaly semantics', () => {
    // Synthetic harm trace '000111111100000000': one anomaly run starting at index 3,
    // first zero at index 9, so j - start = 6: recovered at k=10 but not at k=5.
    const flash = buildGainRegression(fixture({ recoveryKs: [1, 3, 5, 10] }))
      .pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.recovery.anomalyEpisodes).toBe(5);
    const at5 = flash.recovery.perK.find((entry) => entry.k === 5)!;
    const at10 = flash.recovery.perK.find((entry) => entry.k === 10)!;
    expect(at5.recovered).toBe(0);
    expect(at10.recovered).toBe(5);
  });

  it('reports the recovery rate over the anomaly episodes', () => {
    const flash = buildGainRegression(fixture()).pairs.find((pair) => pair.model === FLASH)!;
    const at10 = flash.recovery.perK.find((entry) => entry.k === 10)!;
    expect(at10.ratePct).toBeCloseTo(100, 3);
  });

  it('decomposes the harm end-state and the task kinds', () => {
    // Synthetic fixture: five regression episodes, all at cap and budget-exhausted, all 'examine'.
    const flash = buildGainRegression(fixture()).pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.harmEndState.broken).toBe(5);
    expect(flash.harmEndState.endedAtCap).toBe(5);
    expect(flash.harmEndState.budgetExhausted).toBe(5);
    expect(flash.harmEndState.envDone).toBe(0);
    expect(flash.regressionKinds.examine).toBe(5);
  });

  it('prints the census and one gain/regression line per model', () => {
    const record = buildGainRegression(fixture());
    const lines = gainRegressionLines(record);
    expect(lines[0]).toContain('models=deepseek-flash,deepseek-v4-pro');
    expect(lines.length).toBe(3);
    expect(lines.join('\n')).toContain('Gain');
    expect(lines.join('\n')).toContain('Regression');
  });

  it('recomputes a stored record and refuses any edited claim', () => {
    const input = fixture();
    const record = buildGainRegression(input);
    expect(() => checkGainRegression(record, input)).not.toThrow();
    const edited = JSON.parse(JSON.stringify(record));
    edited.pairs[0].regression.ratePct += 1;
    expect(() => checkGainRegression(edited, input)).toThrow(/does not recompute/);
  });

  it('round-trips through JSON without changing a byte', () => {
    const input = fixture();
    const record = buildGainRegression(input);
    expect(JSON.stringify(JSON.parse(JSON.stringify(record)))).toBe(JSON.stringify(record));
  });
});

describe('the refusal branches of the Gain/Regression projection', () => {
  it('refuses empty names and malformed sources', () => {
    expect(() => buildGainRegression(fixture({ id: '' }))).toThrow(/id/);
    expect(() => buildGainRegression(fixture({ id: '   ' }))).toThrow(/id/);
    expect(() => buildGainRegression(fixture({ command: '' }))).toThrow(/command/);
    expect(() => buildGainRegression(fixture({ sources: [] }))).toThrow(/source/);
    expect(() => buildGainRegression(fixture({ sources: [{ path: RAW, kind: 'audit', sha256: 'xx' }] }))).toThrow(/sha256/);
  });

  it('refuses duplicate source paths', () => {
    expect(() => buildGainRegression(fixture({ sources: [source(RAW, 'audit'), source(RAW, 'audit')] }))).toThrow(/duplicate source/);
  });

  it('refuses an audit record of the wrong schema', () => {
    const input = fixture();
    (input.audit as any).schema = 'microglia.wrong/1';
    expect(() => buildGainRegression(input)).toThrow(/alfworld-audit/);
  });

  it('refuses a certified row that is not BENEFIT', () => {
    const input = fixture();
    (input.certified[0] as any).verdict = 'HARM';
    expect(() => buildGainRegression(input)).toThrow(/BENEFIT/);
  });

  it('refuses a missing, duplicate or extra certified model', () => {
    expect(() => buildGainRegression(fixture({ certified: [fixture().certified[0]] }))).toThrow(/disagree/);
    const dup = fixture().certified;
    expect(() => buildGainRegression(fixture({ certified: [dup[0], { ...dup[0] }] }))).toThrow(/duplicate certified/);
  });

  it('refuses a model with the wrong cell count or the wrong arms', () => {
    const input = fixture();
    (input.audit.cells[0] as any).arm = 'mystery-arm';
    expect(() => buildGainRegression(input)).toThrow(/pair must carry/);
  });

  it('refuses a treatment/control pair that does not cover the same games', () => {
    const input = fixture();
    (input.audit.cells[1] as any).episodes[0][0] = 'orphan-game';
    expect(() => buildGainRegression(input)).toThrow(/same games/);
  });

  it('refuses an episode row that is not the 8-field evidence row', () => {
    const input = fixture();
    (input.audit.cells[0] as any).episodes[0] = ['game', 'examine', true];
    expect(() => buildGainRegression(input)).toThrow(/8-field/);
  });

  it('refuses a won flag that is not boolean', () => {
    const input = fixture();
    (input.audit.cells[0] as any).episodes[0][2] = 'yes';
    expect(() => buildGainRegression(input)).toThrow(/boolean/);
  });

  it('refuses a trace character outside 0 and 1', () => {
    const input = fixture();
    (input.audit.cells[0] as any).episodes[0][7] = '0x1';
    expect(() => buildGainRegression(input)).toThrow(/trace/);
  });

  it('refuses a net delta that disagrees with the certified matrix', () => {
    const input = fixture();
    (input.certified[0] as any).deltaPp = 22.0;
    expect(() => buildGainRegression(input)).toThrow(/delta/);
  });

  it('refuses a harm count that disagrees with the audited harm block', () => {
    const input = fixture();
    (input.audit.harm as any)[FLASH].harmed = 4;
    expect(() => buildGainRegression(input)).toThrow(/harm/);
  });

  it('refuses duplicate recovery k values and non-positive k', () => {
    expect(() => buildGainRegression(fixture({ recoveryKs: [10, 10] }))).toThrow(/k/);
    expect(() => buildGainRegression(fixture({ recoveryKs: [0] }))).toThrow(/k/);
  });

  it('refuses a stored record of the wrong schema', () => {
    const input = fixture();
    const record = JSON.parse(JSON.stringify(buildGainRegression(input)));
    record.schema = 'microglia.wrong/1';
    expect(() => checkGainRegression(record, input)).toThrow(/gain-regression\/1 record/);
  });
});

describe('the input-validation branches of the Gain/Regression projection', () => {
  it('refuses a non-empty string field that is a blank or non-string', () => {
    expect(() => buildGainRegression(fixture({ id: '  ' as any }))).toThrow(/id/);
    expect(() => buildGainRegression(fixture({ command: 7 as any }))).toThrow(/command/);
  });

  it('refuses a source entry that is not an object and a non-empty-list violation', () => {
    expect(() => buildGainRegression(fixture({ sources: [null] as any }))).toThrow(/not an object/);
    expect(() => buildGainRegression(fixture({ sources: 'x' as any }))).toThrow(/non-empty list/);
  });

  it('refuses a source path that is blank and a source kind that is unknown', () => {
    expect(() => buildGainRegression(fixture({ sources: [{ path: '', kind: 'audit', sha256: 'a'.repeat(64) }] }))).toThrow(/source path/);
    expect(() => buildGainRegression(fixture({ sources: [{ path: RAW, kind: 'mystery', sha256: 'a'.repeat(64) }] }))).toThrow(/source kind/);
  });

  it('refuses two sources of the same kind', () => {
    expect(() => buildGainRegression(fixture({
      sources: [source(RAW, 'audit'), { path: 'other.json', kind: 'audit', sha256: 'a'.repeat(64) }],
    }))).toThrow(/duplicate source kind/);
  });

  it('refuses an episode with a blank game, blank kind or non-boolean end flag', () => {
    const game = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[0][0] = ''; return i; };
    const kind = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[0][1] = ''; return i; };
    const flag = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[0][5] = 'yes'; return i; };
    expect(() => buildGainRegression(game())).toThrow(/no game/);
    expect(() => buildGainRegression(kind())).toThrow(/no kind/);
    expect(() => buildGainRegression(flag())).toThrow(/end flag/);
  });

  it('refuses negative steps and calls in an episode', () => {
    const steps = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[0][3] = -1; return i; };
    const calls = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[0][4] = -1; return i; };
    expect(() => buildGainRegression(steps())).toThrow(/non-negative integer/);
    expect(() => buildGainRegression(calls())).toThrow(/non-negative integer/);
  });

  it('refuses a cell that is not an object or has a blank model/arm and no episode list', () => {
    const cell = () => { const i = fixture(); (i.audit.cells as any)[0] = null; return i; };
    const model = () => { const i = fixture(); (i.audit.cells[0] as any).model = ''; return i; };
    const arm = () => { const i = fixture(); (i.audit.cells[0] as any).arm = ''; return i; };
    const episodes = () => { const i = fixture(); (i.audit.cells[0] as any).episodes = 'x'; return i; };
    expect(() => buildGainRegression(cell())).toThrow(/not an object/);
    expect(() => buildGainRegression(model())).toThrow(/cell model/);
    expect(() => buildGainRegression(arm())).toThrow(/cell arm/);
    expect(() => buildGainRegression(episodes())).toThrow(/no episode list/);
  });

  it('refuses a cell whose declared game count disagrees with its rows', () => {
    const input = fixture();
    (input.audit.cells[0] as any).episodes.pop();
    expect(() => buildGainRegression(input)).toThrow(/cell game count disagrees/);
  });

  it('refuses a duplicate game inside one arm', () => {
    const control = () => { const i = fixture(); (i.audit.cells[1] as any).episodes[1][0] = (i.audit.cells[1] as any).episodes[0][0]; return i; };
    const treatment = () => { const i = fixture(); (i.audit.cells[0] as any).episodes[1][0] = (i.audit.cells[0] as any).episodes[0][0]; return i; };
    expect(() => buildGainRegression(control())).toThrow(/duplicate control game/);
    expect(() => buildGainRegression(treatment())).toThrow(/duplicate treatment game/);
  });

  it('refuses certified lists that are not arrays, empty, or rows that are malformed', () => {
    expect(() => buildGainRegression(fixture({ certified: 'x' as any }))).toThrow(/certified must be/);
    expect(() => buildGainRegression(fixture({ certified: [] }))).toThrow(/certified must be/);
    expect(() => buildGainRegression(fixture({ certified: [null] as any }))).toThrow(/not an object/);
    const model = () => { const i = fixture(); (i.certified[0] as any).model = ''; return i; };
    const delta = () => { const i = fixture(); (i.certified[0] as any).deltaPp = 'x'; return i; };
    const verdict = () => { const i = fixture(); (i.certified[0] as any).verdict = 'MAYBE'; return i; };
    expect(() => buildGainRegression(model())).toThrow(/certified model/);
    expect(() => buildGainRegression(delta())).toThrow(/delta is not a number/);
    expect(() => buildGainRegression(verdict())).toThrow(/verdict/);
  });

  it('refuses a non-object audit, a non-list cell set, an empty cell set and a non-object harm block', () => {
    expect(() => buildGainRegression(fixture({ audit: null as any }))).toThrow(/audit is not/);
    const cells = () => { const i = fixture(); (i.audit as any).cells = 'x'; return i; };
    const empty = () => { const i = fixture(); (i.audit as any).cells = []; return i; };
    const harm = () => { const i = fixture(); (i.audit as any).harm = 'x'; return i; };
    expect(() => buildGainRegression(cells())).toThrow(/cells must be a list/);
    expect(() => buildGainRegression(empty())).toThrow(/no models/);
    expect(() => buildGainRegression(harm())).toThrow(/harm block is not an object/);
  });

  it('refuses a per-model harm block that is missing and a helped count that disagrees', () => {
    const missing = () => { const i = fixture(); (i.audit.harm as any)[FLASH] = null; return i; };
    const helped = () => { const i = fixture(); (i.audit.harm as any)[FLASH].helped = 71; return i; };
    expect(() => buildGainRegression(missing())).toThrow(/no audited harm block/);
    expect(() => buildGainRegression(helped())).toThrow(/helped .* disagrees with gain/);
  });

  it('refuses a recovery-k element that is not a positive integer', () => {
    expect(() => buildGainRegression(fixture({ recoveryKs: [2.5] }))).toThrow(/positive integer/);
    expect(() => buildGainRegression(fixture({ recoveryKs: 'x' as any }))).toThrow(/non-empty list/);
  });

  it('handles a regression trace with no zero after an anomaly without a recovered count', () => {
    // trace '0001111111' has one anomaly run that never returns to a zero.
    const input = fixture();
    for (let i = 0; i < 5; i += 1) {
      const cell = (input.audit.cells[0] as any);
      if (cell.episodes[i][2] === false && (input.audit.cells[1] as any).episodes[i][2] === true) {
        cell.episodes[i][7] = '0001111111';
      }
    }
    const record = buildGainRegression(input);
    const flash = record.pairs.find((pair) => pair.model === FLASH)!;
    for (const entry of flash.recovery.perK) expect(entry.recovered).toBeLessThanOrEqual(flash.recovery.anomalyEpisodes);
  });

  it('reports zero recovery when the broken games carry no anomaly run', () => {
    const input = fixture();
    for (const cellIndex of [0]) {
      const cell = (input.audit.cells[cellIndex] as any);
      for (let i = 0; i < cell.episodes.length; i += 1) {
        if (cell.episodes[i][2] === false && (input.audit.cells[1] as any).episodes[i][2] === true) {
          cell.episodes[i][7] = '0000000000';
        }
      }
    }
    const flash = buildGainRegression(input).pairs.find((pair) => pair.model === FLASH)!;
    expect(flash.recovery.anomalyEpisodes).toBe(0);
    for (const entry of flash.recovery.perK) expect(entry.ratePct).toBe(0);
  });

  it('refuses an audit model that has no certified delta', () => {
    const input = fixture();
    (input.certified[1] as any).model = 'deepseek-phantom';
    expect(() => buildGainRegression(input)).toThrow(/missing certified delta/);
  });

  it('prints a projection whose recovery windows omit k=10', () => {
    const input = fixture({ recoveryKs: [1, 5] });
    const record = buildGainRegression(input);
    const lines = gainRegressionLines(record);
    expect(lines.join('\n')).toContain('recovery@10=0/');
  });

  it('refuses an eligible set with no tasks', () => {
    // A model where every control game is won and every treatment game is won: regressionEligible=games
    // but gainEligible=0 -> rate(count=0, eligible=0) must refuse.
    const input = fixture();
    const treat = (input.audit.cells[0] as any);
    const ctrl = (input.audit.cells[1] as any);
    treat.episodes = treat.episodes.map((e: any) => [e[0], e[1], true, 2, 2, false, false, '00']);
    ctrl.episodes = ctrl.episodes.map((e: any) => [e[0], e[1], true, 2, 2, false, false, '00']);
    (input.audit.harm as any)[FLASH].helped = 0;
    (input.audit.harm as any)[FLASH].harmed = 0;
    (input.certified[0] as any).deltaPp = 0;
    expect(() => buildGainRegression(input)).toThrow(/no eligible tasks/);
  });
});

describe('the Gain/Regression projection against the real r324 audit', () => {
  const realInput = (): GainRegressionInput => {
    const audit = JSON.parse(readFileSync(repoRoot(RAW), 'utf8')) as AuditLike;
    return {
      id: 'poc-gain-regression-r326',
      command: 'pnpm eval:gain-regression -- --record poc-gain-regression-r326 --write',
      sources: [source(RAW, 'audit'), source('eval/results/poc-public-matrix-r324.json', 'public-matrix')],
      audit,
      certified: [
        { model: FLASH, deltaPp: 24.45, verdict: 'BENEFIT' },
        { model: PRO, deltaPp: 37.96, verdict: 'BENEFIT' },
      ],
    };
  };

  it('recovers the audited Gain/Regression and the capability-band asymmetry', () => {
    const record = buildGainRegression(realInput());
    const flash = record.pairs.find((pair) => pair.model === FLASH)!;
    const pro = record.pairs.find((pair) => pair.model === PRO)!;
    expect(flash.gain.ratePct).toBeCloseTo(93.5065, 3);
    expect(flash.regression.ratePct).toBeCloseTo(2.5381, 3);
    expect(pro.gain.ratePct).toBeCloseTo(42.2481, 3);
    expect(pro.regression.ratePct).toBeCloseTo(31.25, 3);
    expect(pro.regression.eligible).toBe(16);
  });

  it('reproduces the harm end-state and the recovery contrast from the traces', () => {
    const record = buildGainRegression(realInput());
    const flash = record.pairs.find((pair) => pair.model === FLASH)!;
    const pro = record.pairs.find((pair) => pair.model === PRO)!;
    expect(flash.recovery.anomalyEpisodes).toBe(13);
    expect(flash.recovery.perK.find((entry) => entry.k === 10)!.recovered).toBe(8);
    expect(pro.recovery.anomalyEpisodes).toBe(4);
    expect(pro.recovery.perK.find((entry) => entry.k === 10)!.recovered).toBe(0);
    expect(pro.harmEndState.endedAtCap).toBe(5);
    expect(pro.harmEndState.budgetExhausted).toBe(4);
    expect(pro.harmEndState.envDone).toBe(1);
  });
});

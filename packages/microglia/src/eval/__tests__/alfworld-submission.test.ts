/**
 * The ALFWorld public submission package, built only from committed evidence.
 *
 * TDD first: these tests state what a package may claim before the module exists. A package is
 * allowed to publish a cross-model success reading only when the two arms' wins are present in the
 * audited traces, the interval and the verdict come from the certified public matrix, both backbones
 * carry their own Harness Card, every published row is QCRI 9/9, and the per-game bill is derived
 * from the arm's own audited cost rather than copied from the whole reading.
 */
import { describe, expect, it } from 'vitest';
import {
  ALFWORLD_SUBMISSION_SCHEMA,
  buildAlfworldSubmission,
  checkAlfworldSubmission,
  submissionLines,
  type AlfworldSubmissionInput,
} from '../alfworld-submission.js';
import { harnessCard, qcriCheck } from '../harness-card.js';
import { PUBLIC_MATRIX_SCHEMA } from '../public-matrix.js';

const FLASH = 'deepseek-flash';
const PRO = 'deepseek-v4-pro';
const TREATMENT = 'always-in@kind+anyline';
const CONTROL = 'none@anyline';
const FLASH_ID = 'alfworld/kind+anyline-vs-none-anyline';
const PRO_ID = 'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro';
const RAW = 'eval/results/history/alfworld-audit-r324.json';

type Cell = {
  readonly model: string;
  readonly arm: string;
  readonly games: number;
  readonly cost: { readonly usd: number; readonly calls: number };
  readonly episodes: readonly (readonly [string, string, boolean, number, number, boolean, boolean, string])[];
};

function cell(model: string, arm: string, wins: number, usd: number, calls: number): Cell {
  return {
    model,
    arm,
    games: 10,
    cost: { usd, calls },
    episodes: Array.from({ length: 10 }, (_, index) => [
      `game-${index}`,
      'examine',
      index < wins,
      2,
      2,
      false,
      false,
      '00',
    ]),
  };
}

function card(model: string): ReturnType<typeof harnessCard> {
  return harnessCard({
    lane: 'alfworld',
    benchmark: 'json_2.1.1',
    datasetVersion: 'json_2.1.1',
    split: 'valid_unseen+valid_seen',
    sample: 10,
    arms: [CONTROL, TREATMENT],
    model,
    promptVersion: 'rule-bank-1',
    scorer: { kind: 'execution', version: 'json_2.1.1' },
    sampling: { temperature: 0, seed: 20261120, trials: 1, k: null },
    memoryLayer: 'microglia rule bank',
    command: `pnpm dispatch --backbone ${model}`,
  });
}

type Contrast = Record<string, any>;

function contrast(id: string, model: string, wins: readonly [number, number]): Contrast {
  const baseline = wins[0] / 10;
  const candidate = wins[1] / 10;
  const delta = Math.round((candidate - baseline) * 100 * 10000) / 10000;
  const c = card(model);
  const cost = { usd: model === FLASH ? 1 : 2, cny: model === FLASH ? 7.2 : 14.4, calls: model === FLASH ? 100 : 200, tasks: 10 };
  const qcri = qcriCheck({
    metric: 'success@1',
    magnitude: delta / 100,
    interval: { low: (delta - 10) / 100, high: (delta + 10) / 100 },
    cost,
    card: c,
    rawTrajectoryRef: `eval/results/history/alfworld-${model}-reading.json`,
  });
  return {
    id,
    lane: 'alfworld',
    model,
    metric: 'success@1',
    contrast: `${TREATMENT} vs ${CONTROL}`,
    baselineArm: CONTROL,
    candidateArm: TREATMENT,
    baselineAccuracy: baseline,
    candidateAccuracy: candidate,
    deltaPp: delta,
    ciLowPp: delta - 10,
    ciHighPp: delta + 10,
    p: 0.01,
    mdePp: 8,
    verdict: 'BENEFIT',
    noise: { state: 'significant', mdePp: 8, effectToMde: delta / 8, fivePpResolvable: false },
    cost,
    card: c,
    rawTrajectoryRef: `eval/results/history/alfworld-${model}-reading.json`,
    qcri,
  };
}

function fixture(): AlfworldSubmissionInput {
  const matrix = {
    schema: PUBLIC_MATRIX_SCHEMA,
    id: 'poc-public-matrix-r324',
    command: 'pnpm eval:public-matrix -- --record poc-public-matrix-r324 --write',
    sources: [],
    census: {},
    arms: [],
    contrasts: [contrast(FLASH_ID, FLASH, [7, 9]), contrast(PRO_ID, PRO, [2, 6])],
    dimensions: [],
    gaps: [],
  };
  const audit = {
    schema: 'microglia.alfworld-audit/1',
    id: 'alfworld-audit-r324',
    cells: [
      cell(FLASH, TREATMENT, 9, 0.4, 40),
      cell(FLASH, CONTROL, 7, 0.6, 60),
      cell(PRO, TREATMENT, 6, 0.8, 80),
      cell(PRO, CONTROL, 2, 1.2, 120),
    ],
  };
  return {
    id: 'fixture',
    command: 'pnpm eval:alfworld-submission -- --record fixture --write',
    sources: [
      { path: 'eval/results/poc-public-matrix-r324.json', kind: 'public-matrix', sha256: 'a'.repeat(64) },
      { path: RAW, kind: 'audit', sha256: 'b'.repeat(64) },
    ],
    matrix: matrix as any,
    audit: audit as any,
  };
}

function build(input: AlfworldSubmissionInput = fixture()): ReturnType<typeof buildAlfworldSubmission> {
  return buildAlfworldSubmission(input);
}

describe('the ALFWorld public submission package', () => {
  it('carries the schema, the certified sources and a two-model census', () => {
    const record = build();
    expect(record.schema).toBe(ALFWORLD_SUBMISSION_SCHEMA);
    expect(record.id).toBe('fixture');
    expect(record.sources.map((source) => source.kind)).toEqual(['public-matrix', 'audit']);
    expect(record.census).toEqual({
      models: 2,
      arms: 4,
      rows: 2,
      qcri: { rows: 6, complete: 6 },
      usd: 3,
      cny: 21.6,
      calls: 300,
    });
  });

  it('derives each arm win count from the audited trace, not from a typed number', () => {
    const record = build();
    expect(record.arms.map((arm) => [arm.model, arm.arm, arm.wins, arm.games])).toEqual([
      [FLASH, TREATMENT, 9, 10],
      [FLASH, CONTROL, 7, 10],
      [PRO, TREATMENT, 6, 10],
      [PRO, CONTROL, 2, 10],
    ]);
    expect(record.arms.map((arm) => arm.successRatePct)).toEqual([90, 70, 60, 20]);
  });

  it('prices the treatment arm per game from its own audited bill', () => {
    const record = build();
    const flash = record.arms[0]!;
    const pro = record.arms[2]!;
    expect(flash.cost.usdPerGame).toBe(0.04);
    expect(flash.cost.cnyPerGame).toBe(0.288);
    expect(flash.cost.callsPerGame).toBe(4);
    expect(pro.cost.usdPerGame).toBe(0.08);
    expect(pro.cost.cnyPerGame).toBe(0.576);
  });

  it('grades every arm and every cross-model row QCRI 9/9', () => {
    const record = build();
    for (const row of [...record.arms, ...record.rows]) {
      expect(row.qcri).toEqual({ passed: 9, of: 9, ok: true, issues: [] });
    }
    expect(record.rows.map((row) => [row.model, row.deltaPp, row.verdict])).toEqual([
      [FLASH, 20, 'BENEFIT'],
      [PRO, 40, 'BENEFIT'],
    ]);
  });

  it('keeps the two backbones on separate Harness Cards and separate commands', () => {
    const record = build();
    expect(new Set(record.rows.map((row) => row.cardHash)).size).toBe(2);
    expect(new Set(record.rows.map((row) => row.command)).size).toBe(2);
    expect(record.rows.map((row) => row.deployment)).toEqual([
      { harness: 'open-source-self-hosted', model: 'closed-source-api' },
      { harness: 'open-source-self-hosted', model: 'closed-source-api' },
    ]);
  });

  it('prints the census and one per-game line per backbone', () => {
    const lines = submissionLines(build());
    expect(lines[0]).toContain('[alfworld-submission] fixture models=deepseek-flash,deepseek-v4-pro arms=4 rows=2 qcri=6/6');
    expect(lines[0]).toContain('cost=$3.0000 (CNY 21.6000) calls=300');
    expect(lines[1]).toContain('deepseek-flash 90.00% [');
    expect(lines[1]).toContain('delta=+20.00pp');
    expect(lines[1]).toContain('$0.0400/game CNY 0.2880/game');
    expect(lines[2]).toContain('deepseek-v4-pro 60.00% [');
    expect(lines[2]).toContain('delta=+40.00pp');
  });

  it('recomputes a stored record and refuses any edited claim', () => {
    const input = fixture();
    const record = build(input);
    expect(() => checkAlfworldSubmission(record, input)).not.toThrow();
    const edited = { ...record, census: { ...record.census, calls: 301 } };
    expect(() => checkAlfworldSubmission(edited as any, input)).toThrow(/does not recompute/);
  });

  it('refuses a matrix that is not a certified public matrix', () => {
    const input = fixture();
    (input.matrix as any).schema = 'other';
    expect(() => build(input)).toThrow(/not a microglia\.public-matrix\/1 record/);
  });

  it('refuses an audit record of the wrong schema', () => {
    const input = fixture();
    (input.audit as any).schema = 'other';
    expect(() => build(input)).toThrow(/not an alfworld-audit record/);
  });

  it('refuses a missing, duplicated or extra contrast', () => {
    const missing = fixture();
    (missing.matrix as any).contrasts.pop();
    expect(() => build(missing)).toThrow(/missing contrast/);
    const duplicate = fixture();
    (duplicate.matrix as any).contrasts[1].id = FLASH_ID;
    expect(() => build(duplicate)).toThrow(/duplicate contrast/);
    const extra = fixture();
    (extra.matrix as any).contrasts.push(contrast('alfworld/extra', FLASH, [7, 9]));
    expect(build(extra).rows).toHaveLength(2);
  });

  it('refuses a contrast that is not a significant BENEFIT or is not QCRI 9/9', () => {
    const unresolved = fixture();
    (unresolved.matrix as any).contrasts[0].verdict = 'UNRESOLVED';
    expect(() => build(unresolved)).toThrow(/BENEFIT/);
    const weak = fixture();
    (weak.matrix as any).contrasts[0].noise = { state: 'unresolved', mdePp: 8 };
    expect(() => build(weak)).toThrow(/significant/);
    const badQcri = fixture();
    (badQcri.matrix as any).contrasts[0].qcri = { passed: 8, of: 9, ok: false, issues: [{ field: 'cost', reason: 'missing' }] };
    expect(() => build(badQcri)).toThrow(/QCRI 8\/9/);
  });

  it('refuses a card whose model, sample or arms disagree with the audited cell', () => {
    const wrongModel = fixture();
    (wrongModel.matrix as any).contrasts[0].card = card(PRO);
    expect(() => build(wrongModel)).toThrow(/card model/);
    const wrongSample = fixture();
    (wrongSample.matrix as any).contrasts[0].card = { ...card(FLASH), sample: 11, harnessHash: 'c'.repeat(64) };
    expect(() => build(wrongSample)).toThrow(/card sample/);
    const wrongArms = fixture();
    (wrongArms.matrix as any).contrasts[0].card = { ...card(FLASH), arms: [CONTROL], harnessHash: 'd'.repeat(64) };
    expect(() => build(wrongArms)).toThrow(/card arms/);
  });

  it('refuses an audited cell whose trace disagrees with the contrast accuracy', () => {
    const input = fixture();
    (input.audit as any).cells[0].episodes = cell(FLASH, TREATMENT, 8, 0.4, 40).episodes;
    expect(() => build(input)).toThrow(/trace has 8 wins/);
  });

  it('refuses a cell with the wrong game count, an invalid bill or a duplicate', () => {
    const games = fixture();
    (games.audit as any).cells[0].games = 11;
    expect(() => build(games)).toThrow(/audits 11 games/);
    const bill = fixture();
    (bill.audit as any).cells[0].cost = { usd: -1, calls: 40 };
    expect(() => build(bill)).toThrow(/cost/);
    const duplicate = fixture();
    (duplicate.audit as any).cells[1].arm = TREATMENT;
    expect(() => build(duplicate)).toThrow(/duplicate cell/);
    const missing = fixture();
    (missing.audit as any).cells.pop();
    expect(() => build(missing)).toThrow(/no cell for/);
  });

  it('refuses a delta that is not the difference of the two audited success rates', () => {
    const input = fixture();
    (input.matrix as any).contrasts[0].deltaPp = 21;
    expect(() => build(input)).toThrow(/delta/);
  });

  it('refuses a package whose sources are absent or malformed', () => {
    const empty = fixture();
    empty.sources = [];
    expect(() => build(empty)).toThrow(/sources/);
    const badHash = fixture();
    (badHash.sources[0] as any).sha256 = 'xyz';
    expect(() => build(badHash)).toThrow(/sha256/);
  });
});


describe('the refusal branches of the ALFWorld submission package', () => {
  function refuses(mutator: (input: AlfworldSubmissionInput) => void, pattern: RegExp): void {
    const input = fixture();
    mutator(input);
    expect(() => build(input)).toThrow(pattern);
  }

  it('refuses empty names', () => {
    refuses((input) => { (input as any).id = ''; }, /id must be a non-empty string/);
    refuses((input) => { (input as any).command = '   '; }, /command must be a non-empty string/);
  });

  it('refuses malformed source entries', () => {
    refuses((input) => { (input.sources[0] as any) = null; }, /sources\[0\] must be an object/);
    refuses((input) => { (input.sources[0] as any).path = ''; }, /path must be a non-empty string/);
    refuses((input) => { (input.sources[0] as any).kind = 'other'; }, /kind must be public-matrix or audit/);
    refuses((input) => { (input.sources[1] as any).path = input.sources[0]!.path; }, /duplicate source path/);
  });

  it('refuses a malformed audit cell before reading its wins', () => {
    refuses((input) => { (input.audit as any).cells = []; }, /cells must be a non-empty list/);
    refuses((input) => { (input.audit as any).cells[0].model = ''; }, /audit cell model must be a non-empty string/);
    refuses((input) => { (input.audit as any).cells[0].games = 0; }, /games must be a positive integer/);
    refuses((input) => { (input.audit as any).cells[0].episodes = null; }, /episodes must be a list/);
    refuses((input) => { (input.audit as any).cells[0].cost = { usd: 0.4, calls: 0 }; }, /cost must be a non-negative finite bill/);
  });

  it('refuses an episode whose trace cannot be read', () => {
    refuses((input) => {
      (input.audit as any).cells[0].episodes = cell(FLASH, TREATMENT, 9, 0.4, 40).episodes.slice(0, 9);
    }, /carries 9 episodes/);
    refuses((input) => {
      (input.audit as any).cells[0].episodes[0] = ['g', 'examine', 'yes', 2, 2, false, false, '00'];
    }, /no won flag/);
  });

  it('refuses a contrast row that cannot be published', () => {
    refuses((input) => { (input.matrix as any).contrasts[0].model = 'other'; }, /model is 'other'/);
    refuses((input) => { (input.matrix as any).contrasts[0].lane = 'bird'; }, /lane is not alfworld/);
    refuses((input) => { (input.matrix as any).contrasts[0].mdePp = 30; }, /BENEFIT does not clear/);
    refuses((input) => { (input.matrix as any).contrasts[0].qcri = null; }, /QCRI undefined\/9/);
    refuses((input) => { (input.matrix as any).contrasts[0].card = null; }, /no Harness Card/);
    refuses((input) => {
      (input.matrix as any).contrasts[0].card = { ...card(FLASH), lane: 'bird', harnessHash: 'e'.repeat(64) };
    }, /card lane is not alfworld/);
  });

  it('refuses a matrix whose contrast list or identity is malformed', () => {
    refuses((input) => { (input.matrix as any).contrasts = null; }, /contrasts must be a list/);
    refuses((input) => {
      (input.matrix as any).contrasts[1].id = (input.matrix as any).contrasts[0].id;
      (input.matrix as any).contrasts.push(contrast(PRO_ID, PRO, [2, 6]));
    }, /duplicate contrast id/);
    refuses((input) => { (input.matrix as any).contrasts[0].baselineAccuracy = 0.5; }, /trace has 7 control wins/);
  });

  it('refuses two backbones that share one Harness Card', () => {
    refuses((input) => {
      const c = card(FLASH);
      (input.matrix as any).contrasts[1].card = c;
      const row = (input.matrix as any).contrasts[1];
      row.qcri = qcriCheck({
        metric: 'success@1',
        magnitude: row.deltaPp / 100,
        interval: { low: row.ciLowPp / 100, high: row.ciHighPp / 100 },
        cost: row.cost,
        card: c,
        rawTrajectoryRef: row.rawTrajectoryRef,
      });
    }, /card model/);
  });
});


describe('the remaining source and QCRI recomputation refusals', () => {
  function refuses(mutator: (input: AlfworldSubmissionInput) => void, pattern: RegExp): void {
    const input = fixture();
    mutator(input);
    expect(() => build(input)).toThrow(pattern);
  }

  it('refuses two sources of the same kind', () => {
    refuses((input) => { (input.sources[1] as any).kind = 'public-matrix'; }, /one public-matrix and one audit/);
  });

  it('refuses a stored QCRI 9/9 that no longer recomputes', () => {
    refuses((input) => { (input.matrix as any).contrasts[0].metric = ''; }, /stored QCRI report does not recompute/);
  });
});

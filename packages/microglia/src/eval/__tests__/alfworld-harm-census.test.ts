/**
 * The R435 harm census: arithmetic over a compact audit and two readings, with every malformed
 * source refused before a number is returned, plus an anchor test against the committed R434
 * audit and readings.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../bin/lib.js';
import {
  CONTROL_ARM,
  DISTILLED_ARM,
  HARM_AUDIT_SCHEMA,
  HARM_CENSUS_METRIC,
  HARM_CENSUS_SCHEMA,
  PACKS_ARM,
  RETRIEVED_ARM,
  STEP_CAP,
  buildHarmAudit,
  buildHarmCensus,
  fisherTwoSided,
  harmCensusLine,
  parseAudit,
  type HarmAudit,
  type HarmCensusRecord,
} from '../alfworld-harm-census.js';

function episode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gamefile: 'g0',
    task_kind: 'clean',
    won: true,
    calls: 2,
    steps: 2,
    invalid_actions: 0,
    budget_exhausted: false,
    pack_chars: 100,
    pack_digest: 'd0',
    uses_move: true,
    ...overrides,
  };
}

function rawEpisode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gamefile: 'g0',
    task_kind: 'clean',
    won: true,
    calls: 2,
    steps: 2,
    invalid_actions: 0,
    budget_exhausted: false,
    pack_chars: 100,
    pack_digest: 'd0',
    commands: ['go to cabinet 1', 'move cup 1 to cabinet 1'],
    ...overrides,
  };
}

/** Eight games, control wins six; packs harms two (one below the cap), retrieved harms one. */
function auditFixture(): HarmAudit {
  const control = [
    episode({ gamefile: 'g0', task_kind: 'clean', won: true, calls: 2, steps: 2, uses_move: true }),
    episode({ gamefile: 'g1', task_kind: 'heat', won: true, calls: 4, steps: 4, uses_move: true }),
    episode({ gamefile: 'g2', task_kind: 'put', won: true, calls: 6, steps: 6, uses_move: false }),
    episode({ gamefile: 'g3', task_kind: 'cool', won: true, calls: 8, steps: 8, uses_move: true }),
    episode({ gamefile: 'g4', task_kind: 'heat', won: true, calls: 10, steps: 10, uses_move: true }),
    episode({ gamefile: 'g5', task_kind: 'heat', won: true, calls: 12, steps: 12, uses_move: true }),
    episode({ gamefile: 'g6', task_kind: 'examine', won: false, calls: 50, steps: 50, invalid_actions: 7, budget_exhausted: true, pack_chars: 0, pack_digest: '', uses_move: false }),
    episode({ gamefile: 'g7', task_kind: 'puttwo', won: false, calls: 50, steps: 50, budget_exhausted: true, pack_chars: 0, pack_digest: '', uses_move: false }),
  ];
  const packs = [
    episode({ gamefile: 'g0', task_kind: 'clean', won: true, calls: 2, steps: 2, uses_move: true }),
    episode({ gamefile: 'g1', task_kind: 'heat', won: true, calls: 3, steps: 3, uses_move: true }),
    episode({ gamefile: 'g2', task_kind: 'put', won: true, calls: 5, steps: 5, uses_move: true }),
    episode({ gamefile: 'g3', task_kind: 'cool', won: true, calls: 8, steps: 8, uses_move: false }),
    episode({ gamefile: 'g4', task_kind: 'heat', won: false, calls: 50, steps: 50, invalid_actions: 11, budget_exhausted: true, pack_chars: 200, pack_digest: 'd4', uses_move: false }),
    episode({ gamefile: 'g5', task_kind: 'heat', won: false, calls: 40, steps: 40, invalid_actions: 4, budget_exhausted: true, pack_chars: 200, pack_digest: 'd5', uses_move: false }),
    episode({ gamefile: 'g6', task_kind: 'examine', won: true, calls: 20, steps: 20, pack_chars: 200, pack_digest: 'd6', uses_move: true }),
    episode({ gamefile: 'g7', task_kind: 'puttwo', won: true, calls: 30, steps: 30, pack_chars: 200, pack_digest: 'd7', uses_move: true }),
  ];
  const retrieved = [
    episode({ gamefile: 'g0', task_kind: 'clean', won: true, calls: 2, steps: 2, uses_move: true }),
    episode({ gamefile: 'g1', task_kind: 'heat', won: true, calls: 4, steps: 4, uses_move: true }),
    episode({ gamefile: 'g2', task_kind: 'put', won: true, calls: 6, steps: 6, uses_move: true }),
    episode({ gamefile: 'g3', task_kind: 'cool', won: true, calls: 7, steps: 7, uses_move: false }),
    episode({ gamefile: 'g4', task_kind: 'heat', won: true, calls: 11, steps: 11, uses_move: true }),
    episode({ gamefile: 'g5', task_kind: 'heat', won: false, calls: 50, steps: 50, invalid_actions: 9, budget_exhausted: false, pack_chars: 150, pack_digest: 'r5', uses_move: false }),
    episode({ gamefile: 'g6', task_kind: 'examine', won: true, calls: 20, steps: 20, pack_chars: 150, pack_digest: 'r6', uses_move: true }),
    episode({ gamefile: 'g7', task_kind: 'puttwo', won: true, calls: 25, steps: 25, pack_chars: 150, pack_digest: 'r7', uses_move: true }),
  ];
  return {
    schema: HARM_AUDIT_SCHEMA,
    id: 'alfworld-audit-fixture',
    source: { run: 1, shards: [{ name: 'arm-none-0.json', sha256: 'aa' }] },
    max_steps: STEP_CAP,
    cells: [
      { model: 'deepseek-flash', arm: CONTROL_ARM, episodes: control as never },
      { model: 'deepseek-flash', arm: PACKS_ARM, episodes: packs as never },
      { model: 'deepseek-flash', arm: RETRIEVED_ARM, episodes: retrieved as never },
    ],
  };
}

function readingsFixture(): { r426: Record<string, unknown>; r434: Record<string, unknown> } {
  return {
    r434: {
      readings: [
        { treatment: PACKS_ARM, control: CONTROL_ARM, games: 8, wins: { [PACKS_ARM]: 6, [CONTROL_ARM]: 6 }, engagement: { harmed: 2, diverged: 4, harm_share: 0.5 } },
        { treatment: RETRIEVED_ARM, control: CONTROL_ARM, games: 8, wins: { [RETRIEVED_ARM]: 7, [CONTROL_ARM]: 6 }, engagement: { harmed: 1, diverged: 3, harm_share: 0.333333 } },
      ],
      carried: {
        [PACKS_ARM]: { mean: 1, by_chars: { '100': 4, '200': 4 } },
        [RETRIEVED_ARM]: { mean: 1, by_chars: { '150': 8 } },
      },
    },
    r426: {
      readings: [
        { treatment: DISTILLED_ARM, control: CONTROL_ARM, games: 8, wins: { [DISTILLED_ARM]: 7, [CONTROL_ARM]: 5 }, engagement: { harmed: 0, diverged: 5, harm_share: 0 } },
      ],
      carried: { [DISTILLED_ARM]: { mean: 4, by_chars: { '1312': 8 } } },
    },
  };
}

function input(overrides: Record<string, unknown> = {}): Parameters<typeof buildHarmCensus>[0] {
  const { r426, r434 } = readingsFixture();
  return {
    id: 'poc-harm-census-fixture',
    command: 'pnpm eval:alfworld-harm-census -- --write --slices fixture',
    sources: [{ path: 'audit.json', sha256: 'abc' }],
    audit: auditFixture(),
    r426,
    r434,
    ...overrides,
  };
}

function cloned<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A working input whose audit episode `index` of `arm` is mutated by `patch`. */
function withEpisode(arm: string, index: number, patch: Record<string, unknown>): unknown {
  const audit = cloned(auditFixture()) as unknown as { cells: { arm: string; episodes: Record<string, unknown>[] }[] };
  const cell = audit.cells.find((entry) => entry.arm === arm)!;
  cell.episodes[index] = { ...cell.episodes[index], ...patch };
  return audit;
}

function rejects(run: () => unknown, pattern: RegExp): void {
  expect(run).toThrow(pattern);
}

describe('the Fisher exact helper', () => {
  it('reproduces the R434 table (8/125 vs 0/129)', () => {
    expect(fisherTwoSided(8, 117, 0, 129)).toBeCloseTo(0.00306, 5);
    expect(fisherTwoSided(7, 118, 0, 129)).toBeCloseTo(0.006405, 5);
    expect(fisherTwoSided(8, 117, 7, 118)).toBe(1);
  });

  it('refuses a malformed table', () => {
    rejects(() => fisherTwoSided(-1, 1, 1, 1), /fisher cell a/);
    rejects(() => fisherTwoSided(1, 1.5, 1, 1), /fisher cell b/);
    rejects(() => fisherTwoSided(1, 1, -1, 1), /fisher cell c/);
    rejects(() => fisherTwoSided(1, 1, 1, Number.NaN), /fisher cell d/);
    rejects(() => fisherTwoSided(0, 0, 0, 0), /at least one observation/);
  });
});

describe('parseAudit', () => {
  it('accepts the fixture and canonicalises episode order', () => {
    const audit = parseAudit(auditFixture());
    expect(audit.max_steps).toBe(STEP_CAP);
    expect(audit.cells.map((cell) => cell.arm)).toEqual([CONTROL_ARM, PACKS_ARM, RETRIEVED_ARM].sort());
    expect(audit.id).toBe('alfworld-audit-fixture');
    expect(audit.source.run).toBe(1);
  });

  it('sorts episodes that arrive out of order', () => {
    const shuffled = cloned(auditFixture()) as unknown as { cells: { episodes: unknown[] }[] };
    for (const cell of shuffled.cells) cell.episodes.reverse();
    const audit = parseAudit(shuffled);
    expect(audit.cells[0]!.episodes.map((row) => row.gamefile)).toEqual(['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
  });

  it('refuses anything that is not a harm audit', () => {
    rejects(() => parseAudit(null), /must be an object/);
    rejects(() => parseAudit({ schema: 'other' }), /not a harm audit record/);
    const base = cloned(auditFixture()) as unknown as Record<string, any>;
    rejects(() => parseAudit({ ...base, source: null }), /source must be an object/);
    rejects(() => parseAudit({ ...base, source: { run: 1, shards: 'x' } }), /shards must be a list/);
    rejects(() => parseAudit({ ...base, source: { run: 1, shards: [null] } }), /shards\[0\] must be an object/);
    rejects(() => parseAudit({ ...base, source: { run: 1, shards: [{ name: '', sha256: 'a' }] } }), /shards\[0\]\.name/);
    rejects(() => parseAudit({ ...base, source: { run: 1, shards: [{ name: 'a', sha256: 2 }] } }), /shards\[0\]\.sha256/);
    rejects(() => parseAudit({ ...base, source: { run: -1, shards: [] } }), /source\.run/);
    rejects(() => parseAudit({ ...base, cells: 'x' }), /cells must be a list/);
    rejects(() => parseAudit({ ...base, cells: [null] }), /cells\[0\] must be an object/);
    rejects(() => parseAudit({ ...base, cells: [{ model: 'm', arm: 'a', episodes: 'x' }] }), /episodes must be a list/);
    rejects(() => parseAudit({ ...base, cells: [{ model: 'm', arm: 'a', episodes: [null] }] }), /episodes\[0\] must be an object/);
    rejects(() => parseAudit({ ...base, max_steps: 49 }), /max_steps must be 50/);
    rejects(() => parseAudit({ ...base, id: '' }), /audit\.id/);
    rejects(() => parseAudit({ ...base, cells: [] }), /needs a control cell/);
    const two = base['cells'].slice(0, 2).map((cell: any) => ({ ...cell, arm: 'same' }));
    rejects(() => parseAudit({ ...base, cells: two }), /lists arm same twice/);
    const [first, second] = base['cells'];
    const aset = { ...first, arm: 'a' };
    const bset = { ...second, arm: 'b', episodes: second.episodes.slice(1) };
    rejects(() => parseAudit({ ...base, cells: [aset, bset] }), /does not cover the same games/);
    rejects(
      () => parseAudit({ ...base, cells: [{ ...first, episodes: [first.episodes[0], first.episodes[0]] }, second] }),
      /lists g0 twice/,
    );
  });

  it('refuses every malformed episode field', () => {
    const base = cloned(auditFixture()) as unknown as Record<string, any>;
    const firstCell = base['cells'][0] as any;
    const check = (patch: Record<string, unknown>, pattern: RegExp): void => {
      const cell = { ...firstCell, episodes: [{ ...firstCell.episodes[0], ...patch }, ...firstCell.episodes.slice(1)] };
      rejects(() => parseAudit({ ...base, cells: [cell, ...base['cells'].slice(1)] }), pattern);
    };
    check({ gamefile: 1 }, /gamefile must be a non-empty string/);
    check({ task_kind: '' }, /task_kind must be a non-empty string/);
    check({ won: 'yes' }, /won must be a boolean/);
    check({ calls: -1 }, /calls must be a non-negative integer/);
    check({ steps: 1.5 }, /steps must be a non-negative integer/);
    check({ invalid_actions: '0' }, /invalid_actions must be a non-negative integer/);
    check({ budget_exhausted: 0 }, /budget_exhausted must be a boolean/);
    check({ pack_chars: -2 }, /pack_chars must be a non-negative integer/);
    check({ pack_digest: 7 }, /pack_digest must be a string/);
    check({ uses_move: 'no' }, /uses_move must be a boolean/);
  });
});

describe('buildHarmAudit', () => {
  function slice(arm: string, episodes: Record<string, unknown>[]): string {
    return JSON.stringify({ summary: { model: 'deepseek-flash', arm_label: arm }, episodes });
  }

  it('compacts slices into one sorted cell per arm and reads the move verb', () => {
    const audit = buildHarmAudit({
      id: 'alfworld-audit-fixture',
      run: 9,
      shards: [
        { name: 'arm-packs-1.json', sha256: 'b2', text: slice(PACKS_ARM, [rawEpisode({ gamefile: 'g1', commands: ['put cup 1 in/on cabinet 1'] })]) },
        { name: 'arm-packs-0.json', sha256: 'b1', text: slice(PACKS_ARM, [rawEpisode({ gamefile: 'g0', commands: ['go to x', 'move cup 1 to cabinet 1'] })]) },
        { name: 'arm-none-0.json', sha256: 'b0', text: slice(CONTROL_ARM, [rawEpisode({ gamefile: 'g0' }), rawEpisode({ gamefile: 'g1' })]) },
        { name: 'arm-retrieved-0.json', sha256: 'b3', text: slice(RETRIEVED_ARM, [rawEpisode({ gamefile: 'g1' }), rawEpisode({ gamefile: 'g0' })]) },
      ],
    });
    expect(audit.source.shards.map((shard) => shard.name)).toEqual(['arm-packs-1.json', 'arm-packs-0.json', 'arm-none-0.json', 'arm-retrieved-0.json']);
    expect(audit.source.run).toBe(9);
    const packs = audit.cells.find((cell) => cell.arm === PACKS_ARM)!;
    expect(packs.episodes.map((row) => row.gamefile)).toEqual(['g0', 'g1']);
    expect(packs.episodes[0]!.uses_move).toBe(true);
    expect(packs.episodes[1]!.uses_move).toBe(false);
    expect(audit.cells.find((cell) => cell.arm === CONTROL_ARM)!.episodes.map((row) => row.gamefile)).toEqual(['g0', 'g1']);
    expect(audit.cells.map((cell) => cell.arm)).toEqual([CONTROL_ARM, PACKS_ARM, RETRIEVED_ARM]);
  });

  it('refuses malformed shards and disagrees', () => {
    rejects(() => buildHarmAudit({ id: 'x', run: 1, shards: [] }), /no shard documents/);
    rejects(() => buildHarmAudit({ id: 'x', run: 1, shards: [{ name: 'a.json', sha256: 'a', text: '{' }] }), /cannot parse slice/);
    rejects(() => buildHarmAudit({ id: 'x', run: 1, shards: [{ name: 'a.json', sha256: 'a', text: '[]' }] }), /a\.json must be an object/);
    rejects(
      () => buildHarmAudit({ id: 'x', run: 1, shards: [{ name: 'a.json', sha256: 'a', text: JSON.stringify({ summary: null, episodes: [] }) }] }),
      /a\.json\.summary must be an object/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [{ name: 'a.json', sha256: 'a', text: JSON.stringify({ summary: { model: '', arm_label: 'a' }, episodes: [] }) }],
        }),
      /summary\.model must be a non-empty string/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [{ name: 'a.json', sha256: 'a', text: JSON.stringify({ summary: { model: 'm', arm_label: '' }, episodes: [] }) }],
        }),
      /summary\.arm_label must be a non-empty string/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [{ name: 'a.json', sha256: 'a', text: JSON.stringify({ summary: { model: 'm', arm_label: 'a' }, episodes: 'x' }) }],
        }),
      /episodes must be a list/,
    );
    rejects(
      () => buildHarmAudit({ id: 'x', run: 1, shards: [{ name: 'a.json', sha256: 'a', text: slice('a', [rawEpisode({ commands: 'go' })]) }] }),
      /commands must be a list/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [
            { name: 'a.json', sha256: 'a', text: slice('a', [rawEpisode({ commands: ['go', 2] })]) },
            { name: 'b.json', sha256: 'b', text: slice('b', [rawEpisode({ commands: ['go'] })]) },
          ],
        }),
      /commands\[1\] must be a non-empty string/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [
            { name: 'a.json', sha256: 'a', text: slice('a', [rawEpisode()]) },
            { name: 'b.json', sha256: 'b', text: slice('a', [rawEpisode()]) },
            { name: 'c.json', sha256: 'c', text: slice('c', [rawEpisode()]) },
          ],
        }),
      /g0 appears twice in a/,
    );
    rejects(
      () =>
        buildHarmAudit({
          id: 'x',
          run: 1,
          shards: [
            { name: 'a.json', sha256: 'a', text: slice('a', [rawEpisode()]) },
            {
              name: 'b.json',
              sha256: 'b',
              text: JSON.stringify({ summary: { model: 'other', arm_label: 'a' }, episodes: [] }),
            },
            { name: 'c.json', sha256: 'c', text: slice('c', [rawEpisode({ gamefile: 'g1' })]) },
          ],
        }),
      /spans two models/,
    );
  });
});

describe('buildHarmCensus', () => {
  it('computes the per-arm census, overlap, form and findings', () => {
    const record = buildHarmCensus(input());
    expect(record.schema).toBe(HARM_CENSUS_SCHEMA);
    expect(record.metric).toBe(HARM_CENSUS_METRIC);
    expect(record.max_steps).toBe(STEP_CAP);
    expect(record.audit_id).toBe('alfworld-audit-fixture');

    const packs = record.arms[PACKS_ARM]!;
    expect(packs.games).toBe(8);
    expect(packs.wins).toBe(6);
    expect(packs.losses).toBe(2);
    expect(packs.losses_at_cap).toBe(1);
    expect(packs.losses_budget_exhausted).toBe(2);
    expect(packs.harmed).toBe(2);
    expect(packs.harmed_by_kind).toEqual({ heat: 2 });
    expect(packs.harm_rows.map((row) => row.gamefile)).toEqual(['g4', 'g5']);
    expect(packs.harm_rows[0]).toMatchObject({
      control_calls: 10,
      calls: 50,
      steps: 50,
      invalid_actions: 11,
      budget_exhausted: true,
      pack_chars: 200,
      pack_digest: 'd4',
      control_used_move: true,
      treatment_used_move: false,
    });
    expect(packs.harm_by_control_quartile).toEqual([
      { quartile: 1, games: 2, harmed: 0, rate: 0, min_calls: 2, max_calls: 4 },
      { quartile: 2, games: 1, harmed: 0, rate: 0, min_calls: 6, max_calls: 6 },
      { quartile: 3, games: 2, harmed: 1, rate: 0.5, min_calls: 8, max_calls: 10 },
      { quartile: 4, games: 1, harmed: 1, rate: 1, min_calls: 12, max_calls: 12 },
    ]);
    expect(packs.control_on_won).toEqual({
      calls: { mean: 7, median: 7, p90: 12, max: 12 },
      used_move: 5,
    });
    expect(packs.treatment_on_won).toEqual({
      calls: { mean: 18, median: 6.5, p90: 50, max: 50 },
      used_move: 3,
    });
    expect(packs.verbs).toEqual({
      use_move: { games: 5, wins: 5, rate: 1 },
      no_move: { games: 3, wins: 1, rate: 0.333333 },
    });
    expect(packs.harmed_move).toEqual({ control_used_move: 2, treatment_used_move: 0 });
    expect(packs.pack_chars).toEqual({ mean: 150, min: 100, max: 200 });

    const retrieved = record.arms[RETRIEVED_ARM]!;
    expect(retrieved.wins).toBe(7);
    expect(retrieved.losses).toBe(1);
    expect(retrieved.losses_at_cap).toBe(1);
    expect(retrieved.losses_budget_exhausted).toBe(0);
    expect(retrieved.harmed).toBe(1);
    expect(retrieved.harmed_by_kind).toEqual({ heat: 1 });
    expect(retrieved.pack_chars).toEqual({ mean: 118.75, min: 100, max: 150 });

    expect(record.overlap).toEqual({
      packs_harmed: 2,
      retrieved_harmed: 1,
      shared: 1,
      packs_only: 1,
      retrieved_only: 0,
      union: 2,
      jaccard: 0.5,
    });

    expect(record.form.rows).toEqual([
      expect.objectContaining({
        label: 'distilled-4-rules@anyline (R426)',
        arm: DISTILLED_ARM,
        entries: 4,
        chars: 1312,
        games: 8,
        wins: 7,
        rate: 0.875,
        harmed: 0,
        diverged: 5,
        harm_share: 0,
        harm_share_ci: [0, 0.434482],
      }),
      expect.objectContaining({ arm: PACKS_ARM, entries: 1, chars: 150, wins: 6, rate: 0.75, harmed: 2, diverged: 4, harm_share: 0.5 }),
      expect.objectContaining({ arm: RETRIEVED_ARM, entries: 1, chars: 150, wins: 7, rate: 0.875, harmed: 1, diverged: 3, harm_share: 0.333333 }),
    ]);
    expect(record.form.fisher).toEqual({
      distilled_vs_packs: fisherTwoSided(2, 2, 0, 5),
      distilled_vs_retrieved: fisherTwoSided(1, 2, 0, 5),
      packs_vs_retrieved: fisherTwoSided(2, 2, 1, 2),
    });

    const byId = Object.fromEntries(record.findings.map((finding) => [finding.id, finding]));
    expect(Object.keys(byId)).toEqual(['cap', 'tail', 'overlap', 'form', 'verb', 'control-parity']);
    expect(byId['cap']!.holds).toBe(false);
    expect(byId['tail']!.holds).toBe(true);
    expect(byId['overlap']!.holds).toBe(false);
    expect(byId['form']!.holds).toBe(false);
    expect(byId['verb']!.holds).toBe(true);
    expect(byId['control-parity']!.holds).toBe(false);
    expect(byId['cap']!.statement).toContain('packs 1/2 (budget_exhausted 2)');
    expect(record.limitations).toHaveLength(4);
    expect(record.sources).toEqual([{ path: 'audit.json', sha256: 'abc' }]);
  });

  it('handles odd control-won counts and tied control calls', () => {
    const audit = cloned(auditFixture()) as unknown as { cells: { arm: string; episodes: Record<string, unknown>[] }[] };
    for (const cell of audit.cells) {
      const row = cell.episodes.find((entry) => entry['gamefile'] === 'g3')!;
      row['won'] = false;
    }
    const control = audit.cells.find((cell) => cell.arm === CONTROL_ARM)!;
    control.episodes.find((entry) => entry['gamefile'] === 'g1')!['calls'] = 2;
    const { r426, r434 } = readingsFixture();
    const doc = cloned(r434) as unknown as { readings: Record<string, any>[] };
    doc.readings[0]!['wins'][PACKS_ARM] = 5;
    doc.readings[1]!['wins'][RETRIEVED_ARM] = 6;
    const record = buildHarmCensus(input({ audit, r426, r434: doc }));
    expect(record.arms[PACKS_ARM]!.control_on_won.calls.median).toBe(6);
    expect(record.arms[PACKS_ARM]!.control_on_won.calls.max).toBe(12);
    expect(record.arms[PACKS_ARM]!.wins).toBe(5);
  });

  it('reports a zero-harm, zero-control-win audit without dividing by zero', () => {
    const audit = cloned(auditFixture()) as unknown as { cells: { arm: string; episodes: Record<string, unknown>[] }[] };
    for (const cell of audit.cells) {
      for (const row of cell.episodes) row['won'] = false;
    }
    const { r426, r434 } = readingsFixture();
    const doc = cloned(r434) as unknown as { readings: Record<string, any>[] };
    for (const reading of doc.readings) {
      reading['wins'][reading['treatment']] = 0;
      reading['wins'][CONTROL_ARM] = 0;
      reading['engagement'] = { harmed: 0, diverged: 0, harm_share: 0 };
    }
    const distilled = cloned(r426) as unknown as { readings: Record<string, any>[] };
    distilled.readings[0]!['wins'][DISTILLED_ARM] = 0;
    distilled.readings[0]!['wins'][CONTROL_ARM] = 0;
    distilled.readings[0]!['engagement'] = { harmed: 0, diverged: 0, harm_share: 0 };
    const record = buildHarmCensus(input({ audit, r426: distilled, r434: doc }));
    const packs = record.arms[PACKS_ARM]!;
    expect(packs.harmed).toBe(0);
    expect(packs.harm_by_control_quartile.map((row) => row.games)).toEqual([0, 0, 0, 0]);
    expect(packs.control_on_won.calls).toEqual({ mean: 0, median: 0, p90: 0, max: 0 });
    expect(record.overlap.jaccard).toBe(0);
    expect(record.overlap.union).toBe(0);
    expect(record.form.fisher.packs_vs_retrieved).toBe(1);
  });

  it('treats a zero-diverged reading as a zero harm share', () => {
    const { r426, r434 } = readingsFixture();
    const doc = cloned(r434) as unknown as { readings: Record<string, any>[] };
    doc.readings[0]!['engagement'] = { harmed: 0, diverged: 0, harm_share: 0 };
    doc.readings[0]!['wins'][PACKS_ARM] = 8;
    const audit = cloned(auditFixture()) as unknown as { cells: { arm: string; episodes: Record<string, unknown>[] }[] };
    const packs = audit.cells.find((cell) => cell.arm === PACKS_ARM)!;
    for (const game of ['g4', 'g5']) {
      const row = packs.episodes.find((entry) => entry['gamefile'] === game)!;
      row['won'] = true;
    }
    const record = buildHarmCensus(input({ audit, r434: doc, r426 }));
    const row = record.form.rows.find((entry) => entry.arm === PACKS_ARM)!;
    expect(row.diverged).toBe(0);
    expect(row.harm_share).toBe(0);
    expect(row.harm_share_ci).toEqual([0, 0]);
  });

  it('refuses an audit without the cells the census needs', () => {
    const noControl = cloned(auditFixture()) as unknown as { cells: { arm: string }[] };
    noControl.cells = noControl.cells.filter((cell) => cell.arm !== CONTROL_ARM);
    rejects(() => buildHarmCensus(input({ audit: noControl })), /no control cell/);
    const noPacks = cloned(auditFixture()) as unknown as { cells: { arm: string }[] };
    noPacks.cells = noPacks.cells.filter((cell) => cell.arm !== PACKS_ARM);
    rejects(() => buildHarmCensus(input({ audit: noPacks })), /no packs@cortex-bm25\+anyline cell/);
    const noRetrieved = cloned(auditFixture()) as unknown as { cells: { arm: string }[] };
    noRetrieved.cells = noRetrieved.cells.filter((cell) => cell.arm !== RETRIEVED_ARM);
    rejects(() => buildHarmCensus(input({ audit: noRetrieved })), /no retrieved@k1\+kind\+anyline cell/);
  });

  it('refuses a reading that disagrees with the audit', () => {
    const { r426, r434 } = readingsFixture();
    const games = cloned(r434) as unknown as { readings: Record<string, any>[] };
    games.readings[0]!['games'] = 9;
    rejects(() => buildHarmCensus(input({ r434: games })), /has 9 games and the audit 8/);
    const wins = cloned(r434) as unknown as { readings: Record<string, any>[] };
    wins.readings[0]!['wins'][PACKS_ARM] = 7;
    rejects(() => buildHarmCensus(input({ r434: wins })), /has 7 wins and the audit 6/);
    const harmed = cloned(r434) as unknown as { readings: Record<string, any>[] };
    harmed.readings[0]!['engagement']['harmed'] = 3;
    rejects(() => buildHarmCensus(input({ r434: harmed })), /has 3 harmed games and the audit 2/);
    expect(r426).toBeTruthy();
  });

  it('refuses malformed readings and carried blocks', () => {
    const base = readingsFixture();
    const bad = (patch: (doc: Record<string, any>) => void, target: 'r434' | 'r426' = 'r434', pattern: RegExp): void => {
      const { r426, r434 } = cloned(base);
      patch(target === 'r434' ? r434 : r426);
      rejects(() => buildHarmCensus(input({ r426, r434 })), pattern);
    };
    bad((doc) => { doc.readings = 'x'; }, 'r434', /readings must be a list/);
    bad((doc) => { doc.readings = [null]; }, 'r434', /has no reading of packs/);
    bad((doc) => { doc.readings[0].treatment = 'other'; }, 'r434', /has no reading of packs/);
    bad((doc) => { doc.readings[0].wins = null; }, 'r434', /reading\.wins must be an object/);
    bad((doc) => { doc.readings[0].engagement = null; }, 'r434', /reading\.engagement must be an object/);
    bad((doc) => { doc.readings[0].engagement.harmed = 9; }, 'r434', /harmed exceeds diverged/);
    bad((doc) => { doc.carried = null; }, 'r434', /carried must be an object/);
    bad((doc) => { doc.carried[PACKS_ARM] = null; }, 'r434', /carried\.packs@cortex-bm25\+anyline must be an object/);
    bad((doc) => { doc.carried[PACKS_ARM].mean = -1; }, 'r434', /carried\.packs@cortex-bm25\+anyline\.mean/);
    bad((doc) => { doc.carried[PACKS_ARM].by_chars = 'x'; }, 'r434', /by_chars must be an object/);
    bad((doc) => { doc.carried[PACKS_ARM].by_chars = { abc: 1 }; }, 'r434', /by_chars key abc is not a length/);
    bad((doc) => { doc.carried[PACKS_ARM].by_chars = {}; }, 'r434', /by_chars is empty/);
    bad((doc) => { doc.carried[PACKS_ARM].by_chars = { '200': -1 }; }, 'r434', /by_chars\[200\] must be a non-negative integer/);
    bad((doc) => { doc.readings[0].games = '8'; }, 'r434', /reading\.games must be a non-negative integer/);
    bad((doc) => { doc.readings[0].wins[PACKS_ARM] = -1; }, 'r434', /wins\.packs@cortex-bm25\+anyline must be a non-negative integer/);
    bad((doc) => { doc.readings[0].wins[CONTROL_ARM] = 'six'; }, 'r434', /wins\.none@anyline must be a non-negative integer/);
    bad((doc) => { doc.readings[0].engagement.diverged = null; }, 'r434', /engagement\.diverged must be a non-negative integer/);
    bad((doc) => { doc.readings[0].engagement.harmed = null; }, 'r434', /engagement\.harmed must be a non-negative integer/);
    bad((doc) => { doc.readings = []; }, 'r426', /has no reading of always-in@anyline/);
  });

  it('refuses a reading that is not an object', () => {
    rejects(() => buildHarmCensus(input({ r434: null })), /the R434 reading must be an object/);
  });

  it('reports a finding-led summary line', () => {
    const line = harmCensusLine(buildHarmCensus(input()));
    expect(line).toContain('[alfworld-harm-census] packs=6/8 harmed=2 at_cap=1/2');
    expect(line).toContain('retrieved=7/8 harmed=1 at_cap=1/1');
    expect(line).toContain('overlap=1 jaccard=0.5');
    expect(line).toContain('findings=2/6');
  });

  it('refuses to summarise a record missing a form row', () => {
    const record = cloned(buildHarmCensus(input())) as HarmCensusRecord;
    const broken = { ...record, form: { ...record.form, rows: record.form.rows.filter((row) => row.arm !== DISTILLED_ARM) } };
    rejects(() => harmCensusLine(broken), /no form row for arm always-in@anyline/);
  });
});

describe('the committed R434 census', () => {
  const auditText = readFileSync(repoRoot('eval/results/history/alfworld-audit-r434.json'), 'utf8');
  const r426Text = readFileSync(repoRoot('eval/results/history/alfworld-r426-reading.json'), 'utf8');
  const r434Text = readFileSync(repoRoot('eval/results/history/alfworld-r434-reading.json'), 'utf8');
  const record = buildHarmCensus({
    id: 'poc-alfworld-harm-census-r435',
    command: 'x',
    sources: [],
    audit: JSON.parse(auditText),
    r426: JSON.parse(r426Text),
    r434: JSON.parse(r434Text),
  });

  it('reads the R434 arms and the R426 distilled row', () => {
    expect(record.audit_id).toBe('alfworld-audit-r434');
    const packs = record.arms[PACKS_ARM]!;
    const retrieved = record.arms[RETRIEVED_ARM]!;
    expect([packs.games, packs.wins, packs.harmed, packs.losses_at_cap, packs.losses]).toEqual([134, 120, 8, 14, 14]);
    expect([packs.losses_budget_exhausted, packs.pack_chars.min, packs.pack_chars.max]).toEqual([12, 1420, 7076]);
    expect([retrieved.games, retrieved.wins, retrieved.harmed, retrieved.losses_at_cap, retrieved.losses]).toEqual([134, 122, 7, 12, 12]);
    expect(retrieved.losses_budget_exhausted).toBe(12);
    expect(record.overlap).toEqual({
      packs_harmed: 8,
      retrieved_harmed: 7,
      shared: 4,
      packs_only: 4,
      retrieved_only: 3,
      union: 11,
      jaccard: 0.363636,
    });
    const distilled = record.form.rows.find((row) => row.arm === DISTILLED_ARM)!;
    expect([distilled.entries, distilled.chars, distilled.wins, distilled.harmed, distilled.diverged]).toEqual([4, 1312, 132, 0, 129]);
    expect(record.form.fisher.distilled_vs_packs).toBe(0.00306);
    expect(record.form.fisher.distilled_vs_retrieved).toBe(0.006405);
    expect(record.form.fisher.packs_vs_retrieved).toBe(1);
  });

  it('holds every registered finding', () => {
    expect(record.findings.every((finding) => finding.holds)).toBe(true);
    const verb = record.findings.find((finding) => finding.id === 'verb')!;
    expect(verb.statement).toContain('control issued move on 7 and packs on 1');
    expect(record.arms[PACKS_ARM]!.harm_by_control_quartile.map((row) => row.harmed)).toEqual([0, 1, 1, 6]);
    expect(record.arms[RETRIEVED_ARM]!.harm_by_control_quartile.map((row) => row.harmed)).toEqual([1, 0, 2, 4]);
  });
});

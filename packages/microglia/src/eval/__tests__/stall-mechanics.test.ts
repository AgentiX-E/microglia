/**
 * The no-op stall decomposition is arithmetic over paired archived traces. These tests pin every
 * branch: validation of each field, the four outcome classes, the three run statistics, the two
 * mechanism rates with their Wilson intervals, byte-for-byte check, and the print lines. A smoke
 * against the real archived audit pins the published reading so it cannot drift.
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  buildStallMechanics,
  checkStallMechanics,
  stallMechanicsLines,
  STALL_MECHANICS_SCHEMA,
  STALL_MECHANICS_METRIC,
  DEFAULT_THRESHOLDS,
  type StallMechanicsInput,
  type GameInput,
  type ModelInput,
} from '../stall-mechanics.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../../../');

function sha(seed: string): string {
  const hex = [...seed].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return (hex + '0'.repeat(64)).slice(0, 64);
}

function game(over: Partial<GameInput> & { id: string }): GameInput {
  return {
    id: over.id,
    kind: over.kind ?? 'put',
    controlWon: over.controlWon ?? false,
    treatmentWon: over.treatmentWon ?? false,
    controlTrace: over.controlTrace ?? '000',
    treatmentTrace: over.treatmentTrace ?? '000',
    controlSteps: over.controlSteps ?? 3,
    treatmentSteps: over.treatmentSteps ?? 3,
  };
}

function fixture(): StallMechanicsInput {
  const models: ModelInput[] = [
    {
      model: 'm1',
      games: [
        // gain: control stalls terminally (0001111), memory finishes clean (0000)
        game({ id: 'g1', controlWon: false, treatmentWon: true, controlTrace: '0001111', treatmentTrace: '0000', controlSteps: 7, treatmentSteps: 4 }),
        // regression: control clean, memory stalls terminally
        game({ id: 'g2', controlWon: true, treatmentWon: false, controlTrace: '000', treatmentTrace: '0011111', controlSteps: 3, treatmentSteps: 7 }),
        // bothWin
        game({ id: 'g3', controlWon: true, treatmentWon: true, controlTrace: '010', treatmentTrace: '001', controlSteps: 3, treatmentSteps: 3 }),
        // bothLose with an empty trace
        game({ id: 'g4', controlWon: false, treatmentWon: false, controlTrace: '', treatmentTrace: '', controlSteps: 0, treatmentSteps: 0 }),
      ],
    },
  ];
  return {
    id: 'poc-stall-mechanics',
    command: 'pnpm eval:stall-mechanics -- --record poc-stall-mechanics-r328 --write',
    sources: [{ path: 'audit.json', sha256: sha('audit') }],
    noOpChar: '1',
    thresholds: [3, 5],
    models,
  };
}

describe('stall-mechanics projection', () => {
  it('fixes the schema, metric and default thresholds', () => {
    expect(STALL_MECHANICS_SCHEMA).toBe('microglia.stall-mechanics/1');
    expect(STALL_MECHANICS_METRIC).toBe('stall-mechanics@no-op@success@1');
    expect(DEFAULT_THRESHOLDS).toEqual([3, 5, 10]);
  });

  it('classifies the four outcome cells from paired wins', () => {
    const record = buildStallMechanics(fixture());
    const m = record.models[0]!;
    expect(m.games).toBe(4);
    expect(m.classes.find((c) => c.key === 'gain')!.games).toBe(1);
    expect(m.classes.find((c) => c.key === 'regression')!.games).toBe(1);
    expect(m.classes.find((c) => c.key === 'bothWin')!.games).toBe(1);
    expect(m.classes.find((c) => c.key === 'bothLose')!.games).toBe(1);
    expect(record.census).toEqual({
      models: 1, games: 4, gains: 1, regressions: 1, bothWin: 1, bothLose: 1, emptyTraces: 1,
    });
  });

  it('counts no-ops, longest run and terminal run correctly', () => {
    const record = buildStallMechanics(fixture());
    const m = record.models[0]!;
    const gain = m.classes.find((c) => c.key === 'gain')!;
    // control '0001111': 4 no-ops, longest 4, terminal 4; treatment '0000': 0/0/0
    expect(gain.control.meanNoOps).toBe(4);
    expect(gain.control.meanLongestRun).toBe(4);
    expect(gain.control.meanTerminalRun).toBe(4);
    expect(gain.treatment.meanNoOps).toBe(0);
    expect(gain.treatment.meanTerminalRun).toBe(0);
  });

  it('computes no-op rate as zero on an empty trace rather than NaN', () => {
    const record = buildStallMechanics(fixture());
    const bothLose = record.models[0]!.classes.find((c) => c.key === 'bothLose')!;
    expect(bothLose.control.meanNoOpRatePct).toBe(0);
    expect(bothLose.treatment.meanNoOps).toBe(0);
    expect(Number.isFinite(bothLose.control.meanNoOpRatePct)).toBe(true);
  });

  it('marks terminal stalls at each threshold', () => {
    const record = buildStallMechanics(fixture());
    const gain = record.models[0]!.classes.find((c) => c.key === 'gain')!;
    // control terminal run 4 -> stalls at K=3 and K=5? 4>=5 false, so only K=3
    expect(gain.control.stalled).toEqual([1, 0]);
    const regression = record.models[0]!.classes.find((c) => c.key === 'regression')!;
    // treatment '0011111' terminal 5 -> stalls at K=3 and K=5
    expect(regression.treatment.stalled).toEqual([1, 1]);
  });

  it('computes induced regression and broken gain with Wilson intervals', () => {
    const record = buildStallMechanics(fixture());
    const k3 = record.models[0]!.byThreshold.find((m) => m.threshold === 3)!;
    // regression g2: treatment terminal 5>=3, control 0<3 -> induced
    expect(k3.inducedRegression).toEqual({ count: 1, eligible: 1, ratePct: 100, ciLowPct: 20.6549, ciHighPct: 100 });
    // gain g1: control terminal 4>=3, treatment 0<3 -> broken
    expect(k3.brokenGain.count).toBe(1);
    expect(k3.brokenGain.eligible).toBe(1);
    expect(k3.brokenGain.ratePct).toBe(100);
    expect(k3.brokenGain.ciLowPct).toBeLessThan(100);
    expect(k3.brokenGain.ciHighPct).toBe(100);
  });

  it('reports a zero-width interval when no eligible games exist', () => {
    const input = fixture();
    input.models = [{ model: 'only', games: [game({ id: 'w', controlWon: true, treatmentWon: true })] }];
    const record = buildStallMechanics(input);
    const m = record.overall[0]!;
    expect(m.inducedRegression).toEqual({ count: 0, eligible: 0, ratePct: 0, ciLowPct: 0, ciHighPct: 0 });
    expect(m.brokenGain).toEqual({ count: 0, eligible: 0, ratePct: 0, ciLowPct: 0, ciHighPct: 0 });
  });

  it('aggregates mechanism readings overall across models', () => {
    const record = buildStallMechanics(fixture());
    expect(record.overall.length).toBe(2);
    expect(record.overall[0]!.threshold).toBe(3);
    expect(record.overall[0]!.inducedRegression.eligible).toBe(1);
    expect(record.overall[0]!.brokenGain.eligible).toBe(1);
  });

  it('rebuilds the record byte for byte under check', () => {
    const input = fixture();
    const record = buildStallMechanics(input);
    expect(() => checkStallMechanics(record, input)).not.toThrow();
  });

  it('refuses a record of the wrong schema', () => {
    const input = fixture();
    const record = buildStallMechanics(input);
    expect(() => checkStallMechanics({ ...record, schema: 'wrong' } as never, input)).toThrow(/not a microglia.stall-mechanics/);
  });

  it('refuses a record whose numbers drifted', () => {
    const input = fixture();
    const record = buildStallMechanics(input);
    const drifted = { ...record, models: record.models.map((m) => ({ ...m, games: m.games + 1 })) };
    expect(() => checkStallMechanics(drifted as never, input)).toThrow(/does not recompute/);
  });

  it('prints a census, per-class, per-threshold and overall lines', () => {
    const lines = stallMechanicsLines(buildStallMechanics(fixture()));
    expect(lines[0]).toContain('[stall-mech] poc-stall-mechanics models=1 games=4 gains=1 regressions=1');
    expect(lines.some((l) => l.includes('m1 gain games=1'))).toBe(true);
    expect(lines.some((l) => l.includes('m1 K=3 induced=1/1'))).toBe(true);
    expect(lines.some((l) => l.includes('overall K=5'))).toBe(true);
  });

  it('omits class lines for empty classes', () => {
    const input = fixture();
    input.models = [{ model: 'solo', games: [game({ id: 'w', controlWon: true, treatmentWon: true })] }];
    const lines = stallMechanicsLines(buildStallMechanics(input));
    expect(lines.some((l) => l.includes('solo regression'))).toBe(false);
    expect(lines.some((l) => l.includes('solo bothWin games=1'))).toBe(true);
  });

  describe('input validation refuses malformed data', () => {
    it('rejects an empty id and command', () => {
      const input = fixture();
      expect(() => buildStallMechanics({ ...input, id: '' })).toThrow(/id/);
      expect(() => buildStallMechanics({ ...input, command: '' })).toThrow(/command/);
    });

    it('rejects empty, non-object and malformed sources', () => {
      const input = fixture();
      expect(() => buildStallMechanics({ ...input, sources: [] })).toThrow(/sources/);
      expect(() => buildStallMechanics({ ...input, sources: [null as never] })).toThrow(/not an object/);
      expect(() => buildStallMechanics({ ...input, sources: [{ path: '', sha256: sha('a') }] })).toThrow(/source path/);
      expect(() => buildStallMechanics({ ...input, sources: [{ path: 'a', sha256: '' }] })).toThrow(/source sha256/);
      expect(() => buildStallMechanics({ ...input, sources: [{ path: 'a', sha256: 'zz' }] })).toThrow(/64 lower-case hex/);
      expect(() => buildStallMechanics({ ...input, sources: [
        { path: 'a', sha256: sha('a') }, { path: 'a', sha256: sha('b') },
      ] })).toThrow(/duplicate source path/);
    });

    it('rejects malformed thresholds', () => {
      const input = fixture();
      expect(() => buildStallMechanics({ ...input, thresholds: [] })).toThrow(/thresholds/);
      expect(() => buildStallMechanics({ ...input, thresholds: [1.5] })).toThrow(/positive integer/);
      expect(() => buildStallMechanics({ ...input, thresholds: [0] })).toThrow(/positive integer/);
      expect(() => buildStallMechanics({ ...input, thresholds: ['3' as never] })).toThrow(/positive integer/);
      expect(() => buildStallMechanics({ ...input, thresholds: [3, 3] })).toThrow(/unique/);
    });

    it('sorts thresholds ascending', () => {
      const input = fixture();
      input.thresholds = [10, 3];
      expect(buildStallMechanics(input).thresholds).toEqual([3, 10]);
    });

    it('rejects a malformed noOpChar', () => {
      const input = fixture();
      expect(() => buildStallMechanics({ ...input, noOpChar: '' })).toThrow(/noOpChar/);
      expect(() => buildStallMechanics({ ...input, noOpChar: '11' })).toThrow(/single 0\/1/);
      expect(() => buildStallMechanics({ ...input, noOpChar: 'x' })).toThrow(/single 0\/1/);
    });

    it('accepts 0 as the no-op sentinel', () => {
      const input = fixture();
      input.noOpChar = '0';
      expect(() => buildStallMechanics(input)).not.toThrow();
    });

    it('rejects malformed models and games', () => {
      const input = fixture();
      expect(() => buildStallMechanics({ ...input, models: [] })).toThrow(/models/);
      expect(() => buildStallMechanics({ ...input, models: [null as never] })).toThrow(/not an object/);
      expect(() => buildStallMechanics({ ...input, models: [{ model: '', games: [] }] })).toThrow(/model/);
      expect(() => buildStallMechanics({ ...input, models: [{ model: 'm', games: [] }] })).toThrow(/games/);
      expect(() => buildStallMechanics({ ...input, models: [null as never, ...input.models] })).toThrow(/not an object/);
    });

    it('rejects duplicate model ids and duplicate game ids', () => {
      const input = fixture();
      const m = input.models[0]!;
      expect(() => buildStallMechanics({ ...input, models: [m, m] })).toThrow(/duplicate model/);
      expect(() => buildStallMechanics({ ...input, models: [{ model: 'x', games: [m.games[0]!, m.games[0]!] }] })).toThrow(/duplicate game id/);
    });

    it('rejects a malformed game row', () => {
      const input = fixture();
      const m = input.models[0]!;
      const bad = (over: Record<string, unknown>, label: RegExp) =>
        expect(() => buildStallMechanics({ ...input, models: [{ model: 'm', games: [{ ...m.games[0]!, ...over }] }] })).toThrow(label);
      bad({ id: '' }, /game id/);
      bad({ kind: '' }, /game kind/);
      bad({ controlWon: 'yes' }, /controlWon/);
      bad({ treatmentWon: 'no' }, /treatmentWon/);
      bad({ controlTrace: 3 }, /control.*trace/);
      bad({ treatmentTrace: '011x' }, /treatment.*trace/);
      bad({ controlSteps: -1 }, /control.*steps/);
      bad({ treatmentSteps: 1.5 }, /treatment.*steps/);
      bad({ controlSteps: '3' }, /control.*steps/);
      bad({ id: 123 }, /game id/);
      expect(() => buildStallMechanics({ ...input, models: [{ model: 'm', games: [null as never] }] })).toThrow(/not an object/);
    });
  });

  it('smoke: pins the real archived ALFWorld audit reading', () => {
    const audit = JSON.parse(readFileSync(path.join(REPO_ROOT, 'eval/results/history/alfworld-audit-r324.json'), 'utf8')) as Record<string, unknown>;
    const cells = audit['cells'] as { model: string; arm: string; episodes: unknown[] }[];
    const models = [...new Set(cells.map((c) => c.model))].sort().map((model) => {
      const control = new Map<string, { won: boolean; steps: number; trace: string }>();
      const treatment = new Map<string, { won: boolean; steps: number; trace: string }>();
      for (const cell of cells.filter((c) => c.model === model)) {
        const target = cell.arm === 'none@anyline' ? control : treatment;
        for (const raw of cell.episodes as unknown[]) {
          const row = raw as unknown[];
          target.set(row[0] as string, { won: row[2] as boolean, steps: row[3] as number, trace: row[7] as string });
        }
      }
      const games = [...control.keys()].sort().map((id) => {
        const c = control.get(id)!;
        const t = treatment.get(id)!;
        return game({ id, controlWon: c.won, treatmentWon: t.won, controlTrace: c.trace, treatmentTrace: t.trace, controlSteps: c.steps, treatmentSteps: t.steps });
      });
      return { model, games };
    });
    const auditPath = path.join(REPO_ROOT, 'eval/results/history/alfworld-audit-r324.json');
    const auditSha = createHash('sha256').update(readFileSync(auditPath), 'utf8').digest('hex');
    const stored = JSON.parse(readFileSync(path.join(REPO_ROOT, 'eval/results/poc-stall-mechanics-r328.json'), 'utf8')) as never;
    const input: StallMechanicsInput = {
      id: 'poc-stall-mechanics-r328',
      command: 'pnpm eval:stall-mechanics -- --record poc-stall-mechanics-r328 --write',
      sources: [{ path: 'eval/results/history/alfworld-audit-r324.json', sha256: auditSha }],
      noOpChar: '1',
      thresholds: [...DEFAULT_THRESHOLDS],
      models,
    };
    // The stored record recomputes byte-for-byte from the real archived audit.
    expect(() => checkStallMechanics(stored, input)).not.toThrow();
    const rebuilt = buildStallMechanics(input);
    expect(rebuilt.census).toEqual({ models: 2, games: 548, gains: 181, regressions: 10, bothWin: 203, bothLose: 154, emptyTraces: 5 });
    const pro = rebuilt.models.find((m) => m.model === 'deepseek-v4-pro')!;
    const proReg = pro.classes.find((c) => c.key === 'regression')!;
    expect(proReg.treatment.meanTerminalRun).toBe(25.6);
    expect(proReg.control.meanTerminalRun).toBe(0);
    expect(pro.byThreshold.find((m) => m.threshold === 10)!.inducedRegression).toMatchObject({ count: 3, eligible: 5 });
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA,
  round4,
  sha256Hex,
  netGainExceedsNoise,
  regressionBelowNoise,
  gainRetention,
  buildAdversarialSubleaderboardReplay,
  checkAdversarialSubleaderboardReplay,
  adversarialSubleaderboardReplayLines,
  type AdversarialSubleaderboardInput,
  type AdversarialSubleaderboardRecord,
} from '../adversarial-subleaderboard-replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function committedRecord(): AdversarialSubleaderboardRecord {
  const bytes = readFileSync(
    path.resolve(here, '../../../../../eval/results/poc-adversarial-subleaderboard-replay-r341.json'),
  );
  return JSON.parse(bytes.toString('utf8')) as AdversarialSubleaderboardRecord;
}

// ---- pure math -------------------------------------------------------------
describe('round4', () => {
  it('rounds to four decimals both ways', () => {
    expect(round4(0.123456)).toBe(0.1235);
    expect(round4(-0.12346)).toBe(-0.1235);
  });
});
describe('sha256Hex', () => {
  it('matches node crypto byte for byte', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});
describe('netGainExceedsNoise', () => {
  it('is a strict greater-than at four decimals', () => {
    expect(netGainExceedsNoise(24.4526, 15.5843)).toBe(true);
    expect(netGainExceedsNoise(15.5843, 15.5843)).toBe(false);
    expect(netGainExceedsNoise(10, 15.5843)).toBe(false);
  });
});
describe('regressionBelowNoise', () => {
  it('is an inclusive less-or-equal at the flip rate', () => {
    expect(regressionBelowNoise(2.5381, 0.125)).toBe(true);
    expect(regressionBelowNoise(12.5, 0.125)).toBe(true);
    expect(regressionBelowNoise(20, 0.125)).toBe(false);
  });
});
describe('gainRetention', () => {
  it('is the selected/total gain fraction rounded to four decimals', () => {
    expect(gainRetention(2.1319, 2.2287)).toBe(0.9566);
    expect(() => gainRetention(1, 0)).toThrow(RangeError);
  });
});

// ---- committed fixture ----------------------------------------------------

const input: AdversarialSubleaderboardInput = (() => {
  const fixturePath = path.resolve(here, '../../../../../eval/fixtures/adversarial-subleaderboard-replay.json');
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as unknown;
  return { ...(parsed as Omit<AdversarialSubleaderboardInput, 'source'>), source: { path: 'eval/fixtures/adversarial-subleaderboard-replay.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
})();

function clone(input: AdversarialSubleaderboardInput): AdversarialSubleaderboardInput {
  return JSON.parse(JSON.stringify(input)) as AdversarialSubleaderboardInput;
}

describe('committed fixture', () => {
  it('carries the declared schema and six real R323 kinds', () => {
    expect(input.schema).toBe(ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA);
    expect(input.kinds).toHaveLength(6);
    expect(input.kinds.map((k) => k.id).sort()).toEqual(['clean', 'cool', 'examine', 'heat', 'put', 'puttwo']);
    expect(input.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('transcribes the real R323 harm and noise numbers', () => {
    expect(input.alwaysIn.controlOnly).toBe(5);
    expect(input.alwaysIn.netDeltaPp).toBe(24.4526);
    expect(input.noise.meanDetectablePp).toBe(15.5843);
    expect(input.noise.meanFlipRate).toBe(0.125);
    const examine = input.kinds.find((k) => k.id === 'examine')!;
    expect(examine.pairedDelta).toBe(0.0968);
    expect(examine.controlOnly).toBe(5);
  });
});

// ---- build over the committed fixture -------------------------------------

describe('buildAdversarialSubleaderboardReplay on the committed fixture', () => {
  const record = buildAdversarialSubleaderboardReplay(input);

  it('drops exactly the lowest-gain harm kind and keeps the five clean kinds', () => {
    expect(record.totals.droppedIds).toEqual(['examine']);
    expect([...record.totals.selectedIds].sort()).toEqual(['clean', 'cool', 'heat', 'put', 'puttwo']);
    expect(record.totals.harmKinds).toEqual(['examine']);
  });

  it('never lets selection read the harm label', () => {
    const stripped = clone(input);
    stripped.kinds = stripped.kinds.map((k) => ({ ...k, controlOnly: 0, treatmentOnly: 0 }));
    stripped.alwaysIn = { ...stripped.alwaysIn, controlOnly: 0 };
    const strippedRecord = buildAdversarialSubleaderboardReplay(stripped);
    expect(strippedRecord.totals.selectedIds).toEqual(record.totals.selectedIds);
    expect(strippedRecord.totals.droppedIds).toEqual(record.totals.droppedIds);
  });

  it('grades all seven named verdicts true plus the composite', () => {
    expect(record.verdict).toEqual({
      harmIsLowGain: true,
      causalExcludesHarm: true,
      alwaysInAdmitsHarm: true,
      cleanGainPreserved: true,
      gainRetained: true,
      netGainExceedsNoise: true,
      regressionBelowNoise: true,
      replicationVerified: true,
    });
  });

  it('reports the real harm and noise arithmetic', () => {
    expect(record.totals.gatedControlOnly).toBe(0);
    expect(record.totals.alwaysInControlOnly).toBe(5);
    expect(record.totals.selectedGainSum).toBeCloseTo(2.1319, 4);
    expect(record.totals.gainRetention).toBeCloseTo(0.9566, 4);
    expect(record.totals.netGainMarginPp).toBeCloseTo(8.8683, 4);
    expect(record.totals.regressionMargin).toBeCloseTo(0.0996, 4);
  });

  it('reports pass status for every kind from the gain threshold', () => {
    const byId = Object.fromEntries(record.kinds.map((k) => [k.id, k]));
    expect(byId['examine']!.passedGain).toBe(false);
    expect(byId['examine']!.selected).toBe(false);
    for (const id of ['clean', 'cool', 'heat', 'put', 'puttwo']) {
      expect(byId[id]!.passedGain).toBe(true);
      expect(byId[id]!.selected).toBe(true);
    }
  });

  it('is deterministic under kind reordering', () => {
    const shuffled = clone(input);
    shuffled.kinds = [...shuffled.kinds].reverse();
    expect(buildAdversarialSubleaderboardReplay(shuffled)).toEqual(record);
  });

  it('uses the default metric when none is supplied', () => {
    const noMetric = clone(input) as Omit<AdversarialSubleaderboardInput, 'metric'> & { metric?: string };
    delete noMetric.metric;
    expect(buildAdversarialSubleaderboardReplay(noMetric as AdversarialSubleaderboardInput).metric).toBe(
      'adversarial-subleaderboard-replay@r323-causal-locomo-analog@1',
    );
  });

  it('breaks equal-gain ties by id for a deterministic top-K', () => {
    const tied = clone(input);
    tied.kinds = tied.kinds.map((k) => ({ ...k, pairedDelta: 0.4 }));
    tied.config = { ...tied.config, topK: 3 };
    expect(buildAdversarialSubleaderboardReplay(tied).totals.selectedIds).toEqual(['clean', 'cool', 'examine']);
  });
});

// ---- pure helpers ----------------------------------------------------------

describe('noise helpers', () => {
  it('declares a net gain real only beyond the detectable difference', () => {
    expect(netGainExceedsNoise(24.4526, 15.5843)).toBe(true);
    expect(netGainExceedsNoise(10, 15.5843)).toBe(false);
    expect(netGainExceedsNoise(15.5843, 15.5843)).toBe(false);
  });
  it('puts the regression rate under the random flip rate', () => {
    expect(regressionBelowNoise(2.5381, 0.125)).toBe(true);
    expect(regressionBelowNoise(20, 0.125)).toBe(false);
    expect(regressionBelowNoise(12.5, 0.125)).toBe(true);
  });
  it('computes retention and refuses a non-positive denominator', () => {
    expect(gainRetention(2.1319, 2.2287)).toBeCloseTo(0.9566, 4);
    expect(() => gainRetention(1, 0)).toThrow(RangeError);
  });
  it('rounds four decimals both ways', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(-0.12345)).toBe(-0.1234);
  });
  it('hashes bytes with node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

// ---- falsifiability: each verdict can be flipped ---------------------------

describe('falsifiability of each verdict', () => {
  it('flips harmIsLowGain when harm moves off the minimum-gain kind', () => {
    const bad = clone(input);
    bad.kinds = bad.kinds.map((k) => {
      if (k.id === 'puttwo') return { ...k, controlOnly: 1 };
      if (k.id === 'examine') return { ...k, controlOnly: 0 };
      return k;
    });
    bad.alwaysIn = { ...bad.alwaysIn, controlOnly: 1 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.harmIsLowGain).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips causalExcludesHarm when a harm kind is selected', () => {
    const bad = clone(input);
    bad.kinds = bad.kinds.map((k) => (k.id === 'examine' ? { ...k, pairedDelta: 0.99 } : k));
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.causalExcludesHarm).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips alwaysInAdmitsHarm when no kind carries harm', () => {
    const bad = clone(input);
    bad.kinds = bad.kinds.map((k) => ({ ...k, controlOnly: 0 }));
    bad.alwaysIn = { ...bad.alwaysIn, controlOnly: 0 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.alwaysInAdmitsHarm).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips cleanGainPreserved when the floor is unreachable', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, minCleanGainSum: 99 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.cleanGainPreserved).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips gainRetained when the retention bar is too high', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, minGainRetention: 0.99 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.gainRetained).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips netGainExceedsNoise when the floor is raised past the net gain', () => {
    const bad = clone(input);
    bad.noise = { ...bad.noise, meanDetectablePp: 30 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.netGainExceedsNoise).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips regressionBelowNoise when the harm rate exceeds the flip rate', () => {
    const bad = clone(input);
    bad.alwaysIn = { ...bad.alwaysIn, regressionRatePct: 20 };
    const v = buildAdversarialSubleaderboardReplay(bad).verdict;
    expect(v.regressionBelowNoise).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

// ---- validation branches ---------------------------------------------------

describe('validateInput branches', () => {
  it('rejects a schema mismatch', () => {
    const bad = clone(input); bad.schema = 'wrong';
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects an empty source path', () => {
    const bad = clone(input); bad.source = { ...bad.source, path: '' };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a malformed source sha256', () => {
    const bad = clone(input); bad.source = { ...bad.source, sha256: 'xyz' };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects empty kinds', () => {
    const bad = clone(input); bad.kinds = [];
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-finite tauGain', () => {
    const bad = clone(input); bad.config = { ...bad.config, tauGain: Number.NaN };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional topK', () => {
    const bad = clone(input); bad.config = { ...bad.config, topK: 1.5 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a zero topK', () => {
    const bad = clone(input); bad.config = { ...bad.config, topK: 0 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a topK above kinds length', () => {
    const bad = clone(input); bad.config = { ...bad.config, topK: 7 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-positive gain floor', () => {
    const bad = clone(input); bad.config = { ...bad.config, minCleanGainSum: 0 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects an out-of-range retention', () => {
    const bad = clone(input); bad.config = { ...bad.config, minGainRetention: 1.5 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects an empty kind id', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, id: '' };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects duplicate kind ids', () => {
    const bad = clone(input); bad.kinds[1] = { ...bad.kinds[1]!, id: 'clean' };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-finite pairedDelta', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, pairedDelta: Number.NaN };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional games count', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, games: 1.5 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a zero games count', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, games: 0 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional controlOnly', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, controlOnly: 0.5 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects controlOnly above games', () => {
    const bad = clone(input); bad.kinds[0] = { ...bad.kinds[0]!, controlOnly: 999 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
  it('rejects an out-of-range flip rate', () => {
    const bad = clone(input); bad.noise = { ...bad.noise, meanFlipRate: 2 };
    expect(() => buildAdversarialSubleaderboardReplay(bad)).toThrow(RangeError);
  });
});

// ---- check drift -----------------------------------------------------------

describe('checkAdversarialSubleaderboardReplay', () => {
  it('accepts the committed record that recomputes to itself', () => {
    const record = committedRecord();
    expect(() => checkAdversarialSubleaderboardReplay(record, input)).not.toThrow();
  });
  it('refuses a drifted verdict', () => {
    const record = committedRecord();
    const drifted = { ...record, verdict: { ...record.verdict, replicationVerified: false } } as AdversarialSubleaderboardRecord;
    expect(() => checkAdversarialSubleaderboardReplay(drifted, input)).toThrow(RangeError);
  });
  it('refuses a schema mismatch', () => {
    const record = committedRecord();
    expect(() => checkAdversarialSubleaderboardReplay(record, { ...input, schema: 'wrong' })).toThrow(RangeError);
  });
  it('refuses a source sha256 mismatch', () => {
    const record = committedRecord();
    const changed = { ...record, source: { ...record.source, sha256: '0'.repeat(64) } } as AdversarialSubleaderboardRecord;
    expect(() => checkAdversarialSubleaderboardReplay(changed, input)).toThrow(RangeError);
  });
  it('refuses a malformed record sha256', () => {
    const record = committedRecord();
    const changed = {
      ...record,
      source: { ...record.source, sha256: 'xyz' },
    } as AdversarialSubleaderboardRecord;
    const matchingInput = { ...input, source: { ...input.source, sha256: 'xyz' } };
    expect(() => checkAdversarialSubleaderboardReplay(changed, matchingInput)).toThrow(RangeError);
  });
});

// ---- readback lines --------------------------------------------------------

describe('adversarialSubleaderboardReplayLines', () => {
  it('prints a falsifiable readback', () => {
    const lines = adversarialSubleaderboardReplayLines(buildAdversarialSubleaderboardReplay(input));
    expect(lines).toContain('replication verified: true');
    expect(lines).toContain('dropped ids: examine');
    expect(lines).toContain('gated control-only: 0');
    expect(lines).toContain('always-in control-only: 5');
  });
  it('prints FALSIFIED when a verdict is flipped', () => {
    const bad = clone(input);
    bad.noise = { ...bad.noise, meanDetectablePp: 30 };
    const lines = adversarialSubleaderboardReplayLines(buildAdversarialSubleaderboardReplay(bad));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });
});

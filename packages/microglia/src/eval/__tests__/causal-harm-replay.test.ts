import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAUSAL_HARM_REPLAY_SCHEMA,
  round4,
  sha256Hex,
  passesGain,
  buildCausalHarmReplay,
  checkCausalHarmReplay,
  causalHarmReplayLines,
  type CausalHarmReplayInput,
  type CausalHarmReplayRecord,
} from '../causal-harm-replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/causal-harm-replay.json');

function loadFixture(): CausalHarmReplayInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<CausalHarmReplayInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/causal-harm-replay.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

function clone(input: CausalHarmReplayInput): CausalHarmReplayInput {
  return JSON.parse(JSON.stringify(input)) as CausalHarmReplayInput;
}

function committedRecord(): CausalHarmReplayRecord {
  const bytes = readFileSync(path.resolve(here, '../../../../../eval/results/poc-causal-harm-replay-r339.json'));
  return JSON.parse(bytes.toString('utf8')) as CausalHarmReplayRecord;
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

describe('passesGain', () => {
  it('is inclusive at the threshold', () => {
    expect(passesGain(0.15, 0.15)).toBe(true);
    expect(passesGain(0.1501, 0.15)).toBe(true);
    expect(passesGain(0.1499, 0.15)).toBe(false);
  });
  it('rejects non-finite values', () => {
    expect(() => passesGain(Number.NaN, 0.15)).toThrow(RangeError);
    expect(() => passesGain(0.5, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

// ---- committed fixture reading --------------------------------------------

const input = loadFixture();

describe('committed fixture', () => {
  it('carries the declared schema and six real kinds', () => {
    expect(input.schema).toBe(CAUSAL_HARM_REPLAY_SCHEMA);
    expect(input.kinds).toHaveLength(6);
    expect(input.kinds.map((k) => k.id).sort()).toEqual(['clean', 'cool', 'examine', 'heat', 'put', 'puttwo']);
    expect(input.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('transcribes the real R323 numbers', () => {
    const byId = Object.fromEntries(input.kinds.map((k) => [k.id, k]));
    expect(byId['examine']!.pairedDelta).toBe(0.0968);
    expect(byId['examine']!.controlOnly).toBe(5);
    expect(byId['heat']!.pairedDelta).toBe(0.6923);
    expect(input.kinds.filter((k) => k.id !== 'examine').every((k) => k.controlOnly === 0)).toBe(true);
  });
});

// ---- build over committed fixture -----------------------------------------

describe('buildCausalHarmReplay on the committed fixture', () => {
  const record = buildCausalHarmReplay(input);

  it('drops exactly the lowest-gain kind and keeps the other five', () => {
    expect(record.totals.droppedIds).toEqual(['examine']);
    expect([...record.totals.selectedIds].sort()).toEqual(['clean', 'cool', 'heat', 'put', 'puttwo']);
  });

  it('never lets the selection read the harm label', () => {
    // Selection is by paired gain only: examine is dropped for low gain, not because controlOnly=5.
    const stripped = clone(input);
    stripped.kinds = stripped.kinds.map((k) => ({ ...k, controlOnly: 0, treatmentOnly: 0 }));
    const strippedRecord = buildCausalHarmReplay(stripped);
    expect(strippedRecord.totals.selectedIds).toEqual(record.totals.selectedIds);
    expect(strippedRecord.totals.droppedIds).toEqual(record.totals.droppedIds);
  });

  it('grades all five named verdicts true plus the composite', () => {
    expect(record.verdict).toEqual({
      harmIsLowGain: true,
      causalExcludesHarm: true,
      alwaysInAdmitsHarm: true,
      harmSuppressed: true,
      cleanGainPreserved: true,
      replicationVerified: true,
    });
  });

  it('reports the real harm arithmetic', () => {
    expect(record.totals.harmKinds).toEqual(['examine']);
    expect(record.totals.totalControlOnly).toBe(5);
    expect(record.totals.selectedControlOnly).toBe(0);
    expect(record.totals.selectedGainSum).toBeCloseTo(2.1319, 4);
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
    expect(buildCausalHarmReplay(shuffled)).toEqual(record);
  });

  it('breaks equal-gain ties by id for a deterministic top-K', () => {
    const tied = clone(input);
    tied.kinds = tied.kinds.map((k) => ({ ...k, pairedDelta: 0.4 }));
    tied.config = { tauGain: 0.15, topK: 3 };
    // All gains equal: ranking and selection are by id, so the first three ids win.
    const ranked = buildCausalHarmReplay(tied).totals.selectedIds;
    expect(ranked).toEqual(['clean', 'cool', 'examine']);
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
    const v = buildCausalHarmReplay(bad).verdict;
    expect(v.harmIsLowGain).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('flips causalExcludesHarm when a harm kind is selected', () => {
    const bad = clone(input);
    // Make examine the top gain so it lands in top-K while still carrying harm.
    bad.kinds = bad.kinds.map((k) => (k.id === 'examine' ? { ...k, pairedDelta: 0.99 } : k));
    const v = buildCausalHarmReplay(bad).verdict;
    expect(v.causalExcludesHarm).toBe(false);
    expect(v.harmSuppressed).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('flips alwaysInAdmitsHarm when no kind carries harm', () => {
    const bad = clone(input);
    bad.kinds = bad.kinds.map((k) => ({ ...k, controlOnly: 0 }));
    const v = buildCausalHarmReplay(bad).verdict;
    expect(v.alwaysInAdmitsHarm).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('flips harmSuppressed while keeping other verdicts', () => {
    const bad = clone(input);
    bad.kinds = bad.kinds.map((k) => (k.id === 'examine' ? { ...k, pairedDelta: 0.95 } : k));
    expect(buildCausalHarmReplay(bad).verdict.harmSuppressed).toBe(false);
  });

  it('flips cleanGainPreserved when the gain floor is unreachable', () => {
    const bad = clone(input);
    bad.verdictThresholds.minCleanGainSum = 99;
    const v = buildCausalHarmReplay(bad).verdict;
    expect(v.cleanGainPreserved).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

// ---- validation branches ---------------------------------------------------

describe('validateInput branches', () => {
  it('rejects a schema mismatch', () => {
    const bad = clone(input);
    bad.schema = 'wrong';
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects an empty source path', () => {
    const bad = clone(input);
    bad.source = { ...bad.source, path: '' };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a malformed source sha256', () => {
    const bad = clone(input);
    bad.source = { ...bad.source, sha256: 'xyz' };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects empty kinds', () => {
    const bad = clone(input);
    bad.kinds = [];
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-finite tauGain', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, tauGain: Number.NaN };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional topK', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, topK: 1.5 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a zero topK', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, topK: 0 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a topK above kinds length', () => {
    const bad = clone(input);
    bad.config = { ...bad.config, topK: 7 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-positive gain floor', () => {
    const bad = clone(input);
    bad.verdictThresholds = { minCleanGainSum: 0 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects an empty kind id', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, id: '' };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects duplicate kind ids', () => {
    const bad = clone(input);
    bad.kinds[1] = { ...bad.kinds[1]!, id: 'clean' };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a non-finite pairedDelta', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, pairedDelta: Number.NaN };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional games count', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, games: 1.5 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a zero games count', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, games: 0 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional controlOnly', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, controlOnly: 0.5 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects a fractional treatmentOnly', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, treatmentOnly: 0.5 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects controlOnly above games', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, controlOnly: 999 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
  it('rejects treatmentOnly above games', () => {
    const bad = clone(input);
    bad.kinds[0] = { ...bad.kinds[0]!, treatmentOnly: 999 };
    expect(() => buildCausalHarmReplay(bad)).toThrow(RangeError);
  });
});

// ---- check / drift ---------------------------------------------------------

describe('checkCausalHarmReplay', () => {
  it('accepts the committed record byte for byte', () => {
    expect(() => checkCausalHarmReplay(committedRecord(), input)).not.toThrow();
  });
  it('rejects a schema mismatch', () => {
    const record = { ...committedRecord(), schema: 'wrong' };
    expect(() => checkCausalHarmReplay(record, input)).toThrow(RangeError);
  });
  it('rejects a source sha mismatch', () => {
    const record = { ...committedRecord(), source: { ...committedRecord().source, sha256: 'a'.repeat(64) } };
    expect(() => checkCausalHarmReplay(record, input)).toThrow(RangeError);
  });
  it('rejects a malformed record sha', () => {
    const record = { ...committedRecord(), source: { ...committedRecord().source, sha256: input.source.sha256 } };
    // Both equal but malformed exercises the format branch rather than the mismatch branch.
    record.source = { ...record.source, sha256: 'bad' };
    const badInput = clone(input);
    badInput.source = { ...badInput.source, sha256: 'bad' };
    expect(() => checkCausalHarmReplay(record, badInput)).toThrow(RangeError);
  });
  it('rejects a drifted record', () => {
    const record = clone(committedRecord()) as CausalHarmReplayRecord;
    record.totals = { ...record.totals, totalControlOnly: 999 };
    expect(() => checkCausalHarmReplay(record, input)).toThrow(RangeError);
  });
});

describe('causalHarmReplayLines', () => {
  it('prints falsifiable status lines including a FALSIFIED marker', () => {
    const lines = causalHarmReplayLines(buildCausalHarmReplay(input));
    expect(lines).toContain('replication verified: true');
    expect(lines).toContain('harm kinds: examine');
    expect(lines.some((l) => l.startsWith('metric:'))).toBe(true);
    const bad = clone(input);
    bad.verdictThresholds.minCleanGainSum = 99;
    expect(causalHarmReplayLines(buildCausalHarmReplay(bad))).toContain('replication verified: FALSIFIED');
  });
});

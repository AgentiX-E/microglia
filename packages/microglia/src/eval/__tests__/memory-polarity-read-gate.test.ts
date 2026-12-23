import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PR_CONFIG,
  PR_GATE_METRIC,
  PR_GATE_SCHEMA,
  PR_LIMITATIONS,
  buildMemoryPolarityReadGate,
  checkMemoryPolarityReadGate,
  goldRank,
  memoryPolarityReadLines,
  polarityReadSourceOf,
  validatePolarityReadInput,
  type MemoryPolarityReadRecord,
  type PrInput,
  type PrRowInput,
} from '../memory-polarity-read-gate.js';
import { parsePolarityPackLines } from '../../memory/index.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/memory-polarity-read-gate.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-memory-polarity-read-gate-r395.json');
const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function row(id: string, question: string, gold: string, rendered: string, correct = true): PrRowInput {
  return { id, question, gold, correct, rendered };
}

const CURRENT_LINES = [
  '- [2023/05/23 (Tue) 13:01] (s1) user: My 5K personal best was 27:45.',
  '- [2023/05/30 (Tue) 13:53] (s2) user: My 5K personal best is 25:50 now.',
].join('\n');
const PAST_LINES = [
  '- [2023/05/30 (Tue) 13:53] (s2) user: My 5K personal best is 25:50 now.',
  '- [2023/05/23 (Tue) 13:01] (s1) user: My 5K personal best was 27:45.',
].join('\n');

function smallRows(): readonly PrRowInput[] {
  return [
    row('a', 'What is my 5K personal best?', '25:50', CURRENT_LINES),
    row('b', 'What was my 5K personal best initially?', '27:45', PAST_LINES, false),
    row('c', 'What is my cat name?', 'giraffe', '- [2023/06/01 (Thu) 10:00] (s3) user: zebra zebra.'),
  ];
}

function smallInput(overrides: Partial<PrInput> = {}): PrInput {
  return {
    schema: PR_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-polarity-read-gate.json', sha256: SHA },
    config: { ...PR_CONFIG },
    sources: [
      {
        arm: 'window',
        record: 'eval/results/poc-memory-lane-full-lme-window-r391.json',
        recordSha256: SHA,
        fixture: 'longmemeval-full.json',
        fixtureSha256: SHA,
        derivedBy: 'derive',
      },
    ],
    rows: smallRows(),
    reference: ['reference line'],
    notes: ['note line'],
    ...overrides,
  };
}

function realInput(): { input: PrInput; fixtureSha: string; record: MemoryPolarityReadRecord } {
  const fixtureText = readFileSync(FIXTURE, 'utf8');
  const fixtureSha = sha256Hex(fixtureText);
  const parsed = JSON.parse(fixtureText) as Omit<PrInput, 'source'>;
  const input: PrInput = {
    ...parsed,
    source: { path: 'eval/fixtures/memory-polarity-read-gate.json', sha256: fixtureSha },
  };
  const record = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryPolarityReadRecord;
  return { input, fixtureSha, record };
}

describe('memory-polarity-read-gate module', () => {
  it('is declared with schema, metric and limitations', () => {
    expect(PR_GATE_SCHEMA).toBe('microglia.memory-polarity-read-gate/1');
    expect(PR_GATE_METRIC).toBe('memory-polarity-read@knowledge-update/1');
    expect(PR_LIMITATIONS.length).toBe(4);
    expect(PR_LIMITATIONS.join(' ')).toContain('paid pairing');
  });

  it('ranks the first gold-bearing evidence line and zero when absent', () => {
    const lines = parsePolarityPackLines(CURRENT_LINES, 'Any question');
    expect(goldRank(lines, '27:45')).toBe(1);
    expect(goldRank(lines, '25:50')).toBe(2);
    expect(goldRank(lines, '53:10')).toBe(0);
  });

  it('builds readings, poles and verdicts from a small input', () => {
    const record = buildMemoryPolarityReadGate(smallInput(), SHA);
    expect(record.metric).toBe(PR_GATE_METRIC);
    expect(record.rows.map((entry) => [entry.id, entry.polarity, entry.rankBefore, entry.rankAfter])).toEqual([
      ['a', 'current', 2, 1],
      ['b', 'past', 2, 1],
      ['c', 'current', 0, 0],
    ]);
    expect(record.rows.map((entry) => entry.moved)).toEqual([true, true, false]);
    expect(record.readings).toMatchObject({
      n: 3,
      lines: 5,
      datedLines: 5,
      injected: 2,
      goldInPack: 2,
      top1Before: 0,
      top1After: 2,
      top3Before: 2,
      top3After: 2,
      mrrBefore: 0.3333,
      mrrAfter: 0.6667,
      improved: 2,
      worsened: 0,
    });
    expect(record.readings.byPolarity.past).toEqual({
      n: 1,
      goldInPack: 1,
      top1Before: 0,
      top1After: 1,
      top3Before: 1,
      top3After: 1,
      mrrBefore: 0.5,
      mrrAfter: 1,
    });
    expect(record.readings.byPolarity.current.n).toBe(2);
    expect(record.verdicts).toEqual({
      datedParsingComplete: true,
      everyQuestionFramed: false,
      framePolarityMatched: true,
      contentPreserved: true,
      goldAvailabilityPreserved: true,
      aggregateHeadImproved: true,
      mrrImproved: true,
      replicationVerified: false,
    });
  });

  it('reads an absent pole as an empty reading with zero mrr', () => {
    const record = buildMemoryPolarityReadGate(
      smallInput({ rows: [row('a', 'What is my 5K personal best?', '25:50', CURRENT_LINES)] }),
      SHA,
    );
    expect(record.readings.byPolarity.past).toEqual({
      n: 0,
      goldInPack: 0,
      top1Before: 0,
      top1After: 0,
      top3Before: 0,
      top3After: 0,
      mrrBefore: 0,
      mrrAfter: 0,
    });
  });

  it('keeps the optional metric when one is given', () => {
    const record = buildMemoryPolarityReadGate(smallInput({ metric: 'custom@1' }), SHA);
    expect(record.metric).toBe('custom@1');
  });

  it('reports a missing dated line as an incomplete parse', () => {
    const record = buildMemoryPolarityReadGate(
      smallInput({ rows: [row('a', 'What is my 5K personal best?', '25:50', '- undated note 5K best')] }),
      SHA,
    );
    expect(record.readings.datedLines).toBe(0);
    expect(record.verdicts.datedParsingComplete).toBe(false);
  });

  it('validates the config, schema, metric, source, sources and rows', () => {
    expect(() => validatePolarityReadInput(null, SHA)).toThrow('input must be an object');
    expect(() => validatePolarityReadInput({ ...smallInput(), schema: 'x' }, SHA)).toThrow('schema must be');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), metric: '' }, SHA),
    ).toThrow('metric must be a non-empty string');
    expect(() => validatePolarityReadInput({ ...smallInput(), source: null }, SHA)).toThrow('source must be an object');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), source: { path: '', sha256: SHA } }, SHA),
    ).toThrow('source.path must be a non-empty string');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), source: { path: 'p', sha256: 'b'.repeat(64) } }, SHA),
    ).toThrow('source.sha256 does not match fixture bytes');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), config: null }, SHA),
    ).toThrow('config must be an object');
    expect(() =>
      validatePolarityReadInput({
        ...smallInput(),
        config: { stratum: 'temporal-reasoning', headLines: PR_CONFIG.headLines },
      }, SHA),
    ).toThrow('config.stratum must be knowledge-update');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), config: { stratum: 'knowledge-update', headLines: 2 } }, SHA),
    ).toThrow('config.headLines must be 3');
  });

  it('validates the single window source entry', () => {
    const good = smallInput().sources[0]!;
    expect(() => validatePolarityReadInput({ ...smallInput(), sources: [] }, SHA)).toThrow(
      'sources must carry one entry for the window arm',
    );
    expect(() => validatePolarityReadInput({ ...smallInput(), sources: [null] }, SHA)).toThrow(
      'sources[0] must be an object',
    );
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), sources: [{ ...good, arm: 'hybrid' }] }, SHA),
    ).toThrow("sources[0].arm must be 'window'");
    for (const field of ['record', 'fixture', 'derivedBy'] as const) {
      expect(() =>
        validatePolarityReadInput({ ...smallInput(), sources: [{ ...good, [field]: '' }] }, SHA),
      ).toThrow(`sources[0].${field} must be a non-empty string`);
    }
    for (const field of ['recordSha256', 'fixtureSha256'] as const) {
      expect(() =>
        validatePolarityReadInput({ ...smallInput(), sources: [{ ...good, [field]: 'sha' }] }, SHA),
      ).toThrow(`sources[0].${field} must be a sha256 hex digest`);
    }
  });

  it('validates the rows list', () => {
    const good = smallRows()[0]!;
    expect(() => validatePolarityReadInput({ ...smallInput(), rows: [] }, SHA)).toThrow('rows must be a non-empty list');
    expect(() => validatePolarityReadInput({ ...smallInput(), rows: [null] }, SHA)).toThrow('row 0 must be an object');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), rows: [{ ...good, id: '' }] }, SHA),
    ).toThrow('row 0.id must be a non-empty string');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), rows: [good, good] }, SHA),
    ).toThrow("row 1 repeats id 'a'");
    for (const field of ['question', 'gold', 'rendered'] as const) {
      expect(() =>
        validatePolarityReadInput({ ...smallInput(), rows: [{ ...good, [field]: 1 }] }, SHA),
      ).toThrow(`row 0.${field} must be a string`);
    }
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), rows: [{ ...good, question: '' }] }, SHA),
    ).toThrow('row 0.question and row 0.gold must be non-empty');
    expect(() =>
      validatePolarityReadInput({ ...smallInput(), rows: [{ ...good, correct: 'yes' }] }, SHA),
    ).toThrow('row 0.correct must be a boolean');
  });

  it('validates reference and notes as string lists', () => {
    expect(() => validatePolarityReadInput({ ...smallInput(), reference: [1] }, SHA)).toThrow(
      'reference must be a list of strings',
    );
    expect(() => validatePolarityReadInput({ ...smallInput(), notes: 'note' }, SHA)).toThrow(
      'notes must be a list of strings',
    );
  });

  it('checks a record against its recomputation and refuses drift', () => {
    const input = smallInput();
    const record = buildMemoryPolarityReadGate(input, SHA);
    expect(() => checkMemoryPolarityReadGate(record, input, SHA)).not.toThrow();
    expect(() =>
      checkMemoryPolarityReadGate({ ...record, schema: 'other' }, input, SHA),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkMemoryPolarityReadGate({ ...record, readings: { ...record.readings, n: 9 } }, input, SHA),
    ).toThrow('memory-polarity-read: the record does not recompute from its inputs');
  });

  it('renders the readback lines from the record', () => {
    const record = buildMemoryPolarityReadGate(smallInput(), SHA);
    const lines = memoryPolarityReadLines(record);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('rows=3');
    expect(lines[1]).toContain('top1=0->2');
    expect(lines[2]).toContain('pole=past');
    expect(lines[3]).toContain('pole=current');
    expect(lines[4]).toContain('replicationVerified=false');
  });

  it('hashes fixture bytes into a source descriptor', () => {
    expect(polarityReadSourceOf('a.json', 'text')).toEqual({ path: 'a.json', sha256: sha256Hex('text') });
  });
});

describe('committed R395 record', () => {
  it('recomputes byte for byte from the committed fixture', () => {
    const { input, fixtureSha, record } = realInput();
    expect(record.source.sha256).toBe(fixtureSha);
    checkMemoryPolarityReadGate(record, input, fixtureSha);
    expect(record.sources[0]!.fixtureSha256).toBe(
      'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211',
    );
    expect(record.rows).toHaveLength(78);
    expect(record.readings).toMatchObject({
      n: 78,
      lines: 816,
      datedLines: 816,
      injected: 78,
      goldInPack: 62,
      top1Before: 26,
      top1After: 36,
      top3Before: 50,
      top3After: 54,
      mrrBefore: 0.4934,
      mrrAfter: 0.5852,
      improved: 26,
      worsened: 13,
    });
    expect(record.readings.byPolarity.past).toMatchObject({ n: 13, goldInPack: 7, top1Before: 3, top1After: 5 });
    expect(record.readings.byPolarity.current).toMatchObject({ n: 65, goldInPack: 55, top1Before: 23, top1After: 31 });
    expect(Object.values(record.verdicts).every((entry) => entry === true)).toBe(true);
  });
});

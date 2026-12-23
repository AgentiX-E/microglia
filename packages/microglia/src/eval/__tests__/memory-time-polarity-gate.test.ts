import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TP_CONFIG,
  TP_GATE_METRIC,
  TP_GATE_SCHEMA,
  TP_LIMITATIONS,
  TP_POLARITIES,
  TP_POLICIES,
  type MemoryTimePolarityRecord,
  type TpInput,
  type TpRow,
  type TpTaskSeed,
  type TpTwin,
  buildMemoryTimePolarityGate,
  checkMemoryTimePolarityGate,
  classifyPolarity,
  deriveTimePolarityRows,
  findTwinPairs,
  jaccard,
  knowledgeUpdateSeeds,
  memoryTimePolarityLines,
  normalizeValue,
  policyAnswer,
  recordItems,
  replayTimePolarity,
  skeletonTokens,
  timePolaritySourceOf,
  validateTimePolarityInput,
  valueMatches,
} from '../memory-time-polarity-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/memory-time-polarity-gate.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-memory-time-polarity-gate-r393.json');
const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function realInput(): { input: TpInput; fixtureSha: string; record: MemoryTimePolarityRecord } {
  const fixtureText = readFileSync(FIXTURE, 'utf8');
  const fixtureSha = sha256Hex(fixtureText);
  const parsed = JSON.parse(fixtureText) as Omit<TpInput, 'source'>;
  const input: TpInput = {
    ...parsed,
    source: { path: 'eval/fixtures/memory-time-polarity-gate.json', sha256: fixtureSha },
  };
  const record = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryTimePolarityRecord;
  return { input, fixtureSha, record };
}

function seed(id: string, question: string, gold: string): TpTaskSeed {
  return { id, question, gold };
}

function cell(correct: boolean, goldInPack: boolean, reversed: boolean | null) {
  return { correct, goldInPack, reversed };
}

function smallInput(overrides: Partial<TpInput> = {}): TpInput {
  return {
    schema: TP_GATE_SCHEMA,
    source: { path: 'fixture.json', sha256: SHA },
    config: { ...TP_CONFIG },
    sources: [
      {
        arm: 'window',
        record: 'eval/results/window.json',
        recordSha256: SHA,
        fixture: 'fixture.json',
        fixtureSha256: SHA,
        derivedBy: 'derive',
      },
      {
        arm: 'hybrid',
        record: 'eval/results/hybrid.json',
        recordSha256: SHA,
        fixture: 'fixture.json',
        fixtureSha256: SHA,
        derivedBy: 'derive',
      },
    ],
    rows: [
      { id: 'past-1', polarity: 'past', window: cell(true, true, false), hybrid: cell(false, false, true) },
      { id: 'current-1', polarity: 'current', window: cell(false, false, true), hybrid: cell(true, true, false) },
    ],
    twins: [
      {
        pastId: 'past-1',
        currentId: 'current-1',
        pastValue: 'under my bed',
        currentValue: 'in a shoe rack in my closet',
        similarity: 1,
      },
    ],
    reference: ['fixture reference'],
    notes: ['fixture note'],
    ...overrides,
  };
}

describe('polarity and value helpers', () => {
  it('classifies past-frame markers and defaults to the current pole', () => {
    expect(classifyPolarity('Where do I initially keep my old sneakers?')).toBe('past');
    expect(classifyPolarity('What was my previous personal best time?')).toBe('past');
    expect(classifyPolarity('What gadget did I buy before the Air Fryer?')).toBe('past');
    expect(classifyPolarity('Where did I used to live?')).toBe('past');
    expect(classifyPolarity('How many engineers when I just started my role?')).toBe('past');
    expect(classifyPolarity('What did I catch on the earlier trip?')).toBe('past');
    expect(classifyPolarity('What did I originally study?')).toBe('past');
    expect(classifyPolarity('Where do I currently keep my old sneakers?')).toBe('current');
    expect(classifyPolarity('How many engineers do I lead now?')).toBe('current');
    expect(classifyPolarity('What is my favourite colour?')).toBe('current');
  });

  it('skeletonises questions without frame markers and compares token sets', () => {
    expect(skeletonTokens('Where do I initially keep my old sneakers?')).toEqual([
      'where', 'do', 'i', 'keep', 'my', 'old', 'sneakers',
    ]);
    expect(skeletonTokens('Where do I currently keep my old sneakers?')).toEqual(
      skeletonTokens('Where do I initially keep my old sneakers?'),
    );
    expect(jaccard(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(jaccard(['a', 'b'], ['b', 'c'])).toBe(0.3333);
    expect(jaccard([], [])).toBe(0);
    expect(jaccard([], ['a'])).toBe(0);
  });

  it('normalises values across pronouns and articles and matches whole tokens', () => {
    expect(normalizeValue('Under MY bed.')).toBe('under bed');
    expect(normalizeValue('in a shoe rack in my closet')).toBe('in shoe rack in closet');
    expect(normalizeValue(' ... ')).toBe('');
    expect(valueMatches('You currently keep your old sneakers under your bed.', 'under my bed')).toBe(true);
    expect(valueMatches('In a shoe rack in your closet.', 'in a shoe rack in my closet')).toBe(true);
    expect(valueMatches('under my bed', '')).toBe(false);
    expect(valueMatches('under my bed', 'in a shoe rack in my closet')).toBe(false);
    expect(valueMatches('underbed', 'under bed')).toBe(false);
  });
});

describe('twin discovery and row derivation', () => {
  it('validates the fixture shape while filtering to the knowledge-update stratum', () => {
    expect(() => knowledgeUpdateSeeds({})).toThrow(/list of LongMemEval tasks/);
    expect(() => knowledgeUpdateSeeds([null])).toThrow(/fixture\[0\] must be an object/);
    expect(() =>
      knowledgeUpdateSeeds([{ question_type: 'knowledge-update', question_id: '', question: 'q', answer: 'a' }]),
    ).toThrow(/question_id must be a non-empty string/);
    expect(() =>
      knowledgeUpdateSeeds([{ question_type: 'knowledge-update', question_id: 'x', question: '', answer: 'a' }]),
    ).toThrow(/question must be a non-empty string/);
    expect(() =>
      knowledgeUpdateSeeds([{ question_type: 'knowledge-update', question_id: 'x', question: 'q', answer: {} }]),
    ).toThrow(/answer must be a string or finite number/);
    expect(() =>
      knowledgeUpdateSeeds([{ question_type: 'knowledge-update', question_id: 'x', question: 'q', answer: Number.NaN }]),
    ).toThrow(/answer must be a string or finite number/);
    const seeds = knowledgeUpdateSeeds([
      { question_type: 'temporal-reasoning', question_id: 'skip', question: 'q', answer: 'a' },
      { question_type: 'knowledge-update', question_id: 'num', question: 'How many?', answer: 25 },
      { question_type: 'knowledge-update', question_id: 'str', question: 'Where?', answer: 'Paris' },
    ]);
    expect(seeds).toEqual([
      { id: 'num', question: 'How many?', gold: '25' },
      { id: 'str', question: 'Where?', gold: 'Paris' },
    ]);
  });

  it('discovers temporal twins deterministically and refuses decoys', () => {
    const seeds = [
      seed('current-first', 'Where do I currently keep my old sneakers?', 'in a shoe rack in my closet'),
      seed('past-second', 'Where do I initially keep my old sneakers?', 'under my bed'),
      seed('variant_abs', 'Where do I initially keep my old sneakers?', 'under my bed'),
      seed('current-twin', 'Where do I currently keep my old sneakers?', 'under my bed'),
      seed('other', 'How many Korean restaurants have I tried?', 'four'),
      seed('equal-gold', 'Where do I currently keep my old sneakers?', 'UNDER MY BED!'),
      seed('_abs', 'Where do I initially keep my old sneakers?', 'under my bed'),
    ];
    const twins = findTwinPairs(seeds, 0.8);
    expect(twins).toEqual([
      {
        pastId: 'past-second',
        currentId: 'current-first',
        pastValue: 'under my bed',
        currentValue: 'in a shoe rack in my closet',
        similarity: 1,
      },
    ]);
  });

  it('derives per-arm cells with reversal only for twin rows', () => {
    const twins = findTwinPairs(
      [
        seed('p', 'Where do I initially keep my old sneakers?', 'under my bed'),
        seed('c', 'Where do I currently keep my old sneakers?', 'in a shoe rack in my closet'),
      ],
      0.8,
    );
    const seeds = [
      seed('p', 'Where do I initially keep my old sneakers?', 'under my bed'),
      seed('c', 'Where do I currently keep my old sneakers?', 'in a shoe rack in my closet'),
      seed('other', 'What is my favourite colour?', 'blue'),
    ];
    const window = recordItems(
      {
        items: [
          { id: 'p', correct: true, pack: { rendered: 'under my bed' }, answer: { reply: 'Under your bed.' } },
          { id: 'c', correct: false, pack: { rendered: 'under your bed' }, answer: { reply: 'Under your bed.' } },
          { id: 'other', correct: false, pack: { rendered: 'red' }, answer: 'green' },
        ],
      },
      'window',
    );
    const hybrid = recordItems(
      {
        items: [
          { id: 'p', correct: false, pack: { rendered: 'in a shoe rack in my closet' }, answer: { reply: 'In a shoe rack in my closet.' } },
          { id: 'c', correct: true, pack: { rendered: 'in a shoe rack in my closet' }, answer: '' },
          { id: 'other', correct: true, pack: { rendered: 'blue' }, answer: { reply: 7 } },
        ],
      },
      'hybrid',
    );
    const rows = deriveTimePolarityRows(seeds, twins, window, hybrid);
    expect(rows).toEqual([
      {
        id: 'p',
        polarity: 'past',
        window: { correct: true, goldInPack: true, reversed: false },
        hybrid: { correct: false, goldInPack: false, reversed: true },
      },
      {
        id: 'c',
        polarity: 'current',
        window: { correct: false, goldInPack: false, reversed: true },
        hybrid: { correct: true, goldInPack: true, reversed: false },
      },
      {
        id: 'other',
        polarity: 'current',
        window: { correct: false, goldInPack: false, reversed: null },
        hybrid: { correct: true, goldInPack: true, reversed: null },
      },
    ]);
    expect(() => deriveTimePolarityRows(seeds, twins, window, recordItems({ items: [] }, 'hybrid'))).toThrow(
      /non-empty list/,
    );
    const short = recordItems({ items: [{ id: 'p', correct: true, pack: { rendered: '' }, answer: '' }] }, 'hybrid');
    expect(() => deriveTimePolarityRows(seeds, twins, window, short)).toThrow(
      /records are missing knowledge-update task 'c'/,
    );
  });

  it('validates record items and answer shapes', () => {
    expect(() => recordItems(null, 'window')).toThrow(/window must be an object/);
    expect(() => recordItems({ items: [] }, 'window')).toThrow(/non-empty list/);
    expect(() => recordItems({ items: { 0: {} } }, 'window')).toThrow(/non-empty list/);
    expect(() => recordItems({ items: [null] }, 'window')).toThrow(/items\[0\] must be an object/);
    expect(() => recordItems({ items: [{ id: '', correct: true, pack: { rendered: '' } }] }, 'w')).toThrow(/id must be a non-empty string/);
    expect(() => recordItems({ items: [{ id: 'a', correct: 1, pack: { rendered: '' } }] }, 'w')).toThrow(/correct must be a boolean/);
    expect(() => recordItems({ items: [{ id: 'a', correct: true, pack: null }] }, 'w')).toThrow(/pack.rendered must be a string/);
    expect(() =>
      recordItems(
        {
          items: [
            { id: 'a', correct: true, pack: { rendered: '' }, answer: '' },
            { id: 'a', correct: true, pack: { rendered: '' }, answer: '' },
          ],
        },
        'w',
      ),
    ).toThrow(/repeats task id 'a'/);
    const parsed = recordItems(
      {
        items: [
          { id: 's', correct: true, pack: { rendered: 'x' }, answer: 'plain string' },
          { id: 'o', correct: false, pack: { rendered: 'x' }, answer: { reply: 'object reply' } },
          { id: 'm', correct: false, pack: { rendered: 'x' }, answer: { usage: {} } },
        ],
      },
      'w',
    );
    expect(parsed.get('s')!.reply).toBe('plain string');
    expect(parsed.get('o')!.reply).toBe('object reply');
    expect(parsed.get('m')!.reply).toBe('');
  });
});

describe('mechanism replay', () => {
  it('answers each policy at its pole', () => {
    const writes = ['old', 'new'];
    expect(policyAnswer(writes, 'past', 'noMemory')).toBeNull();
    expect(policyAnswer([], 'past', 'verbatimReplay')).toBeNull();
    expect(policyAnswer([], 'current', 'conflictKeyReversal')).toBeNull();
    expect(policyAnswer(writes, 'current', 'verbatimReplay')).toBe('old');
    expect(policyAnswer(writes, 'past', 'conflictKeyReversal')).toBe('new');
    expect(policyAnswer(writes, 'past', 'polarityAware')).toBe('old');
    expect(policyAnswer(writes, 'current', 'polarityAware')).toBe('new');
  });

  it('scores policies over temporal twins and handles an empty pair list', () => {
    const twins: TpTwin[] = [
      { pastId: 'p1', currentId: 'c1', pastValue: 'under my bed', currentValue: 'in a shoe rack', similarity: 1 },
      { pastId: 'p2', currentId: 'c2', pastValue: '27 minutes', currentValue: '25 minutes', similarity: 0.8333 },
    ];
    const reading = replayTimePolarity(twins);
    expect(reading.queries).toBe(4);
    expect(reading.pastQueries).toBe(2);
    expect(reading.currentQueries).toBe(2);
    expect(reading.success).toEqual({ noMemory: 0, verbatimReplay: 2, conflictKeyReversal: 2, polarityAware: 4 });
    expect(reading.nonGoldAnswers).toEqual({ noMemory: 0, verbatimReplay: 2, conflictKeyReversal: 2, polarityAware: 0 });
    expect(replayTimePolarity([])).toEqual({
      queries: 0,
      pastQueries: 0,
      currentQueries: 0,
      success: { noMemory: 0, verbatimReplay: 0, conflictKeyReversal: 0, polarityAware: 0 },
      nonGoldAnswers: { noMemory: 0, verbatimReplay: 0, conflictKeyReversal: 0, polarityAware: 0 },
    });
  });
});

describe('real full-split fixture and record', () => {
  it('recomputes the committed R393 record byte-equivalently', () => {
    const { input, fixtureSha, record } = realInput();
    const built = buildMemoryTimePolarityGate(input, fixtureSha);
    expect(built).toEqual(record);
    expect(record.schema).toBe(TP_GATE_SCHEMA);
    expect(record.metric).toBe(TP_GATE_METRIC);
    expect(record.config).toEqual({ stratum: 'knowledge-update', twinSimilarity: 0.8 });
    expect(record.sources.map((source) => source.arm)).toEqual(['window', 'hybrid']);
    expect(record.sources[0]!.recordSha256).toHaveLength(64);
    expect(record.sources[0]!.fixtureSha256).toBe('fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211');
    expect(record.readings).toEqual([
      {
        arm: 'window',
        n: 78,
        correct: 67,
        accuracy: 0.859,
        goldInPack: 62,
        past: { n: 13, correct: 10, accuracy: 0.7692 },
        current: { n: 65, correct: 57, accuracy: 0.8769 },
        twins: { observations: 4, correct: 2, reversed: 1, reversedGoldInPack: 0, reversedIds: ['07741c45'] },
      },
      {
        arm: 'hybrid',
        n: 78,
        correct: 24,
        accuracy: 0.3077,
        goldInPack: 24,
        past: { n: 13, correct: 1, accuracy: 0.0769 },
        current: { n: 65, correct: 23, accuracy: 0.3538 },
        twins: { observations: 4, correct: 1, reversed: 1, reversedGoldInPack: 0, reversedIds: ['07741c44'] },
      },
    ]);
    expect(record.replay).toEqual({
      queries: 4,
      pastQueries: 2,
      currentQueries: 2,
      success: { noMemory: 0, verbatimReplay: 2, conflictKeyReversal: 2, polarityAware: 4 },
      nonGoldAnswers: { noMemory: 0, verbatimReplay: 2, conflictKeyReversal: 2, polarityAware: 0 },
    });
    expect(record.verdicts).toEqual({
      polarityAwareMatchesOracle: true,
      conflictKeyReversalLosesPastPole: true,
      verbatimReplayLosesCurrentPole: true,
      noMemoryFails: true,
      windowKnowledgeUpdateAboveHybrid: true,
      reversalObserved: true,
      reversalsRetrievalBound: true,
      replicationVerified: true,
    });
    expect(record.limitations).toEqual(TP_LIMITATIONS);
    expect(record.limitations).toHaveLength(4);
  });

  it('checks the committed record and rejects a tampered one', () => {
    const { input, fixtureSha, record } = realInput();
    expect(() => checkMemoryTimePolarityGate(record, input, fixtureSha)).not.toThrow();
    expect(() => checkMemoryTimePolarityGate(null as unknown as MemoryTimePolarityRecord, input, fixtureSha)).toThrow(
      /record schema mismatch/,
    );
    expect(() =>
      checkMemoryTimePolarityGate({ ...record, schema: 'other' }, input, fixtureSha),
    ).toThrow(/record schema mismatch/);
    const tampered: MemoryTimePolarityRecord = {
      ...record,
      readings: [{ ...record.readings[0]!, accuracy: 0.86 }, record.readings[1]!],
    };
    expect(() => checkMemoryTimePolarityGate(tampered, input, fixtureSha)).toThrow(/does not recompute/);
  });

  it('formats readable lines for the record and the no-reversal edge', () => {
    const { record } = realInput();
    const lines = memoryTimePolarityLines(record);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe(
      '[memory-time-polarity] arm=window n=78 correct=67 accuracy=0.8590 past=10/13 current=57/65 goldInPack=62',
    );
    expect(lines[1]).toBe(
      '[memory-time-polarity] arm=hybrid n=78 correct=24 accuracy=0.3077 past=1/13 current=23/65 goldInPack=24',
    );
    expect(lines[2]).toBe(
      '[memory-time-polarity] replay queries=4 polarityAware=4 conflictKeyReversal=2 verbatimReplay=2 noMemory=0',
    );
    expect(lines[3]).toBe(
      '[memory-time-polarity] twins pairs=2 observations=8 reversed=2 reversedIds=window:07741c45,hybrid:07741c44',
    );
    expect(lines[4]).toContain('replicationVerified=true');
    const quiet = smallInput({
      rows: [
        { id: 'past-1', polarity: 'past', window: cell(true, true, false), hybrid: cell(true, true, false) },
        { id: 'current-1', polarity: 'current', window: cell(true, true, false), hybrid: cell(true, true, false) },
      ],
    });
    const quietLines = memoryTimePolarityLines(buildMemoryTimePolarityGate(quiet, SHA));
    expect(quietLines[3]).toContain('reversed=0 reversedIds=none');
  });
});

describe('gate input validation', () => {
  it('builds with a default metric and accepts a custom metric', () => {
    const { input, fixtureSha } = realInput();
    const withoutMetric: TpInput = { ...input };
    delete (withoutMetric as { metric?: string }).metric;
    expect(buildMemoryTimePolarityGate(withoutMetric, fixtureSha).metric).toBe(TP_GATE_METRIC);
    expect(buildMemoryTimePolarityGate({ ...input, metric: 'custom@metric/1' }, fixtureSha).metric).toBe(
      'custom@metric/1',
    );
    expect(validateTimePolarityInput(input, fixtureSha)).toBe(input);
  });

  it('rejects every malformed top-level field', () => {
    const { input, fixtureSha } = realInput();
    const rejects = (mutate: (copy: Record<string, unknown>) => void, pattern: RegExp): void => {
      const copy = JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
      mutate(copy);
      expect(() => validateTimePolarityInput(copy, fixtureSha)).toThrow(pattern);
    };
    expect(() => validateTimePolarityInput(null, fixtureSha)).toThrow(/input must be an object/);
    rejects((c) => { c['schema'] = 'other'; }, /schema must be/);
    rejects((c) => { c['metric'] = ''; }, /metric must be a non-empty string/);
    rejects((c) => { c['source'] = null; }, /source must be an object/);
    rejects((c) => { (c['source'] as Record<string, unknown>)['path'] = ''; }, /source.path/);
    rejects((c) => { (c['source'] as Record<string, unknown>)['sha256'] = 'b'.repeat(64); }, /does not match fixture bytes/);
    rejects((c) => { c['reference'] = [1]; }, /reference must be a list of strings/);
    rejects((c) => { c['notes'] = 'n'; }, /notes must be a list of strings/);
    rejects((c) => { c['config'] = null; }, /config must be an object/);
    rejects((c) => { (c['config'] as Record<string, unknown>)['stratum'] = 'other'; }, /config.stratum/);
    rejects((c) => { (c['config'] as Record<string, unknown>)['twinSimilarity'] = 0; }, /twinSimilarity/);
    rejects((c) => { (c['config'] as Record<string, unknown>)['twinSimilarity'] = 1.2; }, /twinSimilarity/);
    rejects((c) => { (c['config'] as Record<string, unknown>)['twinSimilarity'] = '0.8'; }, /twinSimilarity/);
  });

  it('rejects malformed sources', () => {
    const { input, fixtureSha } = realInput();
    const rejects = (mutate: (sources: Record<string, unknown>[]) => void, pattern: RegExp): void => {
      const copy = JSON.parse(JSON.stringify(input)) as { sources: Record<string, unknown>[] };
      mutate(copy.sources);
      expect(() => validateTimePolarityInput(copy, fixtureSha)).toThrow(pattern);
    };
    rejects((s) => { s.pop(); }, /one entry per arm/);
    rejects((s) => { s[0] = null as unknown as Record<string, unknown>; }, /source 0 must be an object/);
    rejects((s) => { s[0]!['arm'] = 'dense'; }, /unknown arm 'dense'/);
    rejects((s) => { s[0]!['record'] = ''; }, /source 0.record must be a non-empty string/);
    rejects((s) => { s[0]!['fixture'] = 5; }, /source 0.fixture must be a non-empty string/);
    rejects((s) => { s[0]!['derivedBy'] = ''; }, /source 0.derivedBy must be a non-empty string/);
    rejects((s) => { s[0]!['recordSha256'] = 'short'; }, /source 0.recordSha256 must be a sha256 hex digest/);
    rejects((s) => { s[0]!['fixtureSha256'] = 42; }, /source 0.fixtureSha256 must be a sha256 hex digest/);
    rejects((s) => { s[1]!['arm'] = 'window'; }, /must name distinct arms/);
  });

  it('rejects malformed rows and cells', () => {
    const { input, fixtureSha } = realInput();
    const rejects = (mutate: (rows: Record<string, unknown>[]) => void, pattern: RegExp): void => {
      const copy = JSON.parse(JSON.stringify(input)) as { rows: Record<string, unknown>[] };
      mutate(copy.rows);
      expect(() => validateTimePolarityInput(copy, fixtureSha)).toThrow(pattern);
    };
    expect(() =>
      validateTimePolarityInput({ ...JSON.parse(JSON.stringify(input)), rows: {} }, fixtureSha),
    ).toThrow(/rows must be a non-empty list/);
    expect(() =>
      validateTimePolarityInput({ ...JSON.parse(JSON.stringify(input)), rows: [] }, fixtureSha),
    ).toThrow(/rows must be a non-empty list/);
    rejects((r) => { r[0] = null as unknown as Record<string, unknown>; }, /row 0 must be an object/);
    rejects((r) => { r[0]!['id'] = ''; }, /row 0.id must be a non-empty string/);
    rejects((r) => { r[1]!['id'] = r[0]!['id']; }, /repeats id/);
    rejects((r) => { r[0]!['polarity'] = 'future'; }, /unknown polarity 'future'/);
    rejects((r) => {
      r[0]!['window'] = null;
    }, /row 0\.window must be an object/);
    rejects((r) => {
      (r[0]!['window'] as Record<string, unknown>)['correct'] = 1;
    }, /\.correct and .*goldInPack must be booleans/);
    rejects((r) => {
      (r[0]!['hybrid'] as Record<string, unknown>)['goldInPack'] = 'yes';
    }, /\.correct and .*goldInPack must be booleans/);
    rejects((r) => {
      (r[0]!['window'] as Record<string, unknown>)['reversed'] = 'yes';
    }, /reversed must be a boolean or null/);
  });

  it('rejects malformed twins and inconsistent twin flags', () => {
    const { input, fixtureSha } = realInput();
    const rejects = (
      mutate: (copy: { twins?: unknown; rows: Record<string, unknown>[] }) => void,
      pattern: RegExp,
    ): void => {
      const copy = JSON.parse(JSON.stringify(input)) as { twins?: unknown; rows: Record<string, unknown>[] };
      mutate(copy);
      expect(() => validateTimePolarityInput(copy, fixtureSha)).toThrow(pattern);
    };
    const twinList = (copy: { twins?: unknown }): Record<string, unknown>[] =>
      copy.twins as Record<string, unknown>[];
    expect(() => validateTimePolarityInput({ ...JSON.parse(JSON.stringify(input)), twins: null }, fixtureSha)).toThrow(
      /twins must be a non-empty list/,
    );
    expect(() => validateTimePolarityInput({ ...JSON.parse(JSON.stringify(input)), twins: [] }, fixtureSha)).toThrow(
      /twins must be a non-empty list/,
    );
    rejects((c) => { twinList(c)[0] = null as unknown as Record<string, unknown>; }, /twin 0 must be an object/);
    rejects((c) => { twinList(c)[0]!['pastId'] = ''; }, /twin 0.pastId must be a non-empty string/);
    rejects((c) => { twinList(c)[0]!['currentId'] = 3; }, /twin 0.currentId must be a non-empty string/);
    rejects((c) => { twinList(c)[0]!['pastValue'] = ''; }, /twin 0.pastValue must be a non-empty string/);
    rejects((c) => { twinList(c)[0]!['currentValue'] = null; }, /twin 0.currentValue must be a non-empty string/);
    rejects((c) => { twinList(c)[0]!['similarity'] = 0; }, /twin 0.similarity/);
    rejects((c) => { twinList(c)[0]!['similarity'] = 1.5; }, /twin 0.similarity/);
    rejects((c) => { twinList(c)[0]!['similarity'] = '1'; }, /twin 0.similarity/);
    rejects((c) => { twinList(c)[0]!['pastId'] = 'ghost'; twinList(c)[0]!['currentId'] = 'ghost2'; }, /absent from rows/);
    // swap the pair so the ids exist but point at the wrong poles
    const swapped = JSON.parse(JSON.stringify(input)) as { twins: Record<string, unknown>[]; rows: TpRow[] };
    const twin = swapped.twins[0]!;
    const pastId = twin['pastId'] as string;
    const currentId = twin['currentId'] as string;
    twin['pastId'] = currentId;
    twin['currentId'] = pastId;
    expect(() => validateTimePolarityInput(swapped, fixtureSha)).toThrow(/must pair a past question with a current/);
    // a reused twin id
    const reused = JSON.parse(JSON.stringify(input)) as { twins: Record<string, unknown>[]; rows: TpRow[] };
    reused.twins.push({ ...reused.twins[0]! });
    expect(() => validateTimePolarityInput(reused, fixtureSha)).toThrow(/reuses task/);
    // a twin row missing its reversed flag
    const missingFlag = JSON.parse(JSON.stringify(input)) as { rows: TpRow[] };
    const twinRow = missingFlag.rows.find((row) => row.id === '07741c44')!;
    missingFlag.rows[missingFlag.rows.indexOf(twinRow)] = {
      ...twinRow,
      window: { ...twinRow.window, reversed: null },
    };
    expect(() => validateTimePolarityInput({ ...input, rows: missingFlag.rows }, fixtureSha)).toThrow(
      /must carry a reversed flag/,
    );
    // a non-twin row carrying a reversed flag
    const stray = JSON.parse(JSON.stringify(input)) as { rows: TpRow[] };
    const other = stray.rows.find((row) => row.id !== '07741c44' && row.id !== '07741c45' && row.id !== '6a1eabeb' && row.id !== 'e66b632c')!;
    stray.rows[stray.rows.indexOf(other)] = { ...other, hybrid: { ...other.hybrid, reversed: true } };
    expect(() => validateTimePolarityInput({ ...input, rows: stray.rows }, fixtureSha)).toThrow(
      /carries a reversed flag without being a twin/,
    );
  });

  it('flips verdicts when the fixture arithmetic changes', () => {
    const equalTwin = smallInput({
      rows: [
        { id: 'past-1', polarity: 'past', window: cell(false, false, false), hybrid: cell(true, true, false) },
        { id: 'current-1', polarity: 'current', window: cell(false, false, false), hybrid: cell(true, true, false) },
      ],
      twins: [
        {
          pastId: 'past-1',
          currentId: 'current-1',
          pastValue: 'same value',
          currentValue: 'same value',
          similarity: 1,
        },
      ],
    });
    const flipped = buildMemoryTimePolarityGate(equalTwin, SHA);
    expect(flipped.verdicts).toEqual({
      polarityAwareMatchesOracle: true,
      conflictKeyReversalLosesPastPole: false,
      verbatimReplayLosesCurrentPole: false,
      noMemoryFails: true,
      windowKnowledgeUpdateAboveHybrid: false,
      reversalObserved: false,
      reversalsRetrievalBound: false,
      replicationVerified: false,
    });
    expect(flipped.readings[0]!.twins.reversed).toBe(0);
  });
});

describe('source helpers', () => {
  it('hashes fixture text and preserves the path', () => {
    const source = timePolaritySourceOf('eval/fixtures/x.json', 'abc');
    expect(source.path).toBe('eval/fixtures/x.json');
    expect(source.sha256).toBe(sha256Hex('abc'));
    expect(source.sha256).toHaveLength(64);
    expect(TP_POLARITIES).toEqual(['past', 'current']);
    expect(TP_POLICIES).toEqual(['noMemory', 'verbatimReplay', 'conflictKeyReversal', 'polarityAware']);
  });
});

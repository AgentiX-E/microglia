/**
 * Tests for the R387 memory pack-fit gate.
 *
 * The committed fixture is recomputed byte for byte, the readings are asserted, every verdict is
 * flipped on its own rows, a tiny adapter-valid fixture derives both packs, and every refusal
 * branch is exercised.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PACK_FIT_GATE_METRIC,
  PACK_FIT_GATE_SCHEMA,
  PF_ARM,
  PF_MAX_HEAD_SKIPS,
  buildMemoryPackFitRecord,
  checkMemoryPackFitRecord,
  derivePackFitRows,
  memoryPackFitGateLines,
  pfSha256Hex,
  validatePackFitInput,
  type MemoryPackFitRecord,
  type PfInput,
  type PfRow,
} from '../memory-pack-fit-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-pack-fit-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-pack-fit-r387.json');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');

function source() {
  return { path: 'eval/fixtures/memory-pack-fit-gate.json', sha256: pfSha256Hex(FIXTURE_TEXT) };
}

function load(): DeepMutable<Omit<PfInput, 'source'>> {
  return JSON.parse(FIXTURE_TEXT) as DeepMutable<Omit<PfInput, 'source'>>;
}

function build(mutate: (input: DeepMutable<Omit<PfInput, 'source'>>) => void = () => {}): MemoryPackFitRecord {
  const copy = load();
  mutate(copy);
  return buildMemoryPackFitRecord({ ...copy, source: source() } as unknown as PfInput);
}

function rowsOf(
  input: DeepMutable<Omit<PfInput, 'source'>>,
  predicate: (row: PfRow) => boolean,
): DeepMutable<PfRow>[] {
  return input.rows.filter(predicate) as DeepMutable<PfRow>[];
}

function rejects(mutate: (input: Record<string, any>) => void, keepSource = true): void {
  const copy = load() as unknown as Record<string, any>;
  mutate(copy);
  const input = keepSource ? { ...copy, source: source() } : copy;
  expect(() => buildMemoryPackFitRecord(input as unknown as PfInput)).toThrow(RangeError);
}

describe('the committed R387 record', () => {
  it('recomputes the stored record byte for byte', () => {
    const input = { ...load(), source: source() } as unknown as PfInput;
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryPackFitRecord;
    checkMemoryPackFitRecord(stored, input);
    expect(stored.metric).toBe(PACK_FIT_GATE_METRIC);
    expect(stored.schema).toBe(PACK_FIT_GATE_SCHEMA);
    expect(stored.verdicts.replicationVerified).toBe(true);
  });

  it('recovers empty packs and raises gold-in-pack without losing a row or breaching the budget', () => {
    const r = build().reading;
    expect(r.n).toBe(500);
    expect(r.breakEmpty).toBe(136);
    expect(r.fitEmpty).toBe(9);
    expect(r.breakNonEmpty).toBe(364);
    expect(r.fitNonEmpty).toBe(491);
    expect(r.breakUnits).toBe(383);
    expect(r.fitUnits).toBe(518);
    expect(r.breakAvailable).toBe(138);
    expect(r.fitAvailable).toBe(156);
    expect(r.availabilityBreak).toBe(0.276);
    expect(r.availabilityFit).toBe(0.312);
    expect(r.availabilityGainPp).toBe(3.6);
    expect(r.emptyRecovered).toBe(127);
    expect(r.goldRecovered).toBe(18);
    expect(r.goldLost).toBe(0);
    expect(r.oversizedHeads).toBe(136);
    expect(r.emptyHits).toBe(0);
    expect(r.headSkips).toBe(225);
    expect(r.headSkipMax).toBe(PF_MAX_HEAD_SKIPS);
    expect(r.budgetViolations).toBe(0);
    expect(r.maxChars).toBe(16000);
    expect(r.strata['single-session-preference']).toEqual({
      n: 30,
      breakEmpty: 12,
      fitEmpty: 0,
      breakAvailable: 0,
      fitAvailable: 0,
    });
    expect(r.strata['single-session-user']).toEqual({
      n: 70,
      breakEmpty: 21,
      fitEmpty: 0,
      breakAvailable: 37,
      fitAvailable: 41,
    });
    expect(r.strata['multi-session']).toEqual({
      n: 133,
      breakEmpty: 38,
      fitEmpty: 4,
      breakAvailable: 33,
      fitAvailable: 40,
    });
  });

  it('renders the summary, every stratum and the verdict line', () => {
    const lines = memoryPackFitGateLines(build());
    expect(lines[0]).toBe('metric: memory-pack-fit@head-skip/1');
    expect(lines[1]).toBe(
      'lane longmemeval-s: n=500 breakEmpty=136 fitEmpty=9 breakUnits=383 fitUnits=518 breakAvailable=138 fitAvailable=156 emptyRecovered=127 goldRecovered=18 availabilityGainPp=3.6 headSkips=225',
    );
    expect(lines).toContain('  knowledge-update: n=78 breakEmpty=17 fitEmpty=1 breakAvailable=22 fitAvailable=26');
    expect(lines.some((line) => line.startsWith('verdicts: '))).toBe(true);
    expect(lines[lines.length - 1]).toBe('replicationVerified: true');
  });

  it('keeps an explicit metric override', () => {
    const record = build((input) => {
      (input as Record<string, any>)['metric'] = 'memory-pack-fit@custom/1';
    });
    expect(record.metric).toBe('memory-pack-fit@custom/1');
    const fallback = build((input) => {
      delete (input as Record<string, any>)['metric'];
    });
    expect(fallback.metric).toBe(PACK_FIT_GATE_METRIC);
  });
});

describe('verdict falsification', () => {
  it('flips the empty-pack and availability claims on their own rows', () => {
    const noBreakEmpty = build((input) => {
      for (const row of rowsOf(input, (r) => r.breakUnits === 0)) row.breakUnits = 1;
    });
    expect(noBreakEmpty.verdicts.breakEmptyAboveQuarter).toBe(false);

    const allFitEmpty = build((input) => {
      for (const row of rowsOf(input, () => true)) row.fitUnits = 0;
    });
    expect(allFitEmpty.verdicts.fitEmptyBelowTenth).toBe(false);
    expect(allFitEmpty.verdicts.firstFitShrinksEmpty).toBe(false);
    expect(allFitEmpty.verdicts.firstFitRecoversEmptyPacks).toBe(false);

    const noGain = build((input) => {
      for (const row of rowsOf(input, () => true)) row.fitAvailable = row.breakAvailable;
    });
    expect(noGain.verdicts.firstFitRaisesAvailability).toBe(false);

    const lost = build((input) => {
      const row = rowsOf(input, (r) => r.fitAvailable)[0]!;
      row.breakAvailable = true;
      row.fitAvailable = false;
    });
    expect(lost.verdicts.firstFitLosesNoAvailableRow).toBe(false);
  });

  it('flips the budget, head-skip and explanation claims', () => {
    const overBudget = build((input) => {
      rowsOf(input, () => true)[0]!.fitChars = 16001;
    });
    expect(overBudget.verdicts.firstFitRespectsBudget).toBe(false);

    const tooManySkips = build((input) => {
      rowsOf(input, (r) => r.breakUnits === 0)[0]!.headSkips = 5;
    });
    expect(tooManySkips.verdicts.headSkipsStayWithinLimit).toBe(false);

    const unexplained = build((input) => {
      rowsOf(input, (r) => r.breakUnits === 0)[0]!.headChars = 0;
    });
    expect(unexplained.verdicts.breakEmptyEqualsOversizedHeads).toBe(false);
  });

  it('keeps a missing stratum out of the table without crashing', () => {
    const record = build((input) => {
      input.rows = input.rows.filter((row) => row.stratum !== 'single-session-preference');
    });
    expect(record.reading.strata['single-session-preference']).toBeUndefined();
    expect(record.reading.n).toBe(470);
  });

  it('counts tasks the arm returned no hit for separately from oversized heads', () => {
    const record = build((input) => {
      const row = rowsOf(input, (r) => r.breakUnits === 0)[0]!;
      row.hits = 0;
      row.headChars = 0;
      row.headSkips = 0;
    });
    expect(record.reading.emptyHits).toBe(1);
    expect(record.reading.oversizedHeads).toBe(135);
    expect(record.verdicts.breakEmptyEqualsOversizedHeads).toBe(true);
  });
});

describe('refusals', () => {
  it('checks the shape of the input, sources and rows', () => {
    expect(() => validatePackFitInput(null)).toThrow(/input must be an object/);
    rejects((input) => {
      input['schema'] = 'other';
    });
    rejects((input) => {
      delete input['source'];
    }, false);
    rejects((input) => {
      input['source'] = { path: 'x' };
    }, false);
    rejects((input) => {
      input['sources'] = [];
    });
    rejects((input) => {
      input['sources'] = [null];
    });
    rejects((input) => {
      input['sources'][0]['lane'] = 'locomo10';
    });
    rejects((input) => {
      input['sources'][0]['arm'] = '';
    });
    rejects((input) => {
      input['sources'][0]['fixtureSha256'] = 5;
    });
    rejects((input) => {
      input['rows'] = [];
    });
    rejects((input) => {
      input['rows'] = [null];
    });
    rejects((input) => {
      input['rows'][0]['lane'] = 'locomo10';
    });
    rejects((input) => {
      input['rows'][0]['stratum'] = '';
    });
    rejects((input) => {
      input['rows'][0]['hits'] = -1;
    });
    rejects((input) => {
      input['rows'][0]['fitChars'] = 1.5;
    });
    rejects((input) => {
      input['rows'][0]['maxChars'] = 'x';
    });
    rejects((input) => {
      input['rows'][0]['breakAvailable'] = 'yes';
    });
    rejects((input) => {
      input['rows'][0]['hits'] = 0;
      input['rows'][0]['breakUnits'] = 1;
    });
    rejects((input) => {
      input['reference'] = [];
    });
    rejects((input) => {
      input['reference'] = [1];
    });
    rejects((input) => {
      input['notes'] = [];
    });
    rejects((input) => {
      input['notes'] = [1];
    });
    rejects((input) => {
      input['notes'] = ['choose the nl2sql plan'];
    });
  });

  it('refuses a stored record that drifted or names another schema', () => {
    const input = { ...load(), source: source() } as unknown as PfInput;
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryPackFitRecord;
    const drifted = { ...stored, reading: { ...stored.reading, fitEmpty: 10 } };
    expect(() => checkMemoryPackFitRecord(drifted, input)).toThrow(/does not recompute/);
    const wrongSchema = { ...stored, schema: 'other' };
    expect(() => checkMemoryPackFitRecord(wrongSchema, input)).toThrow(/schema mismatch/);
  });
});

describe('derivation from a small fixture', () => {
  const huge = 'zebra ride\n '.repeat(1500);
  const lmeFixture = [
    {
      question_id: 'q1',
      question_type: 'single-session-user',
      question: 'zebra?',
      answer: 'zebra',
      question_date: '2023-01-02',
      haystack_sessions: [
        [{ role: 'user', content: huge }],
        [{ role: 'user', content: 'a\nsmall   zebra note' }],
      ],
      haystack_dates: ['2023-01-01', '2023-01-02'],
      haystack_session_ids: ['s1', 's2'],
    },
    {
      question_id: 'q2',
      question_type: 'temporal-reasoning',
      question: 'zzz qqq',
      answer: 'nothing',
      question_date: '2023-01-02',
      haystack_sessions: [[{ role: 'user', content: 'hello world' }]],
      haystack_dates: ['2023-01-01'],
      haystack_session_ids: ['s1'],
    },
    {
      question_id: 'q3',
      question_type: 'knowledge-update',
      question: 'where is the zebra?',
      answer: 'zebra',
      question_date: '2023-01-02',
      haystack_sessions: [[{ role: 'user', content: 'the zebra lives in the park' }]],
      haystack_dates: ['2023-01-01'],
      haystack_session_ids: ['s1'],
    },
    {
      question_id: 'q4',
      question_type: 'multi-session',
      question: 'zebra sightings?',
      answer: 'zebra',
      question_date: '2023-01-03',
      haystack_sessions: [
        [{ role: 'user', content: 'I saw a zebra on Monday' }],
        [{ role: 'user', content: 'another zebra on Tuesday' }],
      ],
      haystack_dates: ['2023-01-01', '2023-01-02'],
      haystack_session_ids: ['s1', 's2'],
    },
  ];

  it('skips an oversized session head, admits the next session and keeps the budget', async () => {
    const rows = await derivePackFitRows(lmeFixture);
    expect(rows).toHaveLength(4);
    const first = rows[0]!;
    expect(first.lane).toBe('longmemeval-s');
    expect(first.stratum).toBe('single-session-user');
    expect(first.hits).toBe(2);
    expect(first.headChars).toBeGreaterThan(16000);
    expect(first.headSkips).toBe(1);
    expect(first.breakUnits).toBe(0);
    expect(first.breakChars).toBe(0);
    expect(first.breakAvailable).toBe(false);
    expect(first.fitUnits).toBe(1);
    expect(first.fitChars).toBeLessThanOrEqual(16000);
    expect(first.fitAvailable).toBe(true);
    const second = rows[1]!;
    expect(second.hits).toBe(0);
    expect(second.headChars).toBe(0);
    expect(second.headSkips).toBe(0);
    expect(second.fitUnits).toBe(0);
    expect(second.fitAvailable).toBe(false);
    const third = rows[2]!;
    expect(third.hits).toBe(1);
    expect(third.headSkips).toBe(0);
    expect(third.breakUnits).toBe(1);
    expect(third.breakChars).toBeGreaterThan(0);
    expect(third.breakAvailable).toBe(true);
    expect(third.fitUnits).toBe(1);
    expect(third.fitAvailable).toBe(true);
    const fourth = rows[3]!;
    expect(fourth.hits).toBe(2);
    expect(fourth.breakUnits).toBe(2);
    expect(fourth.fitUnits).toBe(2);
    expect(fourth.breakChars).toBe(fourth.fitChars);
  });

  it('refuses a fixture that is not a list of tasks', async () => {
    await expect(derivePackFitRows({})).rejects.toThrow(/must be a list of tasks/);
  });

  it('names the lexical arm the rows were derived with', () => {
    const sources = load().sources;
    expect(sources).toHaveLength(1);
    expect(sources[0]?.arm).toBe(PF_ARM);
  });
});

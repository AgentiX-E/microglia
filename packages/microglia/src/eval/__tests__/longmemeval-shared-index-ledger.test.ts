import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LME_SHARED_BASELINE_CNY,
  LME_SHARED_CALLS,
  LME_SHARED_COVERAGE,
  LME_SHARED_FIXTURE_REL,
  LME_SHARED_FIXTURE_SCHEMA,
  LME_SHARED_GATES,
  LME_SHARED_LEDGER_SCHEMA,
  LME_SHARED_METRIC,
  LME_SHARED_SCHEMA,
  LME_SHARED_TARGETS,
  LME_SHARED_TASKS,
  buildSharedIndexRecord,
  censusOf,
  checkSharedIndexRecord,
  contentKeyOf,
  deriveSharedIndexFixture,
  sharedIndexLines,
  sharedOutcomeOf,
  sharedRateOf,
  validateSharedIndexFixture,
  type SharedCensusRow,
  type SharedCallRow,
  type SharedCoverageClass,
  type SharedCoverageRow,
  type SharedIndexFixture,
  type SharedIndexProvenance,
  type SharedTaskEntry,
} from '../longmemeval-shared-index-ledger.js';
import { LME_EXTRACT_SCHEMA, buildSessionExtractPrompt } from '../longmemeval-extract-pilot.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { repoRoot } from '../bin/lib.js';

const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const promptSha = (statement: string): string => sha(buildSessionExtractPrompt(statement));

const STATEMENT_A1 = '[2023/05/20 (Sat) 10:00] (sess-a) user: alpha fact one';
const STATEMENT_A2 = '[2023/05/21 (Sun) 11:00] (sess-a) user: alpha fact two';
const STATEMENT_B1 = '[2023/05/22 (Mon) 09:00] (sess-b) user: alpha fact one';

const ENTRIES: readonly SharedTaskEntry[] = [
  { id: 'a', statements: [STATEMENT_A1, STATEMENT_A2] },
  { id: 'b', statements: [STATEMENT_B1] },
];

const PROVENANCE: SharedIndexProvenance = {
  recordPath: 'eval/results/r506.json',
  recordSha256: 'a'.repeat(64),
  ledgerPath: 'eval/fixtures/ledger.json',
  ledgerSha256: 'b'.repeat(64),
};

function mutate<T>(value: T, fn: (draft: Record<string, unknown>) => void): T {
  const copy = JSON.parse(JSON.stringify(value)) as T;
  fn(copy as Record<string, unknown>);
  return copy;
}

function baseRecord(): Record<string, unknown> {
  return {
    schema: LME_EXTRACT_SCHEMA,
    totals: { sessions: 3 },
    items: [
      {
        id: 'a',
        coverageClass: 'numeric',
        correct: true,
        pack: { rendered: '- fact' },
        extraction: [
          { promptSha256: promptSha(STATEMENT_A1), usage: { promptTokens: 100, completionTokens: 12, cachedTokens: 0 } },
          { promptSha256: promptSha(STATEMENT_A2), usage: { promptTokens: 120, completionTokens: 14, cachedTokens: 0 } },
        ],
      },
      {
        id: 'b',
        coverageClass: 'truncated',
        correct: false,
        pack: { rendered: '' },
        extraction: [
          { promptSha256: promptSha(STATEMENT_B1), usage: { promptTokens: 90, completionTokens: 10, cachedTokens: 2 } },
        ],
      },
    ],
  };
}

function baseLedger(): Record<string, unknown> {
  return {
    schema: LME_SHARED_LEDGER_SCHEMA,
    rows: [
      { id: 'a', baseline: { chars: 1000 } },
      { id: 'b', baseline: { chars: 2000 } },
    ],
  };
}

describe('contentKeyOf', () => {
  it('strips the date and session prefix from every turn and leaves a bare line alone', () => {
    expect(contentKeyOf(`${STATEMENT_A1}\n${STATEMENT_A2}`)).toBe('user: alpha fact one\nuser: alpha fact two');
    expect(contentKeyOf('user: no prefix here')).toBe('user: no prefix here');
  });

  it('collides two occurrences of one conversation under different dates and session ids', () => {
    expect(contentKeyOf(STATEMENT_A1)).toBe(contentKeyOf(STATEMENT_B1));
    expect(STATEMENT_A1).not.toBe(STATEMENT_B1);
  });
});

describe('sharedRateOf', () => {
  it('reads the off-peak row of the committed card', () => {
    expect(sharedRateOf('deepseek-flash')).toEqual({ miss: 0.15, hit: 0.003, out: 0.6 });
  });

  it('refuses a model the card does not price', () => {
    expect(() => sharedRateOf('no-such-model')).toThrow(/does not price/);
  });
});

describe('censusOf', () => {
  it('counts instances, exact statements and content identities per task and globally', () => {
    const { global, rows } = censusOf(ENTRIES);
    expect(global).toEqual({
      tasks: 2,
      instances: 3,
      statementDistinct: 3,
      contentDistinct: 2,
      contentChars: STATEMENT_A1.length + STATEMENT_A2.length,
    });
    expect(rows).toEqual([
      {
        id: 'a',
        sessions: 2,
        uniqueStatements: 2,
        contentUnique: 2,
        chars: STATEMENT_A1.length + STATEMENT_A2.length,
      },
      { id: 'b', sessions: 1, uniqueStatements: 1, contentUnique: 1, chars: STATEMENT_B1.length },
    ]);
  });

  it('counts a repeated statement once and a repeated content once', () => {
    const doubled = censusOf([
      {
        id: 'a',
        statements: [STATEMENT_A1, STATEMENT_A1, STATEMENT_B1],
      },
    ]);
    expect(doubled.global.instances).toBe(3);
    expect(doubled.global.statementDistinct).toBe(2);
    expect(doubled.global.contentDistinct).toBe(1);
    expect(doubled.rows[0]?.uniqueStatements).toBe(2);
    expect(doubled.rows[0]?.contentUnique).toBe(1);
  });

  it('refuses a repeated task id', () => {
    expect(() => censusOf([ENTRIES[0]!, ENTRIES[0]!])).toThrow(/census task a repeats/);
  });
});

describe('deriveSharedIndexFixture', () => {
  it('derives rows, calibration calls, coverage rows and the pilot join from the three sources', () => {
    const fixture = deriveSharedIndexFixture(ENTRIES, baseRecord(), baseLedger(), PROVENANCE);
    expect(fixture.schema).toBe(LME_SHARED_FIXTURE_SCHEMA);
    expect(fixture.dataset).toEqual({
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: 2,
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    });
    expect(fixture.provenance).toEqual(PROVENANCE);
    expect(fixture.pilot).toEqual({ tasks: 2, sessions: 3, promptsMatched: 3 });
    expect(fixture.census).toEqual({
      tasks: 2,
      instances: 3,
      statementDistinct: 3,
      contentDistinct: 2,
      contentChars: STATEMENT_A1.length + STATEMENT_A2.length,
    });
    expect(fixture.calls).toEqual([
      { chars: STATEMENT_A1.length, promptTokens: 100, completionTokens: 12, cachedTokens: 0 },
      { chars: STATEMENT_A2.length, promptTokens: 120, completionTokens: 14, cachedTokens: 0 },
      { chars: STATEMENT_B1.length, promptTokens: 90, completionTokens: 10, cachedTokens: 2 },
    ]);
    expect(fixture.coverage).toEqual([
      { id: 'a', taskClass: 'numeric', recovered: true, baselineChars: 1000, packChars: 6 },
      { id: 'b', taskClass: 'truncated', recovered: false, baselineChars: 2000, packChars: 0 },
    ]);
  });

  it('defaults a missing cachedTokens to zero', () => {
    const record = mutate(baseRecord(), (draft) => {
      const items = draft['items'] as { extraction: { usage: Record<string, unknown> }[] }[];
      delete items[0]!.extraction[0]!.usage['cachedTokens'];
    });
    const fixture = deriveSharedIndexFixture(ENTRIES, record, baseLedger(), PROVENANCE);
    expect(fixture.calls[0]?.cachedTokens).toBe(0);
  });

  const cases: readonly [string, () => unknown, RegExp][] = [
    [
      'a record that is not an object',
      () => [ENTRIES, null, baseLedger(), PROVENANCE],
      /extract record must be an object/,
    ],
    [
      'a foreign record schema',
      () => [ENTRIES, mutate(baseRecord(), (d) => void (d['schema'] = 'other/1')), baseLedger(), PROVENANCE],
      /extract record is not a microglia\.longmemeval-extract-pilot\/1 record/,
    ],
    [
      'a ledger that is not an object',
      () => [ENTRIES, baseRecord(), null, PROVENANCE],
      /residual ledger must be an object/,
    ],
    [
      'a foreign ledger schema',
      () => [ENTRIES, baseRecord(), mutate(baseLedger(), (d) => void (d['schema'] = 'other/1')), PROVENANCE],
      /residual ledger is not a microglia\.longmemeval-residual-ledger-fixture\/1 ledger/,
    ],
    [
      'a ledger without a rows array',
      () => [ENTRIES, baseRecord(), mutate(baseLedger(), (d) => void (d['rows'] = {})), PROVENANCE],
      /residual ledger must carry a rows array/,
    ],
    [
      'a ledger row that is not an object',
      () => [ENTRIES, baseRecord(), mutate(baseLedger(), (d) => void (d['rows'] = [1])), PROVENANCE],
      /residual ledger row must be an object/,
    ],
    [
      'a ledger row without an id',
      () => [
        ENTRIES,
        baseRecord(),
        mutate(baseLedger(), (d) => void (d['rows'] = [{ id: '', baseline: { chars: 1 } }])),
        PROVENANCE,
      ],
      /residual ledger row\.id must be a non-empty string/,
    ],
    [
      'a ledger row with a negative baseline length',
      () => [
        ENTRIES,
        baseRecord(),
        mutate(baseLedger(), (d) => void (d['rows'] = [{ id: 'a', baseline: { chars: -1 } }])),
        PROVENANCE,
      ],
      /baseline\.chars must be an integer of at least 0/,
    ],
    [
      'two statements that share one extraction prompt',
      () => [[{ id: 'a', statements: [STATEMENT_A1, STATEMENT_A1] }], baseRecord(), baseLedger(), PROVENANCE],
      /two statements share one extraction prompt: a/,
    ],
    [
      'a record without an items array',
      () => [ENTRIES, mutate(baseRecord(), (d) => void (d['items'] = {})), baseLedger(), PROVENANCE],
      /extract record\.items must be a non-empty array/,
    ],
    [
      'a record with no items',
      () => [ENTRIES, mutate(baseRecord(), (d) => void (d['items'] = [])), baseLedger(), PROVENANCE],
      /extract record\.items must be a non-empty array/,
    ],
    [
      'an item that is not an object',
      () => [ENTRIES, mutate(baseRecord(), (d) => void (d['items'] = [1])), baseLedger(), PROVENANCE],
      /extract record item must be an object/,
    ],
    [
      'an item without an id',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void (((d['items'] as Record<string, unknown>[])[0] as Record<string, unknown>)['id'] = '')),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item\.id must be a non-empty string/,
    ],
    [
      'an item naming a task the census does not carry',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void (((d['items'] as Record<string, unknown>[])[0] as Record<string, unknown>)['id'] = 'zzz')),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item zzz is not a censused task/,
    ],
    [
      'an item without an extraction array',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void (((d['items'] as Record<string, unknown>[])[0] as Record<string, unknown>)['extraction'] = {})),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a carries no extraction array/,
    ],
    [
      'an item whose reply count disagrees with its session count',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['items'] as { extraction: unknown[] }[])[0]!.extraction.pop())),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a: 1 replies for 2 sessions/,
    ],
    [
      'a call that is not an object',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['items'] as { extraction: unknown[] }[])[0]!.extraction.splice(0, 1, 1))),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a call must be an object/,
    ],
    [
      'a call without a prompt sha',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { promptSha256: string }[] }[])[0]!.extraction[0]!.promptSha256 = ''),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /call\.promptSha256 must be a non-empty string/,
    ],
    [
      'a call whose prompt matches no censused session',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { promptSha256: string }[] }[])[0]!.extraction[0]!.promptSha256 =
                'f'.repeat(64)),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /matches no censused session/,
    ],
    [
      'a call without a usage object',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { usage: unknown }[] }[])[0]!.extraction[0]!.usage = {}),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /call\.usage\.promptTokens must be an integer of at least 1/,
    ],
    [
      'a call whose prompt tokens are zero',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { usage: Record<string, number> }[] }[])[0]!.extraction[0]!.usage[
                'promptTokens'
              ] = 0),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /promptTokens must be an integer of at least 1/,
    ],
    [
      'a call with negative cached tokens',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { usage: Record<string, number> }[] }[])[0]!.extraction[0]!.usage[
                'cachedTokens'
              ] = -1),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /cachedTokens must be an integer of at least 0/,
    ],
    [
      'a call whose cached tokens exceed its prompt tokens',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { usage: Record<string, number> }[] }[])[0]!.extraction[0]!.usage[
                'cachedTokens'
              ] = 999),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /cachedTokens cannot exceed promptTokens/,
    ],
    [
      'a call with negative completion tokens',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) =>
              void ((d['items'] as { extraction: { usage: Record<string, number> }[] }[])[0]!.extraction[0]!.usage[
                'completionTokens'
              ] = -1),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /completionTokens must be an integer of at least 0/,
    ],
    [
      'an item with an unknown coverage class',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['items'] as Record<string, unknown>[])[0]!['coverageClass'] = 'full')),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a carries no coverage class/,
    ],
    [
      'a coverage row missing from the residual ledger',
      () =>
        [
          ENTRIES,
          baseRecord(),
          mutate(baseLedger(), (d) => void ((d['rows'] as unknown[]).pop())),
          PROVENANCE,
        ],
      /residual ledger has no baseline row for b/,
    ],
    [
      'an item without a pack object',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['items'] as Record<string, unknown>[])[0]!['pack'] = 1)),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a\.pack must be an object/,
    ],
    [
      'an item whose pack text is not a string',
      () =>
        [
          ENTRIES,
          mutate(
            baseRecord(),
            (d) => void (((d['items'] as { pack: Record<string, unknown> }[])[0]!.pack['rendered'] = 1)),
          ),
          baseLedger(),
          PROVENANCE,
        ],
      /pack\.rendered must be a string/,
    ],
    [
      'an item whose correct flag is not a boolean',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['items'] as Record<string, unknown>[])[0]!['correct'] = 'yes')),
          baseLedger(),
          PROVENANCE,
        ],
      /extract record item a\.correct must be a boolean/,
    ],
    [
      'a record without totals',
      () => [ENTRIES, mutate(baseRecord(), (d) => void delete d['totals']), baseLedger(), PROVENANCE],
      /extract record\.totals must be an object/,
    ],
    [
      'a record whose recorded session count is not a positive integer',
      () => [ENTRIES, mutate(baseRecord(), (d) => void ((d['totals'] as Record<string, unknown>)['sessions'] = 0)), baseLedger(), PROVENANCE],
      /totals\.sessions must be an integer of at least 1/,
    ],
    [
      'a record whose session count disagrees with the census of the target tasks',
      () =>
        [
          ENTRIES,
          mutate(baseRecord(), (d) => void ((d['totals'] as Record<string, unknown>)['sessions'] = 4)),
          baseLedger(),
          PROVENANCE,
        ],
      /totals\.sessions 4 disagrees with 3 censused sessions/,
    ],
  ];

  it.each(cases)('refuses %s', (_name, args, pattern) => {
    const [entries, record, ledger, provenance] = args() as [
      readonly SharedTaskEntry[],
      unknown,
      unknown,
      SharedIndexProvenance,
    ];
    expect(() => deriveSharedIndexFixture(entries, record, ledger, provenance)).toThrow(pattern);
  });
});

const SOURCE = {
  path: LME_SHARED_FIXTURE_REL,
  sha256: sha(readFileSync(repoRoot(LME_SHARED_FIXTURE_REL), 'utf8')),
};

function validFixture(): SharedIndexFixture {
  const rows: SharedCensusRow[] = Array.from({ length: LME_SHARED_TASKS }, (_, index) => ({
    id: `t${String(index)}`,
    sessions: 1,
    uniqueStatements: 1,
    contentUnique: 1,
    chars: 100 + index,
  }));
  const calls: SharedCallRow[] = Array.from({ length: LME_SHARED_CALLS }, (_, index) => {
    const chars = 100 + (index % 100);
    return {
      chars,
      promptTokens: 50 + 2 * chars + (index % 7),
      completionTokens: 10 + (index % 5),
      cachedTokens: 0,
    };
  });
  const coverage: SharedCoverageRow[] = Array.from({ length: LME_SHARED_TARGETS }, (_, index) => ({
    id: `c${String(index)}`,
    taskClass: LME_SHARED_COVERAGE[index % LME_SHARED_COVERAGE.length]!,
    recovered: index < 8,
    baselineChars: 30_000 + index,
    packChars: 2_000 + index,
  }));
  return {
    schema: LME_SHARED_FIXTURE_SCHEMA,
    dataset: { name: 'synthetic fixture', tasks: LME_SHARED_TASKS, releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256 },
    provenance: PROVENANCE,
    pilot: { tasks: LME_SHARED_TARGETS, sessions: LME_SHARED_CALLS, promptsMatched: LME_SHARED_CALLS },
    census: {
      tasks: LME_SHARED_TASKS,
      instances: LME_SHARED_TASKS,
      statementDistinct: LME_SHARED_TASKS,
      contentDistinct: 200,
      contentChars: 20_000,
    },
    rows,
    calls,
    coverage,
  };
}

describe('validateSharedIndexFixture', () => {
  it('accepts a fixture of the registered shape and returns it', () => {
    const fixture = validFixture();
    expect(validateSharedIndexFixture(fixture)).toEqual(fixture);
  });

  const bad: readonly [string, (draft: Record<string, unknown>) => void, RegExp | null][] = [
    ['a non-object', () => undefined, /fixture must be an object/],
    ['a foreign schema', (d) => void (d['schema'] = 'other/1'), /fixture schema must be/],
    ['no dataset', (d) => void delete d['dataset'], /fixture\.dataset must be an object/],
    ['no provenance', (d) => void delete d['provenance'], /fixture\.provenance must be an object/],
    ['no pilot', (d) => void delete d['pilot'], /fixture\.pilot must be an object/],
    ['no census', (d) => void delete d['census'], /fixture\.census must be an object/],
    ['rows not an array', (d) => void (d['rows'] = {}), /fixture\.rows must be a non-empty array/],
    ['rows empty', (d) => void (d['rows'] = []), /fixture\.rows must be a non-empty array/],
    ['a row that is not an object', (d) => void ((d['rows'] as unknown[])[0] = 1), /fixture\.rows\[0\] must be an object/],
    ['a row without an id', (d) => void ((d['rows'] as Record<string, unknown>[])[0]!['id'] = ''), /rows\[0\]\.id must be a non-empty string/],
    [
      'a duplicate row id',
      (d) => void ((d['rows'] as Record<string, unknown>[])[1]!['id'] = 't0'),
      /rows\[1\]\.id duplicates task t0/,
    ],
    [
      'a negative session count',
      (d) => void ((d['rows'] as Record<string, unknown>[])[0]!['sessions'] = -1),
      /rows\[0\]\.sessions must be an integer of at least 0/,
    ],
    [
      'more unique statements than sessions',
      (d) => void ((d['rows'] as Record<string, unknown>[])[0]!['uniqueStatements'] = 2),
      /rows\[0\]\.uniqueStatements cannot exceed sessions/,
    ],
    [
      'more unique contents than unique statements',
      (d) => void ((d['rows'] as Record<string, unknown>[])[0]!['contentUnique'] = 2),
      /rows\[0\]\.contentUnique cannot exceed uniqueStatements/,
    ],
    [
      'a negative char count',
      (d) => void ((d['rows'] as Record<string, unknown>[])[0]!['chars'] = -1),
      /rows\[0\]\.chars must be an integer of at least 0/,
    ],
    ['the wrong number of rows', (d) => void ((d['rows'] as unknown[]).pop()), /fixture\.rows must number 500 tasks/],
    [
      'a census task count that disagrees with the rows',
      (d) => void ((d['census'] as Record<string, unknown>)['tasks'] = 499),
      /fixture\.census\.tasks 499 does not match 500 rows/,
    ],
    [
      'more distinct statements than instances',
      (d) => void ((d['census'] as Record<string, unknown>)['statementDistinct'] = 501),
      /statementDistinct cannot exceed instances/,
    ],
    [
      'more distinct contents than statements',
      (d) => void ((d['census'] as Record<string, unknown>)['contentDistinct'] = 501),
      /contentDistinct cannot exceed statementDistinct/,
    ],
    [
      'a dataset named for another release',
      (d) => void ((d['dataset'] as Record<string, unknown>)['releaseSha256'] = '0'.repeat(64)),
      /is not the released LongMemEval-S fixture/,
    ],
    [
      'a dataset task count that disagrees with the rows',
      (d) => void ((d['dataset'] as Record<string, unknown>)['tasks'] = 499),
      /fixture\.dataset\.tasks 499 does not match 500 rows/,
    ],
    ['calls not an array', (d) => void (d['calls'] = {}), /fixture\.calls must be a non-empty array/],
    ['calls empty', (d) => void (d['calls'] = []), /fixture\.calls must be a non-empty array/],
    ['too few calls', (d) => void ((d['calls'] as unknown[]).pop()), /fixture\.calls must number 1006 calls/],
    ['a call that is not an object', (d) => void ((d['calls'] as unknown[])[0] = 1), /fixture\.calls\[0\] must be an object/],
    [
      'a call with zero prompt tokens',
      (d) => void ((d['calls'] as Record<string, unknown>[])[0]!['promptTokens'] = 0),
      /calls\[0\]\.promptTokens must be an integer of at least 1/,
    ],
    [
      'a call with negative cached tokens',
      (d) => void ((d['calls'] as Record<string, unknown>[])[0]!['cachedTokens'] = -1),
      /calls\[0\]\.cachedTokens must be an integer of at least 0/,
    ],
    [
      'a call whose cached tokens exceed its prompt tokens',
      (d) => void ((d['calls'] as Record<string, unknown>[])[0]!['cachedTokens'] = 10_000),
      /calls\[0\]\.cachedTokens cannot exceed promptTokens/,
    ],
    [
      'a call with zero chars',
      (d) => void ((d['calls'] as Record<string, unknown>[])[0]!['chars'] = 0),
      /calls\[0\]\.chars must be an integer of at least 1/,
    ],
    [
      'a call with negative completion tokens',
      (d) => void ((d['calls'] as Record<string, unknown>[])[0]!['completionTokens'] = -1),
      /calls\[0\]\.completionTokens must be an integer of at least 0/,
    ],
    ['coverage not an array', (d) => void (d['coverage'] = {}), /fixture\.coverage must be an array/],
    ['too few coverage rows', (d) => void ((d['coverage'] as unknown[]).pop()), /fixture\.coverage must number 22 rows/],
    [
      'a coverage row that is not an object',
      (d) => void ((d['coverage'] as unknown[])[0] = 1),
      /fixture\.coverage\[0\] must be an object/,
    ],
    [
      'a coverage row without an id',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[0]!['id'] = ''),
      /coverage\[0\]\.id must be a non-empty string/,
    ],
    [
      'a duplicate coverage id',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[1]!['id'] = 'c0'),
      /coverage\[1\]\.id duplicates c0/,
    ],
    [
      'a coverage row with an unknown class',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[0]!['taskClass'] = 'full'),
      /coverage\[0\]\.taskClass is unknown: full/,
    ],
    [
      'a coverage row whose recovered flag is not a boolean',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[0]!['recovered'] = 1),
      /coverage\[0\]\.recovered must be a boolean/,
    ],
    [
      'a coverage row with a negative baseline length',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[0]!['baselineChars'] = -1),
      /coverage\[0\]\.baselineChars must be an integer of at least 0/,
    ],
    [
      'a coverage row with a negative pack length',
      (d) => void ((d['coverage'] as Record<string, unknown>[])[0]!['packChars'] = -1),
      /coverage\[0\]\.packChars must be an integer of at least 0/,
    ],
    [
      'a pilot with zero tasks',
      (d) => void ((d['pilot'] as Record<string, unknown>)['tasks'] = 0),
      /fixture\.pilot\.tasks must be an integer of at least 1/,
    ],
    [
      'a pilot whose task count disagrees with the coverage rows',
      (d) => void ((d['pilot'] as Record<string, unknown>)['tasks'] = 21),
      /fixture\.pilot\.tasks 21 does not match 22 coverage rows/,
    ],
    [
      'a pilot whose matched count disagrees with the calls',
      (d) => void ((d['pilot'] as Record<string, unknown>)['promptsMatched'] = 1005),
      /fixture\.pilot\.promptsMatched 1005 does not match 1006 calls/,
    ],
    [
      'a dataset without a name',
      (d) => void ((d['dataset'] as Record<string, unknown>)['name'] = ''),
      /fixture\.dataset\.name must be a non-empty string/,
    ],
    [
      'a provenance without a record path',
      (d) => void ((d['provenance'] as Record<string, unknown>)['recordPath'] = ''),
      /provenance\.recordPath must be a non-empty string/,
    ],
    [
      'a provenance without a ledger sha',
      (d) => void ((d['provenance'] as Record<string, unknown>)['ledgerSha256'] = ''),
      /provenance\.ledgerSha256 must be a non-empty string/,
    ],
  ];

  it.each(bad)('refuses %s', (name, fn, pattern) => {
    if (name === 'a non-object') {
      expect(() => validateSharedIndexFixture(null)).toThrow(/fixture must be an object/);
      return;
    }
    expect(() => validateSharedIndexFixture(mutate(validFixture(), fn))).toThrow(pattern!);
  });

  it('checks pilot sessions and call objects before the join', () => {
    const noSessions = mutate(validFixture(), (d) => void ((d['pilot'] as Record<string, unknown>)['sessions'] = 0));
    expect(() => validateSharedIndexFixture(noSessions)).toThrow(/pilot\.sessions must be an integer of at least 1/);
  });
});

describe('buildSharedIndexRecord', () => {
  it('bills the synthetic fixture, keeps the coverage gate false and retires', () => {
    const record = buildSharedIndexRecord(validFixture(), SOURCE);
    expect(record.schema).toBe(LME_SHARED_SCHEMA);
    expect(record.metric).toBe(LME_SHARED_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.rates).toEqual({
      card: expect.any(String) as unknown,
      model: 'deepseek-flash',
      band: 'off_peak',
      cnyPerUsd: 7.2,
      rates: { miss: 0.15, hit: 0.003, out: 0.6 },
    });
    expect(record.census).toMatchObject({
      tasks: 500,
      instances: 500,
      statementDistinct: 500,
      contentDistinct: 200,
      statementShare: 0,
      contentShare: 0.6,
      charsTotal: 174_750,
      contentChars: 20_000,
      meanCharsPerInstance: 349.5,
      meanCharsPerContent: 100,
    });
    expect(record.calibration).toMatchObject({ calls: 1006, cachedTokens: 0 });
    expect(record.calibration.slope).toBeGreaterThan(1.9);
    expect(record.calibration.slope).toBeLessThan(2.1);
    expect(record.calibration.r2).toBeGreaterThan(0.95);
    expect(record.coverage).toMatchObject({
      coverageMisses: 22,
      recovered: 8,
      recoveredShare: 0.3636,
      recoveredByClass: { truncated: 2, unretGold: 2, unretOther: 2, numeric: 2 },
      baselineCorrect: 440,
      measuredCeilingTasks: 448,
      measuredCeilingRate: 0.896,
      classCeilingTasks: 462,
      classCeilingRate: 0.924,
      sotaTasks: 470,
      sotaRate: 0.94,
      gapToSotaTasks: -22,
      gapToSotaPp: -4.4,
    });
    expect(record.coverage.pack).toMatchObject({ tasks: 22, notesCharsMin: 2000, notesCharsMax: 2021 });
    expect(record.verdicts).toEqual({
      promptJoin: true,
      censusConsistent: true,
      calibrationGate: true,
      sharingGate: true,
      costGate: true,
      coverageGate: false,
    });
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('statement identity shares 0 of 500 extraction calls');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations.length).toBeGreaterThan(5);
    expect(record.bills.shared.calls).toBe(200);
    expect(record.bills.naive.calls).toBe(500);
    expect(record.bills.oracle.calls).toBe(1006);
  });

  it('flags an inconsistent census instead of trusting its globals', () => {
    const fixture = mutate(validFixture(), (d) => void ((d['census'] as Record<string, unknown>)['instances'] = 501));
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(record.verdicts.censusConsistent).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
  });

  it('flags a calibration whose fit misses the R2 floor', () => {
    const fixture = mutate(validFixture(), (d) => {
      const calls = d['calls'] as Record<string, number>[];
      for (const [index, call] of calls.entries()) call['promptTokens'] = 100 + ((index * 37) % 5000);
    });
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(record.verdicts.calibrationGate).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
  });

  it('flags a corpus whose content identities share less than the sharing floor', () => {
    const fixture = mutate(validFixture(), (d) => void ((d['census'] as Record<string, unknown>)['contentDistinct'] = 499));
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(record.verdicts.sharingGate).toBe(false);
    expect(record.census.contentShare).toBe(0.002);
  });

  it('flags a shared bill above the ceiling', () => {
    const fixture = mutate(validFixture(), (d) => {
      const census = d['census'] as Record<string, number>;
      census['contentChars'] = 60_000_000;
    });
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(record.bills.shared.fitsCeiling).toBe(false);
    expect(record.verdicts.costGate).toBe(false);
  });
});

describe('sharedOutcomeOf', () => {
  const all = {
    promptJoin: true,
    censusConsistent: true,
    calibrationGate: true,
    sharingGate: true,
    costGate: true,
    coverageGate: true,
  };

  it('proceeds only when every gate holds', () => {
    expect(sharedOutcomeOf(all)).toBe('proceed');
  });

  it.each(['promptJoin', 'censusConsistent', 'calibrationGate', 'costGate', 'coverageGate'] as const)(
    'retires when %s is false',
    (key) => {
      expect(sharedOutcomeOf({ ...all, [key]: false })).toBe('retire');
    },
  );

  it('does not gate on the sharing flag alone', () => {
    expect(sharedOutcomeOf({ ...all, sharingGate: false })).toBe('proceed');
  });
});

describe('checkSharedIndexRecord', () => {
  it('rebuilds the same record from the same fixture', () => {
    const fixture = validFixture();
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(() => checkSharedIndexRecord(record, fixture, SOURCE)).not.toThrow();
  });

  it('refuses a foreign schema, a moved source sha and a drifted number', () => {
    const fixture = validFixture();
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(() => checkSharedIndexRecord({ ...record, schema: 'other/1' }, fixture, SOURCE)).toThrow(/schema mismatch/);
    expect(() =>
      checkSharedIndexRecord(record, fixture, { ...SOURCE, sha256: 'e'.repeat(64) }),
    ).toThrow(/source sha256 mismatch/);
    const drifted = mutate(record, (d) => void ((d['bills'] as { shared: Record<string, unknown> }).shared['cny'] = 0));
    expect(() => checkSharedIndexRecord(drifted, fixture, SOURCE)).toThrow(/record drifted from inputs/);
  });
});

describe('sharedIndexLines', () => {
  it('prints one line per section with the registered numbers', () => {
    const record = buildSharedIndexRecord(validFixture(), SOURCE);
    const lines = sharedIndexLines(record);
    expect(lines.length).toBeGreaterThanOrEqual(8);
    expect(lines.join('\n')).toContain(`metric: ${LME_SHARED_METRIC}`);
    expect(lines.join('\n')).toContain('census: 500 tasks, 500 sessions');
    expect(lines.join('\n')).toContain('bill shared: 200 calls');
    expect(lines.join('\n')).toContain('verdict: outcome retire, dispatch false');
    expect(lines.join('\n')).toContain('cost: CNY 0, 0 calls');
  });
});

describe('the committed R519 ledger', () => {
  it('replays from its fixture and keeps every registered constant', () => {
    const fixtureText = readFileSync(repoRoot(LME_SHARED_FIXTURE_REL), 'utf8');
    const fixture = validateSharedIndexFixture(JSON.parse(fixtureText) as unknown);
    const record = buildSharedIndexRecord(fixture, SOURCE);
    expect(record.census.instances).toBe(23_854);
    expect(record.census.statementDistinct).toBe(23_854);
    expect(record.census.contentDistinct).toBe(19_540);
    expect(record.census.statementShare).toBe(0);
    expect(record.census.contentShare).toBe(0.1809);
    expect(record.bills.shared.fitsCeiling).toBe(false);
    expect(record.bills.oracle.fitsCeiling).toBe(true);
    expect(record.coverage.recovered).toBe(8);
    expect(record.coverage.measuredCeilingRate).toBe(0.896);
    expect(record.coverage.classCeilingRate).toBe(0.924);
    expect(record.verdict.outcome).toBe('retire');
    expect(LME_SHARED_GATES.armCeilingCny).toBe(6);
    expect(LME_SHARED_BASELINE_CNY).toBe(2.9952);
    expect(LME_SHARED_COVERAGE).toEqual(['truncated', 'unretGold', 'unretOther', 'numeric']);
    expect(record.verdicts.promptJoin).toBe(true);
    expect(record.verdicts.censusConsistent).toBe(true);
    expect(record.verdicts.calibrationGate).toBe(true);
    expect(record.verdicts.sharingGate).toBe(true);
  });
});

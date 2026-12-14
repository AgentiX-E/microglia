import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The replicate-aggregate command, run as a command: both grid layouts the record is written from,
 * the recompute, and every refusal a malformed grid or a hand-edited record meets before a reading.
 */

const BIN = 'packages/microglia/src/eval/bin/replicate-aggregate.ts';

const CORTEX = { kind: 'cortex', storage: 'SqliteStorage', admit: 0.5 };
const EMBEDDED = { kind: 'embedded', storage: 'MemoryJournal', admit: null };
const SAMPLING = { temperature: 0, seed: 300 };

type DocOptions = {
  readonly served?: number | string | null;
  readonly sampling?: unknown;
  readonly layer?: unknown;
  readonly model?: string | null;
};

function doc(pattern: string, arm: 'reference' | 'held' | 'live', options: DocOptions = {}): Record<string, unknown> {
  const rows = [...pattern].map((mark, index) => ({
    id: `t${String(index + 1)}`,
    passed_all: mark === '1',
    successes: mark === '1' ? 1 : 0,
    trials: 1,
  }));
  const tau2: Record<string, unknown> = {};
  if (options.sampling !== null) tau2['sampling'] = options.sampling ?? SAMPLING;
  if (options.layer !== undefined && options.layer !== null) tau2['memoryLayer'] = options.layer;
  const served = options.served === undefined ? (arm === 'reference' ? undefined : 1) : options.served;
  if (served !== undefined && served !== null) tau2['recall'] = { served };
  const document: Record<string, unknown> = {
    id: 'poc-l4',
    metrics: { pass4: 0.5, k: 1, tasks: rows.length },
    per_task: rows,
    tau2,
  };
  if (options.model !== null) document['model'] = options.model ?? 'deepseek/deepseek-flash';
  return document;
}

type GridSpec = {
  readonly reference: string;
  readonly held: string;
  readonly live: string;
  readonly shared?: DocOptions;
  readonly referenceOptions?: DocOptions;
  readonly heldOptions?: DocOptions;
  readonly liveOptions?: DocOptions;
};

function gridOptions(spec: GridSpec): Record<'reference' | 'held' | 'live', DocOptions> {
  // A shared layer describes the memory arms: the reference arm opens no store, so it only carries one
  // when a test sets referenceOptions.layer on purpose (to see the refusal).
  const { layer: memoryLayer, ...sharedWithoutLayer } = spec.shared ?? {};
  const held = memoryLayer === undefined ? {} : { layer: memoryLayer };
  return {
    reference: { ...sharedWithoutLayer, ...spec.referenceOptions },
    held: { ...sharedWithoutLayer, ...held, ...spec.heldOptions },
    live: { ...sharedWithoutLayer, ...held, ...spec.liveOptions },
  };
}

function writeGridDir(root: string, label: string, spec: GridSpec): string {
  const grid = join(root, label);
  const options = gridOptions(spec);
  for (const arm of ['reference', 'held', 'live'] as const) {
    const sub = arm === 'live' ? 'memory' : arm;
    const dir = join(grid, sub);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'poc-l4.json'), JSON.stringify(doc(spec[arm], arm, options[arm])));
  }
  return grid;
}

function writeGridPrefix(root: string, prefix: string, spec: GridSpec): string {
  const base = join(root, prefix);
  const options = gridOptions(spec);
  for (const arm of ['reference', 'held', 'live'] as const) {
    const suffix = arm === 'live' ? 'memory' : arm;
    writeFileSync(`${base}${suffix}.json`, JSON.stringify(doc(spec[arm], arm, options[arm])));
  }
  return base;
}

function run(args: readonly string[], dir: string): { code: number; out: string } {
  try {
    const out = execFileSync('npx', ['tsx', BIN, ...args], {
      encoding: 'utf8',
      env: { ...process.env, POC_RESULT_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return { code: 0, out };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

const TWO_GRIDS: readonly GridSpec[] = [
  { reference: '1001', held: '1100', live: '0111' },
  { reference: '1011', held: '0101', live: '1101' },
];

function writePair(dir: string, grids: readonly GridSpec[] = TWO_GRIDS): string[] {
  return grids.map((spec, index) => writeGridDir(dir, `replicate-${String(index + 1)}`, spec));
}

function writePairArgs(dir: string, grids: readonly GridSpec[] = TWO_GRIDS): string[] {
  return writePair(dir, grids).flatMap((grid) => ['--grid', grid]);
}

function recordPath(dir: string, name = 'poc-replicate-aggregate'): string {
  return join(dir, `${name}.json`);
}

function mutateRecord(dir: string, name: string, change: (record: Record<string, any>) => void): void {
  const path = recordPath(dir, name);
  const record = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
  change(record);
  writeFileSync(path, JSON.stringify(record));
}

describe('the replicate-aggregate command', () => {
  it('writes a record from directory-laid-out grids and recomputes it from its own rows', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = run([...writePairArgs(root), '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[aggregate] knowledge: reference -> held delta=-12.50pp');
    expect(written.out).toContain('single-mde=');
    expect(written.out).toContain('majority=n/a');
    expect(written.out).toContain('sampling=0|300 layer=none');
    expect(written.out).toContain('[aggregate] wrote');
    const record = JSON.parse(readFileSync(recordPath(out), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.replicate-aggregate/1');
    expect(record['id']).toBe('poc-replicate-aggregate');
    expect(record['configuration']).toEqual({
      model: 'deepseek/deepseek-flash',
      sampling: SAMPLING,
      memoryLayer: null,
    });
    expect(record['replicates']).toHaveLength(2);
    expect(record['replicates'][0].arms.reference.servedPacks).toBe(0);
    expect(record['replicates'][0].arms.held.servedPacks).toBe(1);
    expect(record['reading'].knowledge.deltaPp).toBeCloseTo(-12.5, 10);
    const checked = run(['--check'], out);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('[aggregate] poc-replicate-aggregate: the replicate aggregate recomputes to itself');
  });

  it('reads the prefix layout, accepts the cortex layer and computes the majority vote on an odd count', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const specs: GridSpec[] = [
      { reference: '1000', held: '0100', live: '0010', shared: { layer: CORTEX } },
      { reference: '0100', held: '0100', live: '0000', shared: { layer: CORTEX } },
      { reference: '0100', held: '0100', live: '0011', shared: { layer: CORTEX } },
    ];
    const args = specs.flatMap((spec, index) => [
      '--grid',
      writeGridPrefix(root, `r314-rep${String(index + 1)}-arm-`, spec),
    ]);
    // The reference arm carries no layer at all; drop the key the shared block set on it.
    const written = run([...args, '--record', 'poc-replicate-aggregate-r314', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('layer=cortex|SqliteStorage|0.5');
    expect(written.out).toContain('majority=');
    expect(written.out).not.toContain('majority=n/a');
    const record = JSON.parse(readFileSync(recordPath(out, 'poc-replicate-aggregate-r314'), 'utf8')) as Record<string, any>;
    expect(record['configuration'].memoryLayer).toEqual(CORTEX);
    expect(record['reading'].knowledge.majority.deltaPp).toBe(0);
    const checked = run(['--check', '--record', 'poc-replicate-aggregate-r314'], out);
    expect(checked.code).toBe(0);
  });

  it('accepts an embedded layer record, and a grid with no model, sampling or layer metadata', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const embedded = writePairArgs(root, [
      { reference: '1001', held: '1100', live: '0111', shared: { layer: EMBEDDED } },
      { reference: '1011', held: '0101', live: '1101', shared: { layer: EMBEDDED } },
    ]);
    const withLayer = run([...embedded, '--record', 'with-embedded', '--write'], out);
    expect(withLayer.code).toBe(0);
    expect(withLayer.out).toContain('layer=embedded|MemoryJournal|none');
    const plainRoot = join(root, 'plain');
    mkdirSync(plainRoot);
    const plain = writePairArgs(plainRoot, [
      { reference: '1001', held: '1100', live: '0111', shared: { model: null, sampling: null } },
      { reference: '1011', held: '0101', live: '1101', shared: { model: null, sampling: null } },
    ]);
    const written = run([...plain, '--record', 'plain', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('model=unstated sampling=none layer=none');
    const record = JSON.parse(readFileSync(recordPath(out, 'plain'), 'utf8')) as Record<string, any>;
    expect(record['configuration']).toEqual({ model: null, sampling: null, memoryLayer: null });
    expect(run(['--check', '--record', 'plain'], out).code).toBe(0);
  });

  it('refuses to check a record whose reading was edited, or one that is not there or not a record', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    expect(run([...writePairArgs(root), '--record', 'tamper', '--write'], out).code).toBe(0);
    mutateRecord(out, 'tamper', (record) => {
      record['reading'].knowledge.deltaPp = 99;
    });
    const edited = run(['--check', '--record', 'tamper'], out);
    expect(edited.code).toBe(1);
    expect(edited.out).toContain('does not recompute from its own rows');
    const missing = run(['--check', '--record', 'absent'], out);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('no reading at');
    writeFileSync(recordPath(out, 'not-json'), 'not json');
    expect(run(['--check', '--record', 'not-json'], out).out).toContain('no reading at');
    writeFileSync(recordPath(out, 'wrong-schema'), JSON.stringify({ schema: 'other/1' }));
    const wrong = run(['--check', '--record', 'wrong-schema'], out);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('is not a microglia.replicate-aggregate/1 record');
    writeFileSync(recordPath(out, 'few-reps'), JSON.stringify({ schema: 'microglia.replicate-aggregate/1', replicates: [] }));
    const few = run(['--check', '--record', 'few-reps'], out);
    expect(few.code).toBe(1);
    expect(few.out).toContain('no replicate rows');
  });

  it('refuses every malformed stored replicate a hand edit can write into the record', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    expect(run([...writePairArgs(root), '--record', 'base', '--write'], out).code).toBe(0);
    const valid = readFileSync(recordPath(out, 'base'), 'utf8');
    const cases: [string, (record: Record<string, any>) => void, RegExp][] = [
      ['no label', (r) => { r.replicates[0].label = ''; }, /has no label/],
      ['replicate not object', (r) => { r.replicates[0].arms = null; }, /arms is not an object/],
      ['served not number', (r) => { r.replicates[0].arms.held.servedPacks = 'x'; }, /malformed servedPacks/],
      ['negative served', (r) => { r.replicates[0].arms.held.servedPacks = -1; }, /malformed servedPacks/],
      ['empty tasks', (r) => { r.replicates[0].arms.held.tasks = []; }, /no per_task rows/],
      ['bad row', (r) => { r.replicates[0].arms.held.tasks[0].passed_all = 'yes'; }, /without a string id and boolean passed_all/],
      ['layers not object', (r) => { r.replicates[0].layers = null; }, /layers is not an object/],
      ['bad layer', (r) => { r.replicates[0].layers.held = { kind: 'cortex', storage: 'MemoryJournal', admit: 0.5 }; }, /neither an embedded MemoryJournal nor a cortex SqliteStorage record/],
      ['reference layer', (r) => { r.replicates[0].layers.reference = CORTEX; }, /reference arm opens no store, so it cannot carry a memory layer/],
      ['layer mismatch', (r) => { r.replicates[0].layers.live = CORTEX; }, /two memory arms report different memory layers/],
      ['model mismatch', (r) => { r.replicates[1].model = 'other/model'; }, /ran different models/],
      ['sampling mismatch', (r) => { r.replicates[1].sampling = { temperature: 0.5, seed: 300 }; }, /ran different sampling configurations/],
      ['bad stored sampling', (r) => { r.replicates[0].sampling = { temperature: 9, seed: 300 }; }, /replicate 'replicate-1':/],
    ];
    for (const [label, change, expected] of cases) {
      mutateRecord(out, 'base', change);
      const checked = run(['--check', '--record', 'base'], out);
      if (checked.code !== 1) throw new Error(`${label}: check accepted a malformed record`);
      if (!expected.test(checked.out)) throw new Error(`${label}: unexpected message: ${checked.out}`);
      // Restore the valid record for the next case.
      writeFileSync(recordPath(out, 'base'), valid);
    }
  });

  it('refuses mixed configurations and malformed documents before writing anything', () => {
    const out = mkdtempSync(join(tmpdir(), 'aggregate-out-'));
    const cases: [string, (root: string) => string[], RegExp][] = [
      [
        'grids with different sampling',
        (root) =>
          [
            { reference: '1001', held: '1100', live: '0111' },
            { reference: '1011', held: '0101', live: '1101', shared: { sampling: { temperature: 0.5, seed: 300 } } },
          ].flatMap((spec, index) => [
            '--grid',
            writeGridDir(root, `s${String(index)}`, spec as GridSpec),
          ]),
        /different sampling configurations/,
      ],
      [
        'grids with different models',
        (root) =>
          [
            { reference: '1001', held: '1100', live: '0111' },
            { reference: '1011', held: '0101', live: '1101', shared: { model: 'other/model' } },
          ].flatMap((spec, index) => ['--grid', writeGridDir(root, `m${String(index)}`, spec as GridSpec)]),
        /ran different models/,
      ],
      [
        'grids with different layers',
        (root) =>
          [
            { reference: '1001', held: '1100', live: '0111', shared: { layer: CORTEX } },
            { reference: '1011', held: '0101', live: '1101', shared: { layer: EMBEDDED } },
          ].flatMap((spec, index) => ['--grid', writeGridDir(root, `l${String(index)}`, spec as GridSpec)]),
        /ran different memory layers/,
      ],
      [
        'arms of one grid with different models',
        (root) => [
          '--grid',
          writeGridDir(root, 'am', {
            reference: '1001',
            held: '1100',
            live: '0111',
            heldOptions: { model: 'other/model' },
          }),
          '--grid',
          writeGridDir(root, 'am2', { reference: '1011', held: '0101', live: '1101' }),
        ],
        /its arms ran different models/,
      ],
      [
        'arms of one grid with different sampling',
        (root) => [
          '--grid',
          writeGridDir(root, 'as', {
            reference: '1001',
            held: '1100',
            live: '0111',
            liveOptions: { sampling: { temperature: 0.5, seed: 300 } },
          }),
          '--grid',
          writeGridDir(root, 'as2', { reference: '1011', held: '0101', live: '1101' }),
        ],
        /its arms ran different sampling configurations/,
      ],
      [
        'reference arm carrying a layer',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', referenceOptions: { layer: CORTEX } },
            { reference: '1011', held: '0101', live: '1101' },
          ]),
        /describes a layer it never used/,
      ],
      [
        'memory arms with different layers',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', heldOptions: { layer: CORTEX } },
            { reference: '1011', held: '0101', live: '1101', heldOptions: { layer: EMBEDDED }, liveOptions: { layer: EMBEDDED } },
          ]),
        /two memory arms report different memory layers/,
      ],
      [
        'missing served census',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', heldOptions: { served: null } },
            { reference: '1011', held: '0101', live: '1101' },
          ]),
        /carries no tau2\.recall\.served/,
      ],
      [
        'malformed served census',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', heldOptions: { served: -1 } },
            { reference: '1011', held: '0101', live: '1101' },
          ]),
        /malformed tau2\.recall\.served/,
      ],
      [
        'malformed memory layer',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', shared: { layer: { kind: 'cortex', storage: 'SqliteStorage', admit: 2 } } },
            { reference: '1011', held: '0101', live: '1101', shared: { layer: { kind: 'cortex', storage: 'SqliteStorage', admit: 2 } } },
          ]),
        /neither an embedded MemoryJournal nor a cortex SqliteStorage record/,
      ],
      [
        'malformed sampling block',
        (root) =>
          writePairArgs(root, [
            { reference: '1001', held: '1100', live: '0111', shared: { sampling: { temperature: 9, seed: 300 } } },
            { reference: '1011', held: '0101', live: '1101', shared: { sampling: { temperature: 9, seed: 300 } } },
          ]),
        /temperature/,
      ],
    ];
    cases.forEach(([label, build, expected], index) => {
      const root = mkdtempSync(join(tmpdir(), 'aggregate-bad-'));
      const result = run([...build(root), '--record', `bad-${String(index)}`, '--write'], out);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    });
  });

  it('refuses unreadable paths, non-object documents, malformed rows and missing arguments', () => {
    const out = mkdtempSync(join(tmpdir(), 'aggregate-args-'));
    const root = mkdtempSync(join(tmpdir(), 'aggregate-files-'));
    // Fewer than two grids and a flag with no value.
    expect(run(['--grid', 'only-one'], out).code).toBe(1);
    const noValue = run(['--grid'], out);
    expect(noValue.code).toBe(1);
    expect(noValue.out).toContain('--grid needs a directory or a file prefix');
    // A missing file with a prefix that never existed is read and refused.
    const missing = run(['--grid', join(root, 'a-'), '--grid', join(root, 'b-')], out);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read');
    // Non-object document, empty rows, malformed row, missing per_task.
    const writeRaw = (prefix: string, arm: 'reference' | 'held' | 'live', body: string): void => {
      const suffix = arm === 'live' ? 'memory' : arm;
      writeFileSync(`${prefix}${suffix}.json`, body);
    };
    const baseA = join(root, 'raw-a-');
    const baseB = join(root, 'raw-b-');
    for (const [prefix, spec] of [
      [baseA, { reference: '1001', held: '1100', live: '0111' }],
      [baseB, { reference: '1011', held: '0101', live: '1101' }],
    ] as const) {
      for (const arm of ['reference', 'held', 'live'] as const) {
        writeRaw(prefix, arm, JSON.stringify(doc(spec[arm], arm)));
      }
    }
    const args = ['--grid', baseA, '--grid', baseB];
    writeRaw(baseA, 'held', '[]');
    expect(run(args, out).out).toContain('is not an object');
    for (const [body, expected] of [
      [JSON.stringify({ per_task: [] }), /no per_task rows/],
      [JSON.stringify({ per_task: [{ id: 't1' }] }), /without a string id and boolean passed_all/],
      [JSON.stringify({ id: 'poc-l4' }), /no per_task rows/],
    ] as const) {
      writeRaw(baseA, 'held', body);
      const result = run(args, out);
      expect(result.code).toBe(1);
      expect(result.out).toMatch(expected);
    }
  });

  it('writes the default record name when none is given', () => {
    const root = mkdtempSync(join(tmpdir(), 'aggregate-default-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = run([...writePairArgs(root), '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('poc-replicate-aggregate.json');
    expect(run(['--check'], out).code).toBe(0);
  });
});

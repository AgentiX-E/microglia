import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The crossfit-arms command, run as a command: two folds tiling a corpus, the pooled reading, the
 * recompute, and every refusal a malformed fold, mixed configuration or hand-edited record meets.
 */

const BIN = 'packages/microglia/src/eval/bin/crossfit-arms.ts';
const CORTEX = { kind: 'cortex', storage: 'SqliteStorage', admit: 0.5 };
const EMBEDDED = { kind: 'embedded', storage: 'MemoryJournal', admit: null };
const SAMPLING = { temperature: 0, seed: 300 };

type DocOptions = {
  readonly served?: number | string | null;
  readonly sampling?: unknown;
  readonly layer?: unknown;
  readonly model?: string | null;
  readonly split?: unknown;
};

type FoldSpec = {
  readonly label: string;
  readonly ids: readonly string[];
  readonly learned: readonly string[];
  readonly reference: string;
  readonly held: string;
  readonly live: string;
  readonly shared?: DocOptions;
  readonly referenceOptions?: DocOptions;
  readonly heldOptions?: DocOptions;
  readonly liveOptions?: DocOptions;
};

function doc(spec: FoldSpec, arm: 'reference' | 'held' | 'live', options: DocOptions): Record<string, unknown> {
  const marks = spec[arm];
  const rows = spec.ids.map((id, index) => ({
    id,
    passed_all: marks[index] === '1',
    successes: marks[index] === '1' ? 1 : 0,
    trials: 4,
  }));
  const tau2: Record<string, unknown> = {};
  if (options.sampling !== null) tau2['sampling'] = options.sampling ?? SAMPLING;
  if (options.layer !== undefined && options.layer !== null) tau2['memoryLayer'] = options.layer;
  const served = options.served === undefined ? (arm === 'reference' ? undefined : 1) : options.served;
  if (served !== undefined && served !== null) tau2['recall'] = { served };
  // The reference arm opens no store, so like the driver it records an empty train half.
  if (options.split !== null) tau2['split'] = options.split ?? { train: arm === 'reference' ? [] : spec.learned, test: spec.ids };
  const document: Record<string, unknown> = {
    id: 'poc-l4',
    metrics: { pass4: 0.5, k: 4, tasks: rows.length },
    per_task: rows,
    tau2,
  };
  if (options.model !== null) document['model'] = options.model ?? 'deepseek/deepseek-flash';
  return document;
}

function optionsOf(spec: FoldSpec): Record<'reference' | 'held' | 'live', DocOptions> {
  const { layer: memoryLayer, ...sharedWithoutLayer } = spec.shared ?? {};
  const memory = memoryLayer === undefined ? {} : { layer: memoryLayer };
  return {
    reference: { ...sharedWithoutLayer, ...spec.referenceOptions },
    held: { ...sharedWithoutLayer, ...memory, ...spec.heldOptions },
    live: { ...sharedWithoutLayer, ...memory, ...spec.liveOptions },
  };
}

function writeFoldDir(root: string, spec: FoldSpec): string {
  const dir = join(root, spec.label);
  const options = optionsOf(spec);
  for (const arm of ['reference', 'held', 'live'] as const) {
    const sub = arm === 'live' ? 'memory' : arm;
    mkdirSync(join(dir, sub), { recursive: true });
    writeFileSync(join(dir, sub, 'poc-l4.json'), JSON.stringify(doc(spec, arm, options[arm])));
  }
  return dir;
}

function writeFoldPrefix(root: string, spec: FoldSpec): string {
  const base = join(root, `${spec.label}-`);
  const options = optionsOf(spec);
  for (const arm of ['reference', 'held', 'live'] as const) {
    const suffix = arm === 'live' ? 'memory' : arm;
    writeFileSync(`${base}${suffix}.json`, JSON.stringify(doc(spec, arm, options[arm])));
  }
  return base;
}

/**
 * Run the command asynchronously: each call boots a tsx process, and the twenty-odd cases this
 * file drives used to block the worker for close to a minute with `execFileSync`, which starved
 * vitest's progress RPC and ended a fully passing run with `Timeout calling "onTaskUpdate"`.
 */
function run(args: readonly string[], dir: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      'npx',
      ['tsx', BIN, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, POC_RESULT_DIR: dir },
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, out: stdout });
          return;
        }
        const status = typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : -1;
        resolve({ code: status, out: `${stdout ?? ''}${stderr ?? ''}` });
      },
    );
  });
}

const OFFICIAL: FoldSpec = {
  label: 'official',
  ids: ['t1', 't2'],
  learned: ['t3', 't4'],
  reference: '10',
  held: '11',
  live: '01',
};
const SWAPPED: FoldSpec = {
  label: 'swapped',
  ids: ['t3', 't4'],
  learned: ['t1', 't2'],
  reference: '10',
  held: '11',
  live: '01',
};

function writePair(root: string, official: FoldSpec = OFFICIAL, swapped: FoldSpec = SWAPPED): string[] {
  return [
    '--fold',
    `${official.label}=${writeFoldDir(root, official)}`,
    '--fold',
    `${swapped.label}=${writeFoldDir(root, swapped)}`,
  ];
}

function recordPath(dir: string, name = 'poc-crossfit-arms'): string {
  return join(dir, `${name}.json`);
}

function mutateRecord(dir: string, name: string, change: (record: Record<string, any>) => void): void {
  const path = recordPath(dir, name);
  const record = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
  change(record);
  writeFileSync(path, JSON.stringify(record));
}

describe('the crossfit-arms command', () => {
  it('pools two folds from directory layouts and recomputes the reading from its own rows', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crossfit-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = await run([...writePair(root), '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[crossfit] folds=2 tasks=4/4 complete=yes learned=4 unseen=0 agree=true/true/true');
    expect(written.out).toContain("fold 'official': tasks=2 knowledge=50.00pp selection=-50.00pp net=0.00pp");
    expect(written.out).toContain('[crossfit] pooled knowledge (reference -> held): delta=50.00pp');
    expect(written.out).toContain('[crossfit] pooled selection (held -> live): delta=-50.00pp');
    expect(written.out).toContain('sampling=0|300 layer=none');
    expect(written.out).toContain('[crossfit] wrote');
    const record = JSON.parse(readFileSync(recordPath(out), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.crossfit-arms/1');
    expect(record['id']).toBe('poc-crossfit-arms');
    expect(record['configuration']).toEqual({ model: 'deepseek/deepseek-flash', sampling: SAMPLING, memoryLayer: null });
    expect(record['folds']).toHaveLength(2);
    expect(record['folds'][0].learned).toEqual(['t3', 't4']);
    expect(record['reading'].tasks).toBe(4);
    expect(record['reading'].knowledge.deltaPp).toBeCloseTo(50, 10);
    const checked = await run(['--check'], out);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('[crossfit] poc-crossfit-arms: the cross-fit recomputes to itself');
  });

  it('reads prefix layouts, accepts a cortex layer and writes to a named record', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crossfit-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const args = [
      '--fold',
      `official=${writeFoldPrefix(root, { ...OFFICIAL, shared: { layer: CORTEX } })}`,
      '--fold',
      `swapped=${writeFoldPrefix(root, { ...SWAPPED, shared: { layer: CORTEX } })}`,
    ];
    const written = await run([...args, '--record', 'poc-crossfit-arms-r315', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('layer=cortex|SqliteStorage|0.5');
    const record = JSON.parse(readFileSync(recordPath(out, 'poc-crossfit-arms-r315'), 'utf8')) as Record<string, any>;
    expect(record['configuration'].memoryLayer).toEqual(CORTEX);
    expect((await run(['--check', '--record', 'poc-crossfit-arms-r315'], out)).code).toBe(0);
  });

  it('accepts embedded layers and folds with no model, sampling or layer metadata', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crossfit-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const plainRoot = join(root, 'plain');
    mkdirSync(plainRoot);
    const plain = await run(
      [
        ...writePair(plainRoot, { ...OFFICIAL, shared: { model: null, sampling: null } }, { ...SWAPPED, shared: { model: null, sampling: null } }),
        '--record',
        'plain',
        '--write',
      ],
      out,
    );
    expect(plain.code).toBe(0);
    expect(plain.out).toContain('model=unstated sampling=none layer=none');
    const record = JSON.parse(readFileSync(recordPath(out, 'plain'), 'utf8')) as Record<string, any>;
    expect(record['configuration']).toEqual({ model: null, sampling: null, memoryLayer: null });
    const embeddedRoot = join(root, 'embedded');
    mkdirSync(embeddedRoot);
    const embedded = await run(
      [
        ...writePair(embeddedRoot, { ...OFFICIAL, shared: { layer: EMBEDDED } }, { ...SWAPPED, shared: { layer: EMBEDDED } }),
        '--record',
        'embedded',
        '--write',
      ],
      out,
    );
    expect(embedded.out).toContain('layer=embedded|MemoryJournal|none');
    expect((await run(['--check', '--record', 'plain'], out)).code).toBe(0);
  });

  it('refuses to check a record that is edited, absent, malformed or of the wrong schema', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crossfit-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    expect((await run([...writePair(root), '--record', 'tamper', '--write'], out)).code).toBe(0);
    mutateRecord(out, 'tamper', (record) => {
      record['reading'].knowledge.deltaPp = 99;
    });
    const edited = await run(['--check', '--record', 'tamper'], out);
    expect(edited.code).toBe(1);
    expect(edited.out).toContain('does not recompute from its own rows');
    expect((await run(['--check', '--record', 'absent'], out)).out).toContain('no reading at');
    writeFileSync(recordPath(out, 'not-json'), 'not json');
    expect((await run(['--check', '--record', 'not-json'], out)).out).toContain('no reading at');
    writeFileSync(recordPath(out, 'wrong-schema'), JSON.stringify({ schema: 'other/1' }));
    const wrong = await run(['--check', '--record', 'wrong-schema'], out);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('is not a microglia.crossfit-arms/1 record');
    writeFileSync(recordPath(out, 'few-folds'), JSON.stringify({ schema: 'microglia.crossfit-arms/1', folds: [] }));
    const few = await run(['--check', '--record', 'few-folds'], out);
    expect(few.code).toBe(1);
    expect(few.out).toContain('no fold rows');
  });

  it('refuses every malformed stored fold a hand edit can write into the record', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crossfit-bin-'));
    const out = join(root, 'out');
    mkdirSync(out);
    expect((await run([...writePair(root), '--record', 'base', '--write'], out)).code).toBe(0);
    const valid = readFileSync(recordPath(out, 'base'), 'utf8');
    const cases: [string, (record: Record<string, any>) => void, RegExp][] = [
      ['no label', (r) => { r.folds[0].label = ''; }, /has no label/],
      ['bad learned', (r) => { r.folds[0].learned = [1]; }, /malformed learned list/],
      ['arms not object', (r) => { r.folds[0].arms = null; }, /arms is not an object/],
      ['served not number', (r) => { r.folds[0].arms.held.servedPacks = 'x'; }, /malformed servedPacks/],
      ['empty tasks', (r) => { r.folds[0].arms.held.tasks = []; }, /no per_task rows/],
      ['bad row', (r) => { r.folds[0].arms.held.tasks[0].passed_all = 'yes'; }, /without a string id and boolean passed_all/],
      ['layers not object', (r) => { r.folds[0].layers = null; }, /layers is not an object/],
      ['bad layer', (r) => { r.folds[0].layers.held = { kind: 'cortex', storage: 'MemoryJournal', admit: 0.5 }; }, /neither an embedded MemoryJournal nor a cortex SqliteStorage record/],
      ['reference layer', (r) => { r.folds[0].layers.reference = CORTEX; }, /reference arm opens no store, so it cannot carry a memory layer/],
      ['layer mismatch', (r) => { r.folds[0].layers.live = CORTEX; }, /two memory arms report different memory layers/],
      ['model mismatch', (r) => { r.folds[1].model = 'other/model'; }, /ran different models/],
      ['sampling mismatch', (r) => { r.folds[1].sampling = { temperature: 0.5, seed: 300 }; }, /ran different sampling configurations/],
      ['bad stored sampling', (r) => { r.folds[0].sampling = { temperature: 9, seed: 300 }; }, /fold 'official':/],
      ['leak in stored fold', (r) => { r.folds[0].learned = ['t1']; }, /evaluates 1 task\(s\) its store learned from/],
      ['task answered twice', (r) => { r.folds[1].arms.held.tasks[0].id = 't1'; r.folds[1].arms.live.tasks[0].id = 't1'; r.folds[1].arms.reference.tasks[0].id = 't1'; r.folds[1].arms.held.tasks[1].id = 't1'; r.folds[1].arms.live.tasks[1].id = 't1'; r.folds[1].arms.reference.tasks[1].id = 't1'; }, /more than once/],
    ];
    for (const [label, change, expected] of cases) {
      mutateRecord(out, 'base', change);
      const checked = await run(['--check', '--record', 'base'], out);
      if (checked.code !== 1) throw new Error(`${label}: check accepted a malformed record`);
      if (!expected.test(checked.out)) throw new Error(`${label}: unexpected message: ${checked.out}`);
      writeFileSync(recordPath(out, 'base'), valid);
    }
  });

  it('refuses mixed configurations and malformed fold documents before writing anything', async () => {
    const out = mkdtempSync(join(tmpdir(), 'crossfit-out-'));
    const cases: [string, (root: string) => string[], RegExp][] = [
      [
        'different sampling across folds',
        (root) => writePair(root, OFFICIAL, { ...SWAPPED, shared: { sampling: { temperature: 0.5, seed: 300 } } }),
        /different sampling configurations/,
      ],
      [
        'different models across folds',
        (root) => writePair(root, OFFICIAL, { ...SWAPPED, shared: { model: 'other/model' } }),
        /ran different models/,
      ],
      [
        'different layers across folds',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, shared: { layer: CORTEX } },
            { ...SWAPPED, shared: { layer: EMBEDDED } },
          ),
        /ran different memory layers/,
      ],
      [
        'arms with different models',
        (root) =>
          writePair(root, { ...OFFICIAL, heldOptions: { model: 'other/model' } }, SWAPPED),
        /its arms ran different models/,
      ],
      [
        'arms with different sampling',
        (root) =>
          writePair(root, { ...OFFICIAL, liveOptions: { sampling: { temperature: 0.5, seed: 300 } } }, SWAPPED),
        /its arms ran different sampling configurations/,
      ],
      [
        'arms with different learned halves',
        (root) => writePair(root, { ...OFFICIAL, heldOptions: { split: { train: ['t3'], test: ['t1', 't2'] } } }, SWAPPED),
        /different learned halves/,
      ],
      [
        'reference armed with a different learned half',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, referenceOptions: { split: { train: ['t3'], test: ['t1', 't2'] } } },
            SWAPPED,
          ),
        /reference arm states a different learned half/,
      ],
      [
        'reference arm carrying a layer',
        (root) => writePair(root, { ...OFFICIAL, referenceOptions: { layer: CORTEX } }, SWAPPED),
        /describes a layer it never used/,
      ],
      [
        'memory arms with different layers',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, heldOptions: { layer: CORTEX }, liveOptions: { layer: EMBEDDED } },
            SWAPPED,
          ),
        /two memory arms report different memory layers/,
      ],
      [
        'missing served census',
        (root) => writePair(root, { ...OFFICIAL, heldOptions: { served: null } }, SWAPPED),
        /carries no tau2\.recall\.served/,
      ],
      [
        'malformed served census',
        (root) => writePair(root, { ...OFFICIAL, heldOptions: { served: -1 } }, SWAPPED),
        /malformed tau2\.recall\.served/,
      ],
      [
        'malformed memory layer',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, shared: { layer: { kind: 'cortex', storage: 'SqliteStorage', admit: 2 } } },
            { ...SWAPPED, shared: { layer: { kind: 'cortex', storage: 'SqliteStorage', admit: 2 } } },
          ),
        /neither an embedded MemoryJournal nor a cortex SqliteStorage record/,
      ],
      [
        'malformed sampling block',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, shared: { sampling: { temperature: 9, seed: 300 } } },
            { ...SWAPPED, shared: { sampling: { temperature: 9, seed: 300 } } },
          ),
        /temperature/,
      ],
      [
        'missing split metadata',
        (root) => writePair(root, { ...OFFICIAL, shared: { split: null } }, SWAPPED),
        /carries no tau2\.split/,
      ],
      [
        'bad split block',
        (root) => writePair(root, { ...OFFICIAL, shared: { split: [] } }, SWAPPED),
        /tau2\.split is not an object/,
      ],
      [
        'empty learned list',
        (root) => writePair(root, { ...OFFICIAL, shared: { split: { train: [], test: ['t1', 't2'] } } }, SWAPPED),
        /tau2\.split\.train is not a non-empty list of task ids/,
      ],
      [
        'scored tasks are not the test half',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, shared: { split: { train: ['t3', 't4'], test: ['t1', 't9'] } } },
            SWAPPED,
          ),
        /the scored tasks are not the split's test half/,
      ],
      [
        'leak inside a fold',
        (root) =>
          writePair(
            root,
            { ...OFFICIAL, shared: { split: { train: ['t1', 't4'], test: ['t1', 't2'] } } },
            SWAPPED,
          ),
        /evaluates 1 task\(s\) its store learned from/,
      ],
      [
        'corpus differs across folds',
        (root) =>
          writePair(
            root,
            OFFICIAL,
            { ...SWAPPED, ids: ['t3'], reference: '1', held: '1', live: '1', learned: ['t1', 't2'] },
          ),
        /describes a different corpus/,
      ],
    ];
    for (const [index, [label, build, expected]] of cases.entries()) {
      const root = mkdtempSync(join(tmpdir(), 'crossfit-bad-'));
      const result = await run([...build(root), '--record', `bad-${String(index)}`, '--write'], out);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    }
  }, 120_000);

  it('refuses unreadable paths, malformed documents and missing fold arguments', async () => {
    const out = mkdtempSync(join(tmpdir(), 'crossfit-args-'));
    const root = mkdtempSync(join(tmpdir(), 'crossfit-files-'));
    expect((await run(['--fold', 'one=only'], out)).out).toContain('a cross-fit needs at least two --fold arguments, read 1');
    const noValue = await run(['--fold'], out);
    expect(noValue.code).toBe(1);
    expect(noValue.out).toContain('--fold needs a label and a directory or file prefix');
    const noSeparator = await run(['--fold', 'nope'], out);
    expect(noSeparator.code).toBe(1);
    expect(noSeparator.out).toContain("--fold 'nope' needs a label and a directory or file prefix");
    const emptyLabel = await run(['--fold', '=path'], out);
    expect(emptyLabel.code).toBe(1);
    expect(emptyLabel.out).toContain('needs a label and a directory or file prefix');
    const missing = await run(['--fold', `a=${join(root, 'a-')}`, '--fold', `b=${join(root, 'b-')}`], out);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read');
    // Malformed documents: non-object, no rows, bad row, non-object tau2.
    const base = join(root, 'raw-');
    const spec: FoldSpec = { ...OFFICIAL, label: 'raw' };
    const options = optionsOf(spec);
    const writeRaw = (arm: 'reference' | 'held' | 'live', body: string): void => {
      const suffix = arm === 'live' ? 'memory' : arm;
      writeFileSync(`${base}${suffix}.json`, body);
    };
    for (const arm of ['reference', 'held', 'live'] as const) writeRaw(arm, JSON.stringify(doc(spec, arm, options[arm])));
    const second = writeFoldDir(root, { ...SWAPPED, label: 'second' });
    const args = ['--fold', `raw=${base}`, '--fold', `second=${second}`];
    writeRaw('reference', '[]');
    expect((await run(args, out)).out).toContain('is not an object');
    for (const arm of ['reference', 'held', 'live'] as const) writeRaw(arm, JSON.stringify(doc(spec, arm, options[arm])));
    writeRaw('reference', JSON.stringify({ per_task: [] }));
    expect((await run(args, out)).out).toContain('carries no per_task rows');
    writeRaw('reference', JSON.stringify({ per_task: [{ id: 't1' }] }));
    expect((await run(args, out)).out).toContain('without a string id and boolean passed_all');
    // A non-object tau2 and a non-object memory layer are refused by the document reader.
    const withTau2 = doc(spec, 'reference', options['reference']);
    writeRaw('reference', JSON.stringify(withTau2));
    const broken = JSON.parse(JSON.stringify(withTau2)) as Record<string, any>;
    broken['tau2'] = [];
    writeRaw('reference', JSON.stringify(broken));
    expect((await run(args, out)).out).toContain('tau2 is not an object');
  }, 120_000);
});

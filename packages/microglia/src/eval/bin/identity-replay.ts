/**
 * R298: run the *real* write path over the recorded packs under two identities, and export both stores.
 *
 * R297 priced the family key as a pure function: it grouped the injected texts by key and replayed four
 * admission rules over the groups. That measures the unit, but not the write path — and R298 changed the
 * write path, so the two can no longer be assumed equal. This harness distils the same recordings twice,
 * once with `identity: 'statement'` and once with `identity: 'family'`, and writes both stores out with
 * the variant list of each item, so a reader can score them with the same rules the R297 report used.
 *
 * Deliberately not measured here: the packs' outcomes. They belong to the case, not to the item, and the
 * joiner is in `experiments/r298/identity_replay.py` where the same rules already live.
 *
 * Cost: zero model calls. The interpreter is the recording itself.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  loadRecording,
  replayArm,
  type RecordedCase,
  type RecordingDocument,
  type ReplayArmSpec,
} from '../recording-store.js';
import { repoRoot } from './lib.js';

const TERMS = { task: 'bird.answer', namespace: 'bird' } as const;

const REPO = repoRoot('.');
const RESULT_DIR = join(REPO, 'eval', 'results');
const OUT = join(REPO, 'eval', 'results', 'r298-identity.json');

function load(file: string, stride: number): readonly RecordedCase[] {
  return loadRecording(
    JSON.parse(readFileSync(join(RESULT_DIR, file), 'utf8')) as RecordingDocument,
    stride,
  );
}

async function main(): Promise<void> {
  const folds: Record<string, unknown> = {};
  for (const [name, file, stride] of [
    ['dev', 'poc-sota-bird-dev.json', 1],
    ['train', 'poc-sota-bird-train.json', 5],
  ] as const) {
    const cases = load(file, stride);
    const specs: readonly ReplayArmSpec[] = [
      { name: 'statement', identity: 'statement', terms: TERMS },
      { name: 'family', identity: 'family', terms: TERMS },
      // The shape-only arm R297 replayed: the key decides and the wording guard is off. It is the only
      // way to say what the guard costs rather than assert that it is worth its price.
      { name: 'family_shape_only', identity: 'family', mergeFloor: 0, terms: TERMS },
    ];
    const arms: Record<string, unknown> = {};
    for (const spec of specs) {
      const result = await replayArm(cases, spec);
      arms[spec.name] = {
        items: result.items.length,
        retired: result.retired,
        merged: result.report.merged,
        mergedWording: result.report.mergedWording,
        created: result.report.created,
        store: result.items,
      };
      process.stderr.write(
        `${name}/${spec.name}: items=${String(result.items.length)} ` +
          `mergedWording=${String(result.report.mergedWording)}\n`,
      );
    }
    folds[name] = {
      n: cases.length,
      texts: cases.reduce((sum, entry) => sum + entry.texts.length, 0),
      stride,
      arms,
    };
  }

  const report = {
    schema: 'microglia/r298/identity-replay/1',
    note:
      'the product write path over recorded packs; scoring lives in experiments/r298/identity_replay.py, ' +
      'and both arms differ only in `identity`',
    generator: 'packages/microglia/src/eval/bin/identity-replay.ts',
    folds,
  };
  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${OUT}\n`);
}

await main();

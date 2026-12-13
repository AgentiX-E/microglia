/**
 * R297 - the family key's parity fixture, read from the same file the independent Python reader reads.
 *
 * A second implementation is only worth having if it is checked against the first on inputs that were
 * chosen to break it: a payload whose paths differ only in nesting, a payload with no paths, a claim on
 * another schema, a polarity that is and is not declared. Those are the ten vectors in
 * `eval/fixtures/family-vectors.json`, and both readers assert the recorded key rather than each other.
 *
 * The direction matters. Asserting `ts(input) === py(input)` would pass when both are wrong together;
 * asserting against a committed expectation means a change to either has to be justified by editing the
 * fixture, which is a reviewable act.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DistillCandidate } from '../../protocol/index.js';
import { familyKeyOf, payloadShapeOf } from '../family.js';

const ROOT = new URL('../../../../../', import.meta.url);

type Vector = {
  readonly name: string;
  readonly input: Pick<DistillCandidate, 'namespace' | 'kind' | 'scope'> & {
    readonly polarity?: DistillCandidate['polarity'];
    readonly payload?: NonNullable<DistillCandidate['payload']>;
  };
  readonly payloadShape: string;
  readonly key: string;
};

const document = JSON.parse(readFileSync(new URL('eval/fixtures/family-vectors.json', ROOT), 'utf8')) as {
  readonly schema: string;
  readonly vectors: readonly Vector[];
};

describe('family key vectors', () => {
  it('declares the schema a reader must understand before using them', () => {
    expect(document.schema).toBe('microglia/family-vectors/1');
  });

  it('covers the cases that separate the key from the sentence', () => {
    const names = document.vectors.map((vector) => vector.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'minimal',
        'schema',
        'polarity-pass',
        'polarity-repair',
        'payload-none',
        'payload-empty',
        'payload-nested-array',
      ]),
    );
  });

  it.each(document.vectors.map((vector) => [vector.name, vector] as const))(
    'recomputes %s to the committed key',
    (_name, vector) => {
      expect(familyKeyOf(vector.input)).toBe(vector.key);
      expect(payloadShapeOf(vector.input.payload)).toBe(vector.payloadShape);
    },
  );
});

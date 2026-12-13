/**
 * The aggregate screen, as published.
 *
 * Two things have to stay true for R300's argument to hold: the partition must have one sign in both
 * folds, and the screen must leave enough of the store to serve. The first is the evidence; the second is
 * the price. A change that improves the served population by serving almost nobody is not a fix.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../../../../', import.meta.url);

type Cell = {
  readonly cases: number;
  readonly helped: number;
  readonly harmed: number;
  readonly deltaPp: number;
  readonly baselineAccuracy: number;
};

type Fold = {
  readonly cases: number;
  readonly statements: number;
  readonly markers: Record<string, { readonly hits: number; readonly share: number }>;
  readonly partitions: Record<string, { readonly agg: Cell; readonly rest: Cell }>;
  readonly packs: Record<string, { readonly before: Record<string, number>; readonly after: Record<string, number> }>;
  readonly stores: Record<string, { readonly items: number; readonly active: number; readonly rejected: number }>;
  readonly wideStore: { readonly items: number; readonly covered: number; readonly recordedDeltaPp: number };
};

type Committed = {
  readonly schema: string;
  readonly markers: { readonly narrow: string; readonly wide: string };
  readonly folds: Record<string, Fold>;
};

const committed = JSON.parse(
  readFileSync(new URL('experiments/r300/aggregate-screen.json', ROOT), 'utf8'),
) as Committed;

describe('the aggregate screen reading', () => {
  it('declares the schema it was written under', () => {
    expect(committed.schema).toBe('microglia/r300/aggregate-screen/1');
  });

  it('publishes both markers, so a reader can see the shipped predicate and the wide one', () => {
    expect(committed.markers.narrow).toBe('\\b(count|sum|avg|min|max)\\b');
    expect(committed.markers.wide).toContain('average');
    expect(committed.markers.wide).toContain('maximum');
  });

  it('covers both folds', () => {
    expect(Object.keys(committed.folds).sort()).toEqual(['dev', 'train']);
  });

  it('finds the aggregate half damaged in both folds and under both markers', () => {
    for (const fold of ['dev', 'train'] as const) {
      for (const marker of ['narrow', 'wide'] as const) {
        const cell = committed.folds[fold]?.partitions[marker];
        expect(cell?.agg.deltaPp ?? 0).toBeLessThan(-1);
        expect(cell?.rest.deltaPp ?? -1).toBeGreaterThan(0);
      }
    }
  });

  it('shows the loss is not difficulty: the aggregate half answers at least as well without memory', () => {
    for (const fold of ['dev', 'train'] as const) {
      const cell = committed.folds[fold]?.partitions['narrow'];
      expect(cell?.agg.baselineAccuracy ?? 0).toBeGreaterThan(cell?.rest.baselineAccuracy ?? 1);
    }
  });

  it('ships a predicate that catches 29% of dev statements and misses the prose forms', () => {
    expect(committed.folds['dev']?.markers['narrow']?.hits).toBe(20);
    expect(committed.folds['dev']?.markers['wide']?.hits).toBe(27);
    expect(committed.folds['dev']?.statements).toBe(68);
  });

  it('withdraws a third of the dev store and keeps nine tenths of the corpus served', () => {
    const store = committed.folds['dev']?.stores['narrow'];
    expect(store?.items).toBe(120);
    expect(store?.active).toBe(120);
    expect(store?.rejected).toBe(1008);
  });

  it('says what it does to the pack, because content and dose are two changes at once', () => {
    const packs = committed.folds['dev']?.packs['narrow'];
    // 97 dev questions were served exactly one item; the screen empties 137, so 35 of those lost their
    // only item and the rest came from two-item packs that held two aggregates.
    expect(packs?.before['1']).toBe(97);
    expect(packs?.after['0']).toBe(137);
    expect(packs?.after['1']).toBe(831);
    expect(packs?.after['2']).toBe(566);
  });

  it('keeps the wide marker as a price rather than a proposal, and prices it', () => {
    const wide = committed.folds['dev']?.wideStore;
    expect(wide?.items).toBe(83);
    expect(wide?.covered).toBe(1062);
  });
});

import { describe, expect, it } from 'vitest';
import {
  BACKFLOW_REASONS,
  BACKFLOW_REPORT_SCHEMA,
  BACKFLOW_SCHEMA,
  adjudicateBackflow,
  backflowDigestOf,
  backflowLines,
  type BackflowAudit,
  type BackflowCandidate,
} from '../backflow.js';

const SUITE = 'a'.repeat(16);
const OTHER_SUITE = 'b'.repeat(16);

type Content = Pick<BackflowCandidate, 'task' | 'input' | 'expected' | 'oracle' | 'emptyPatch'>;

function content(overrides: Partial<Content> = {}): Content {
  return {
    task: 'table',
    input: 'which row is the largest?',
    expected: 'row 7',
    oracle: 'row 7',
    emptyPatch: '',
    ...overrides,
  };
}

function candidate(
  id: string,
  overrides: {
    readonly content?: Partial<Content>;
    readonly holdout?: boolean;
    readonly exposed?: boolean;
    readonly suite?: string;
    readonly digest?: string;
  } = {},
): BackflowCandidate {
  const payload = content(overrides.content);
  return {
    id,
    ...payload,
    holdout: overrides.holdout ?? false,
    provenance: {
      runId: 'run-1',
      model: 'model-1',
      suiteRevision: overrides.suite ?? SUITE,
      contentDigest: overrides.digest ?? backflowDigestOf(payload),
      exposedInEval: overrides.exposed ?? false,
    },
  };
}

function document(
  candidates: readonly BackflowCandidate[],
  options: { readonly holdoutDigests?: readonly string[]; readonly exposedDigests?: readonly string[] } = {},
): Record<string, unknown> {
  return {
    schema: BACKFLOW_SCHEMA,
    id: 'doc-1',
    release: {
      suiteRevision: SUITE,
      holdoutDigests: options.holdoutDigests ?? [],
      exposedDigests: options.exposedDigests ?? [],
    },
    candidates,
  };
}

function rowOf(audit: BackflowAudit, id: string): BackflowAudit['rows'][number] {
  const row = audit.rows.find((entry) => entry.id === id);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row;
}

describe('adjudicateBackflow', () => {
  it('admits a clean batch and reports zero interception with a Wilson interval', () => {
    const payload = content();
    const audit = adjudicateBackflow(
      document([candidate('c1', { content: { input: 'first' } }), candidate('c2', { content: { input: 'second' } })]),
    );
    expect(audit.schema).toBe(BACKFLOW_REPORT_SCHEMA);
    expect(audit.id).toBe('doc-1');
    expect(audit.totals.candidates).toBe(2);
    expect(audit.totals.admitted).toBe(2);
    expect(audit.totals.rejected).toBe(0);
    expect(audit.totals.interceptionRate).toBe(0);
    expect(audit.totals.wilsonLow).toBe(0);
    expect(audit.totals.wilsonHigh).toBeGreaterThan(0.5);
    expect(audit.reasons.map((entry) => entry.reason)).toEqual([...BACKFLOW_REASONS]);
    expect(audit.reasons.every((entry) => entry.count === 0)).toBe(true);
    expect(audit.rows).toEqual([
      { id: 'c1', digest: backflowDigestOf({ ...payload, input: 'first' }), verdict: 'admit', reason: null },
      { id: 'c2', digest: backflowDigestOf({ ...payload, input: 'second' }), verdict: 'admit', reason: null },
    ]);
  });

  it('rejects holdout-flagged candidates and content whose digest is registered as holdout', () => {
    const flagged = candidate('flagged', { content: { input: 'a' }, holdout: true });
    const digested = candidate('digested', { content: { input: 'b' } });
    const audit = adjudicateBackflow(
      document([flagged, digested], {
        holdoutDigests: [backflowDigestOf(content({ input: 'b' }))],
      }),
    );
    expect(rowOf(audit, 'flagged')).toMatchObject({ verdict: 'reject', reason: 'holdout-leak' });
    expect(rowOf(audit, 'digested')).toMatchObject({ verdict: 'reject', reason: 'holdout-leak' });
    expect(audit.totals.rejected).toBe(2);
    expect(audit.reasons.find((entry) => entry.reason === 'holdout-leak')?.count).toBe(2);
  });

  it('rejects exposure-flagged candidates and content whose digest is registered as exposed', () => {
    const flagged = candidate('flagged', { content: { input: 'a' }, exposed: true });
    const digested = candidate('digested', { content: { input: 'b' } });
    const audit = adjudicateBackflow(
      document([flagged, digested], {
        exposedDigests: [backflowDigestOf(content({ input: 'b' }))],
      }),
    );
    expect(rowOf(audit, 'flagged')).toMatchObject({ verdict: 'reject', reason: 'eval-contamination' });
    expect(rowOf(audit, 'digested')).toMatchObject({ verdict: 'reject', reason: 'eval-contamination' });
  });

  it('rejects a foreign suite revision and an edited content digest as lineage-broken', () => {
    const foreign = candidate('foreign', { content: { input: 'a' }, suite: OTHER_SUITE });
    const edited = candidate('edited', { content: { input: 'b', expected: 'edited' }, digest: 'c'.repeat(16) });
    const audit = adjudicateBackflow(document([foreign, edited]));
    expect(rowOf(audit, 'foreign')).toMatchObject({ verdict: 'reject', reason: 'lineage-broken' });
    expect(rowOf(audit, 'edited')).toMatchObject({ verdict: 'reject', reason: 'lineage-broken' });
  });

  it('rejects a wrong or empty oracle, and accepts an oracle that differs only in whitespace', () => {
    const wrong = candidate('wrong', { content: { input: 'a', oracle: 'row 8' } });
    const emptyOracle = candidate('empty-oracle', { content: { input: 'b', oracle: '' } });
    const spaced = candidate('spaced', { content: { input: 'c', oracle: '  row  7 \n' } });
    const audit = adjudicateBackflow(document([wrong, emptyOracle, spaced]));
    expect(rowOf(audit, 'wrong')).toMatchObject({ verdict: 'reject', reason: 'oracle-failed' });
    expect(rowOf(audit, 'empty-oracle')).toMatchObject({ verdict: 'reject', reason: 'oracle-failed' });
    expect(rowOf(audit, 'spaced')).toMatchObject({ verdict: 'admit', reason: null });
  });

  it('rejects an empty patch that matches the expected answer, whitespace-insensitively', () => {
    const exact = candidate('exact', { content: { input: 'a', emptyPatch: 'row 7' } });
    const spaced = candidate('spaced', { content: { input: 'b', emptyPatch: '  row   7  ' } });
    const whitespaceOnly = candidate('none', { content: { input: 'c', emptyPatch: '   \n\t' } });
    const audit = adjudicateBackflow(document([exact, spaced, whitespaceOnly]));
    expect(rowOf(audit, 'exact')).toMatchObject({ verdict: 'reject', reason: 'empty-patch-passes' });
    expect(rowOf(audit, 'spaced')).toMatchObject({ verdict: 'reject', reason: 'empty-patch-passes' });
    expect(rowOf(audit, 'none')).toMatchObject({ verdict: 'admit', reason: null });
  });

  it('rejects a duplicate of an admitted candidate and leaves a copy of a rejected one alone', () => {
    const first = candidate('first', { content: { input: 'same' } });
    const copy = candidate('copy', { content: { input: 'same' } });
    const rejected = candidate('rejected', { content: { input: 'bad', oracle: 'elsewhere' } });
    const rejectedCopy = candidate('rejected-copy', {
      content: { input: 'bad', oracle: 'elsewhere' },
      holdout: false,
    });
    const audit = adjudicateBackflow(document([first, copy, rejected, rejectedCopy]));
    expect(rowOf(audit, 'first')).toMatchObject({ verdict: 'admit' });
    expect(rowOf(audit, 'copy')).toMatchObject({ verdict: 'reject', reason: 'duplicate' });
    expect(rowOf(audit, 'rejected')).toMatchObject({ verdict: 'reject', reason: 'oracle-failed' });
    expect(rowOf(audit, 'rejected-copy')).toMatchObject({ verdict: 'reject', reason: 'oracle-failed' });
    expect(audit.reasons.find((entry) => entry.reason === 'duplicate')?.count).toBe(1);
  });

  it('applies the ladder in strict priority: contamination outranks case quality outranks duplicate', () => {
    const holdoutAndExposed = candidate('h', { content: { input: 'a' }, holdout: true, exposed: true });
    const exposedAndLineage = candidate('e', {
      content: { input: 'b' },
      exposed: true,
      suite: OTHER_SUITE,
    });
    const lineageAndOracle = candidate('l', {
      content: { input: 'c', oracle: 'wrong' },
      suite: OTHER_SUITE,
    });
    const oracleAndEmptyPatch = candidate('o', {
      content: { input: 'd', oracle: 'wrong', emptyPatch: 'row 7' },
    });
    const emptyPatchAndDuplicate = candidate('p', { content: { input: 'same', emptyPatch: 'row 7' } });
    const duplicateOrEmpty = candidate('q', { content: { input: 'same', emptyPatch: 'row 7' } });
    const audit = adjudicateBackflow(
      document([holdoutAndExposed, exposedAndLineage, lineageAndOracle, oracleAndEmptyPatch, emptyPatchAndDuplicate, duplicateOrEmpty]),
    );
    expect(rowOf(audit, 'h')).toMatchObject({ reason: 'holdout-leak' });
    expect(rowOf(audit, 'e')).toMatchObject({ reason: 'eval-contamination' });
    expect(rowOf(audit, 'l')).toMatchObject({ reason: 'lineage-broken' });
    expect(rowOf(audit, 'o')).toMatchObject({ reason: 'oracle-failed' });
    expect(rowOf(audit, 'p')).toMatchObject({ reason: 'empty-patch-passes' });
    expect(rowOf(audit, 'q')).toMatchObject({ reason: 'empty-patch-passes' });
  });

  it('accepts a stored audit that recomputes and refuses one that does not', () => {
    const doc = document([candidate('c1')]);
    const audit = adjudicateBackflow(doc);
    expect(adjudicateBackflow({ ...doc, audit })).toEqual(audit);
    const tampered = { ...audit, totals: { ...audit.totals, rejected: 1 } };
    expect(() => adjudicateBackflow({ ...doc, audit: tampered })).toThrow(/backflow audit does not recompute/);
    expect(() => adjudicateBackflow({ ...doc, audit: null })).toThrow(/backflow audit does not recompute/);
  });

  it('renders deterministic lines: totals, reasons, then one line per candidate', () => {
    const audit = adjudicateBackflow(
      document([candidate('c1'), candidate('p1', { content: { input: 'x' }, holdout: true })]),
    );
    expect(backflowLines(audit)).toEqual([
      '[backflow] doc-1 candidates=2 admitted=1 rejected=1 interception=0.5000 [0.0945, 0.9055]',
      '[backflow]   reasons holdout-leak=1 eval-contamination=0 lineage-broken=0 oracle-failed=0 empty-patch-passes=0 duplicate=0',
      `[backflow]   admit c1 digest=${backflowDigestOf(content())}`,
      `[backflow]   reject p1 holdout-leak digest=${backflowDigestOf(content({ input: 'x' }))}`,
    ]);
  });
});

describe('adjudicateBackflow refusals', () => {
  const good = candidate('good');

  it('refuses a document that is not an object, has another schema or an empty id', () => {
    expect(() => adjudicateBackflow(null)).toThrow(/backflow document must be an object/);
    expect(() => adjudicateBackflow([])).toThrow(/backflow document must be an object/);
    expect(() => adjudicateBackflow('text')).toThrow(/backflow document must be an object/);
    expect(() => adjudicateBackflow({})).toThrow(/not a microglia.backflow\/1 document/);
    expect(() => adjudicateBackflow({ ...document([good]), id: '   ' })).toThrow(
      /backflow id must be a non-empty string/,
    );
    expect(() => adjudicateBackflow({ ...document([good]), id: 7 })).toThrow(
      /backflow id must be a non-empty string/,
    );
  });

  it('refuses a malformed release: wrong object, bad revision, bad digest lists', () => {
    expect(() => adjudicateBackflow({ ...document([good]), release: null })).toThrow(/release must be an object/);
    expect(() => adjudicateBackflow({ ...document([good]), release: { suiteRevision: 'short' } })).toThrow(
      /release.suiteRevision must be a 16-character lowercase hex digest/,
    );
    expect(() =>
      adjudicateBackflow({
        ...document([good]),
        release: { suiteRevision: SUITE, holdoutDigests: 'not-a-list', exposedDigests: [] },
      }),
    ).toThrow(/release.holdoutDigests must be a list of digests/);
    expect(() =>
      adjudicateBackflow({
        ...document([good]),
        release: { suiteRevision: SUITE, holdoutDigests: ['bad'], exposedDigests: [] },
      }),
    ).toThrow(/release.holdoutDigests\[0\] must be a 16-character lowercase hex digest/);
    const repeated = backflowDigestOf(content());
    expect(() =>
      adjudicateBackflow(
        document([good], { holdoutDigests: [repeated, repeated] }),
      ),
    ).toThrow(/release.holdoutDigests repeats digest/);
    expect(() =>
      adjudicateBackflow({
        ...document([good]),
        release: { suiteRevision: SUITE, holdoutDigests: [], exposedDigests: 'bad' },
      }),
    ).toThrow(/release.exposedDigests must be a list of digests/);
  });

  it('refuses an empty or non-list candidate batch', () => {
    expect(() => adjudicateBackflow({ ...document([good]), candidates: [] })).toThrow(
      /candidates must be a non-empty list/,
    );
    expect(() => adjudicateBackflow({ ...document([good]), candidates: 'bad' })).toThrow(
      /candidates must be a non-empty list/,
    );
    expect(() => adjudicateBackflow({ ...document([good]), candidates: [null] })).toThrow(
      /candidates\[0\] must be an object/,
    );
    expect(() => adjudicateBackflow({ ...document([good]), candidates: [good, good] })).toThrow(
      /duplicate candidate id 'good'/,
    );
  });

  it('refuses malformed candidate fields with the candidate named', () => {
    const mutate = (patch: Record<string, unknown>): (() => unknown) => () =>
      adjudicateBackflow(document([{ ...good, ...patch }] as unknown as BackflowCandidate[]));
    expect(mutate({ id: '' })).toThrow(/candidates\[0\]\.id must be a non-empty string/);
    expect(mutate({ id: 1 })).toThrow(/candidates\[0\]\.id must be a non-empty string/);
    expect(mutate({ task: '' })).toThrow(/good: task must be a non-empty string/);
    expect(mutate({ input: '   ' })).toThrow(/good: input must be a non-empty string/);
    expect(mutate({ expected: '' })).toThrow(/good: expected must be a non-empty string/);
    expect(mutate({ oracle: null })).toThrow(/good: oracle must be a string/);
    expect(mutate({ emptyPatch: null })).toThrow(/good: emptyPatch must be a string/);
    expect(mutate({ holdout: 'no' })).toThrow(/good: holdout must be a boolean/);
    expect(mutate({ provenance: null })).toThrow(/good: provenance must be an object/);
    const prov = good.provenance;
    expect(mutate({ provenance: { ...prov, runId: '' } })).toThrow(/good: provenance\.runId must be a non-empty string/);
    expect(mutate({ provenance: { ...prov, model: '' } })).toThrow(
      /good: provenance\.model must be a non-empty string/,
    );
    expect(mutate({ provenance: { ...prov, suiteRevision: 'x' } })).toThrow(
      /good: provenance\.suiteRevision must be a 16-character lowercase hex digest/,
    );
    expect(mutate({ provenance: { ...prov, contentDigest: 'x' } })).toThrow(
      /good: provenance\.contentDigest must be a 16-character lowercase hex digest/,
    );
    expect(mutate({ provenance: { ...prov, exposedInEval: 'no' } })).toThrow(
      /good: provenance\.exposedInEval must be a boolean/,
    );
  });
});

describe('backflowDigestOf', () => {
  it('is deterministic, 16 hex characters, and changes with any content field', () => {
    const base = content();
    const digest = backflowDigestOf(base);
    expect(digest).toMatch(/^[0-9a-f]{16}$/);
    expect(backflowDigestOf({ ...base })).toBe(digest);
    for (const field of ['task', 'input', 'expected', 'oracle', 'emptyPatch'] as const) {
      expect(backflowDigestOf({ ...base, [field]: `${base[field]}x` }), field).not.toBe(digest);
    }
  });
});

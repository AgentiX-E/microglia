/**
 * Two renderers, one screen — and the divergence that would make this test worthless.
 *
 * The bundled route reads the facts; the custom route reads the four lines. If both read the lines, they
 * would agree no matter what the lines said, and the agreement would be a tautology. The case that proves
 * they do not is the one that perturbs a single number in the text and expects the trees to differ.
 */
import { describe, expect, it } from 'vitest';
import { bundledNodes, renderLines, reportLines, round4, sameTree, toJson, type ReportFacts } from '../render.js';

const FACTS: ReportFacts = {
  title: 'Refund flywheel',
  subtitle: 'cycle cyc_1',
  metricLabel: 'pass^1',
  value: 0.4,
  uncertainty: 0.02,
  verdict: 'REGRESSION',
  reason: 'interval excludes zero',
};

describe('the bundled renderer', () => {
  it('names its four nodes in drawing order', () => {
    expect(bundledNodes(FACTS).map((entry) => entry.name)).toEqual([
      'root',
      'header',
      'metric',
      'gate',
    ]);
  });

  it('builds a card whose children are the three visible parts, in order', () => {
    const named = bundledNodes(FACTS);
    expect(named[0]?.node.children.map((child) => child.component)).toEqual([
      'CardHeader',
      'Metric',
      'GateBadge',
    ]);
    expect(named[1]?.node.props).toEqual({
      title: 'Refund flywheel',
      subtitle: 'cycle cyc_1',
    });
  });

  it('writes exactly four lines, and the root is the first', () => {
    const lines = reportLines(FACTS);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('root = Card(["header", "metric", "gate"])');
  });

  it('rounds to four places, which is finer than a pass rate and coarser than float noise', () => {
    expect(round4(0.83325)).toBe(0.8333);
    expect(round4(0.123456)).toBe(0.1235);
    expect(round4(1)).toBe(1);
    // `-0` and `0` canonicalise to the same text, so the round trip cannot disagree about the sign of zero.
    expect(round4(-0.00004) === 0).toBe(true);
  });
});

describe('the custom renderer', () => {
  it('draws the same tree from the text alone', () => {
    const bundled = bundledNodes(FACTS)[0]?.node ?? null;
    const custom = renderLines(reportLines(FACTS));
    expect(custom.problems).toEqual([]);
    expect(sameTree(bundled, custom.root)).toBe(true);
  });

  it('is not a tautology: one changed digit in the text changes the tree', () => {
    const bundled = bundledNodes(FACTS)[0]?.node ?? null;
    const tampered = reportLines(FACTS).map((line) =>
      line.startsWith('metric') ? 'metric = Metric("pass^1", 0.41, 0.02)' : line,
    );
    const custom = renderLines(tampered);
    expect(custom.problems).toEqual([]);
    expect(sameTree(bundled, custom.root)).toBe(false);
  });

  it('returns no tree at all when a line names a component the catalogue does not have', () => {
    const lines = reportLines(FACTS).map((line) =>
      line.startsWith('gate') ? 'gate = Sparkline("REGRESSION", "interval excludes zero")' : line,
    );
    const custom = renderLines(lines);
    expect(custom.root).toBeNull();
    expect(custom.problems).toEqual(['gate: Sparkline is not in the catalogue']);
  });

  it('reports a malformed line with its number, and still returns no tree', () => {
    const custom = renderLines(['root = Card(["a"])', 'a = CardHeader("t")']);
    expect(custom.root).toBeNull();
    expect(custom.problems).toEqual(['a: CardHeader takes 2 props, got 1']);
  });

  it('treats a null tree as equal only to another null tree', () => {
    expect(sameTree(null, null)).toBe(true);
    expect(sameTree(null, renderLines(reportLines(FACTS)).root)).toBe(false);
  });

  it('serialises a tree to JSON with the props it was given', () => {
    const tree = bundledNodes(FACTS)[1]?.node;
    expect(tree === undefined ? null : toJson(tree)).toEqual({
      component: 'CardHeader',
      props: { title: 'Refund flywheel', subtitle: 'cycle cyc_1' },
      children: [],
    });
  });
});

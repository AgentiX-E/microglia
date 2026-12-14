/**
 * The line language, in both directions.
 *
 * The test that carries the most weight is the round trip: compile a tree, parse the text back, resolve it
 * against a binder that adds nothing, and compare. If that holds, the text is an encoding rather than a
 * rendering, which is what lets a transcript stand in for a screen.
 *
 * The rest is the failure surface. A parser's job is to say which line and what about it, because the
 * person reading the message wrote that line and cannot see the tree.
 */
import { describe, expect, it } from 'vitest';
import type { Json } from '@agentix-e/microglia/protocol';
import {
  compileOpenUi,
  describeResolveFailure,
  parseOpenUi,
  resolveOpenUi,
  type NamedNode,
  type UiNode,
} from '../openui.js';

const header: UiNode = {
  component: 'CardHeader',
  props: { title: 'Refund flywheel', subtitle: 'cycle cyc_1' },
  children: [],
};
const metric: UiNode = { component: 'Metric', props: { label: 'pass^1', value: 0.4, uncertainty: 0.02 }, children: [] };
const gate: UiNode = {
  component: 'GateBadge',
  props: { verdict: 'REGRESSION', reason: 'interval excludes zero' },
  children: [],
};
const root: UiNode = { component: 'Card', props: {}, children: [header, metric, gate] };
const NAMED: readonly NamedNode[] = [
  { name: 'root', node: root },
  { name: 'header', node: header },
  { name: 'metric', node: metric },
  { name: 'gate', node: gate },
];

describe('compiling a tree to lines', () => {
  it('writes the root first, because a skeleton needs the frame before the contents', () => {
    expect(compileOpenUi(NAMED)).toEqual([
      'root = Card(["header", "metric", "gate"])',
      'header = CardHeader("Refund flywheel", "cycle cyc_1")',
      'metric = Metric("pass^1", 0.4, 0.02)',
      'gate = GateBadge("REGRESSION", "interval excludes zero")',
    ]);
  });

  it('writes nothing for an empty tree, rather than an empty root line', () => {
    expect(compileOpenUi([])).toEqual([]);
  });

  it('writes null and a nested list, so the grammar covers the props a catalogue can declare', () => {
    const node: UiNode = {
      component: 'Metric',
      props: { label: 'x', value: null, uncertainty: [1, [2]] },
      children: [],
    };
    expect(compileOpenUi([{ name: 'm', node }])).toEqual(['m = Metric("x", null, [1, [2]])']);
  });

  it('refuses a child it was never given a name for, instead of inventing one', () => {
    // An invented name produces a line that reads correctly and points at nothing, which the resolver then
    // reports as a dangling reference — two failures for one mistake, and the second one blames the text.
    expect(() => compileOpenUi([{ name: 'root', node: root }])).toThrow(
      'a child of root was not given a name',
    );
  });

  it('refuses an object argument, because the grammar has no objects', () => {
    const withObject: UiNode = {
      component: 'CardHeader',
      props: { title: { nested: true } as unknown as Json, subtitle: 's' },
      children: [],
    };
    expect(() => compileOpenUi([{ name: 'header', node: withObject }])).toThrow(
      'a line argument cannot be an object',
    );
  });
});

describe('parsing lines', () => {
  it('round-trips a compiled tree without loss', () => {
    const lines = compileOpenUi(NAMED);
    const parsed = parseOpenUi(lines);
    expect(parsed.failures).toEqual([]);
    expect(parsed.statements.map((statement) => statement.name)).toEqual([
      'root',
      'header',
      'metric',
      'gate',
    ]);
    // The binder is deliberately mechanical: the round trip is about names, references and argument values,
    // and a binder that knew the catalogue would hide a mistake behind a shared props table.
    const resolved = resolveOpenUi(parsed.statements, (statement) => ({
      node: { component: statement.component, props: {}, children: [] },
    }));
    expect(resolved.failures).toEqual([]);
    expect(resolved.root?.children.map((child) => child.component)).toEqual([
      'CardHeader',
      'Metric',
      'GateBadge',
    ]);
    expect(parsed.statements[0]?.children).toEqual(['header', 'metric', 'gate']);
    expect(parsed.statements[2]?.args).toEqual(['pass^1', 0.4, 0.02]);
    expect(parsed.statements[3]?.args).toEqual(['REGRESSION', 'interval excludes zero']);
  });

  it('reads a child list as names, and an empty one as no children', () => {
    const parsed = parseOpenUi(['root = Card([])']);
    expect(parsed.statements[0]?.children).toEqual([]);
    expect(parsed.statements[0]?.args).toEqual([]);
  });

  it('reads every scalar the grammar has', () => {
    const parsed = parseOpenUi(['a = Metric(null, true, -1.5e2)', 'b = Metric(false, 1_0, "x, y")']);
    expect(parsed.statements[0]?.args).toEqual([null, true, -150]);
    // `1_0` is not a number to `Number`, and `"x, y"` is one argument: both are asserted by the line below.
    expect(parsed.failures.map((failure) => failure.message)).toEqual(['"1_0" is not an argument']);
  });

  it('reports the line number of every malformed line, and keeps the good ones', () => {
    const parsed = parseOpenUi([
      'root = Card(["a"])',
      '',
      'a CardHeader("t", "s")',
      'b = card("t")',
      'c = CardHeader("t"',
      'd = CardHeader("t", "s") extra',
    ]);
    expect(parsed.statements.map((statement) => statement.name)).toEqual(['root']);
    expect(parsed.failures).toEqual([
      { line: 2, message: 'empty line' },
      { line: 3, message: 'a line is `name = Component(...)`' },
      { line: 4, message: '"card" is not a component name' },
      { line: 5, message: 'a line is `name = Component(...)`' },
      { line: 6, message: 'a line is `name = Component(...)`' },
    ]);
  });

  it('reads a component with no arguments at all', () => {
    const parsed = parseOpenUi(['a = X()']);
    expect(parsed.statements[0]).toEqual({
      line: 1,
      name: 'a',
      component: 'X',
      args: [],
      children: null,
    });
  });

  it('reads an array in argument position, where it is a value rather than a child list', () => {
    const parsed = parseOpenUi(['a = X(1, ["b"])']);
    expect(parsed.statements[0]?.args).toEqual([1, ['b']]);
  });

  it('returns nothing for no lines, rather than a root that was never written', () => {
    expect(parseOpenUi([])).toEqual({ statements: [], failures: [] });
  });

  it('refuses a node name that is not one', () => {
    const parsed = parseOpenUi(['1root = Card([])']);
    expect(parsed.failures[0]?.message).toBe('"1root" is not a node name');
  });

  it('refuses an unterminated string', () => {
    // The line looks balanced — one open bracket, one close — so the failure has to come from the argument
    // scanner rather than from the shape check, and the message has to say what the scanner wanted.
    expect(parseOpenUi(['a = X("oops, 1)']).failures[0]?.message).toBe('unterminated string');
    expect(parseOpenUi(['a = X(["oops")']).failures[0]?.message).toBe(
      'a child list is `["a", "b"]`',
    );
  });

  it('refuses a child list that holds a value instead of a name', () => {
    expect(parseOpenUi(['a = Card([1])']).failures[0]?.message).toBe(
      'a child list holds names, not values',
    );
    expect(parseOpenUi(['a = Card(["1a"])']).failures[0]?.message).toBe(
      '"1a" is not a node name',
    );
  });

  it('refuses a child list that is not closed', () => {
    expect(parseOpenUi(['a = Card(["b")']).failures[0]?.message).toBe(
      'a child list is `["a", "b"]`',
    );
  });

  it('refuses a quoted argument that is not valid JSON, with the parser\'s own words', () => {
    // The message comes from `JSON.parse` rather than from this file, because the thing that is wrong is the
    // escape sequence and the engine already knows how to describe it.
    const parsed = parseOpenUi(['a = X("\\q")']);
    expect(parsed.statements).toEqual([]);
    expect(parsed.failures[0]?.message).toMatch(/invalid|Unexpected|escape|Bad/i);
  });

  it('splits arguments on commas outside quotes and brackets', () => {
    const parsed = parseOpenUi(['a = X("a, b", 1)']);
    expect(parsed.statements[0]?.args).toEqual(['a, b', 1]);
  });
});

describe('resolving statements into a tree', () => {
  const binder = (statement: { component: string; args: readonly Json[] }): { node: UiNode } => ({
    node: { component: statement.component, props: { a: statement.args[0] ?? null }, children: [] },
  });

  it('resolves forward references: the root names children that come later', () => {
    const parsed = parseOpenUi(['root = Card(["a"])', 'a = CardHeader("t", "s")']);
    const resolved = resolveOpenUi(parsed.statements, binder);
    expect(resolved.failures).toEqual([]);
    expect(resolved.root?.children[0]?.component).toBe('CardHeader');
  });

  it('refuses two statements with one name', () => {
    const parsed = parseOpenUi(['root = Card([])', 'root = Card([])']);
    const resolved = resolveOpenUi(parsed.statements, binder);
    expect(resolved.failures.map(describeResolveFailure)).toEqual(['root is defined twice (line 2)']);
  });

  it('refuses a stream with no root', () => {
    const parsed = parseOpenUi(['a = Card([])']);
    expect(resolveOpenUi(parsed.statements, binder).failures.map(describeResolveFailure)).toEqual([
      'no `root` line',
    ]);
  });

  it('refuses a reference to a name no line defines, and names the parent', () => {
    const parsed = parseOpenUi(['root = Card(["ghost"])']);
    expect(resolveOpenUi(parsed.statements, binder).failures.map(describeResolveFailure)).toEqual([
      'root names ghost, which no line defines',
    ]);
  });

  it('refuses a cycle, and prints the path it walked', () => {
    const parsed = parseOpenUi(['root = Card(["a"])', 'a = Card(["root"])']);
    expect(resolveOpenUi(parsed.statements, binder).failures.map(describeResolveFailure)).toEqual([
      'a cycle: root -> a -> root',
    ]);
  });

  it('resolves a name drawn more than once to the same node, rather than walking it twice', () => {
    const parsed = parseOpenUi(['root = Card(["a", "a"])', 'a = CardHeader("t", "s")']);
    const resolved = resolveOpenUi(parsed.statements, binder);
    expect(resolved.failures).toEqual([]);
    expect(resolved.root?.children[0]).toBe(resolved.root?.children[1]);
  });

  it('refuses a line nobody draws', () => {
    const parsed = parseOpenUi(['root = Card([])', 'orphan = CardHeader("t", "s")']);
    expect(resolveOpenUi(parsed.statements, binder).failures.map(describeResolveFailure)).toEqual([
      'orphan is defined and never drawn',
    ]);
  });

  it('carries a binder refusal with the node name, and does not also call it unused', () => {
    const parsed = parseOpenUi(['root = Card(["a"])', 'a = CardHeader("t", "s")']);
    const resolved = resolveOpenUi(parsed.statements, () => ({ message: 'bad props' }));
    expect(resolved.failures.map(describeResolveFailure)).toEqual(['root: bad props', 'a: bad props']);
  });
});

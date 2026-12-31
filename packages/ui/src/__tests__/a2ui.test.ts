/**
 * A2UI v0.9, read back from what it wrote.
 *
 * The claims: the two messages are the v0.9 envelope; the round trip is a tree that `sameTree` accepts; the
 * decoder enforces the catalogue the same way the line language does; and the encoder refuses the three
 * shapes its envelope cannot carry (a prop that would overwrite `id`/`component`/`children`, a duplicate id,
 * an unnamed child) instead of emitting a message that arrives broken.
 */
import { describe, expect, it } from 'vitest';
import type { Json } from '@agentix-e/microglia/protocol';
import {
  A2UI_CATALOG_ID,
  A2UI_VERSION,
  fromA2ui,
  toA2ui,
  toA2uiJsonl,
  type A2uiComponentEntry,
  type A2uiMessage,
} from '../a2ui.js';
import { bundledNodes, sameTree, type ReportFacts } from '../render.js';
import type { UiNode } from '../openui.js';

const FACTS: ReportFacts = {
  title: 'Refund flywheel',
  subtitle: 'cycle cyc_1',
  metricLabel: 'pass^1',
  value: 0.4,
  uncertainty: 0.02,
  verdict: 'REGRESSION',
  reason: 'interval excludes zero',
};

const NAMED = bundledNodes(FACTS);

describe('encoding a screen as A2UI JSON', () => {
  it('emits createSurface and updateComponents as two v0.9 messages', () => {
    const messages = toA2ui(NAMED, 'main');
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({
      version: A2UI_VERSION,
      createSurface: { surfaceId: 'main', catalogId: A2UI_CATALOG_ID },
    });
    const update = messages[1];
    if (update === undefined || !('updateComponents' in update)) throw new Error('no updateComponents message');
    expect(update.updateComponents.surfaceId).toBe('main');
    expect(update.updateComponents.components).toEqual([
      { id: 'root', component: 'Card', children: ['header', 'metric', 'gate'] },
      { id: 'header', component: 'CardHeader', title: 'Refund flywheel', subtitle: 'cycle cyc_1' },
      { id: 'metric', component: 'Metric', label: 'pass^1', value: 0.4, uncertainty: 0.02 },
      { id: 'gate', component: 'GateBadge', verdict: 'REGRESSION', reason: 'interval excludes zero' },
    ]);
  });

  it('writes JSON Lines that parse back to the same messages', () => {
    const text = toA2uiJsonl(NAMED, 'main');
    const lines = text.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual(toA2ui(NAMED, 'main'));
  });

  it('names the root root whatever the line language called it, and keeps children by name', () => {
    const header: UiNode = { component: 'CardHeader', props: { title: 't', subtitle: 's' }, children: [] };
    const root: UiNode = { component: 'Card', props: {}, children: [header] };
    const messages = toA2ui(
      [
        { name: 'surface', node: root },
        { name: 'heading', node: header },
      ],
      'renamed',
    );
    const update = messages[1];
    if (update === undefined || !('updateComponents' in update)) throw new Error('no updateComponents message');
    expect(update.updateComponents.components).toEqual([
      { id: 'root', component: 'Card', children: ['heading'] },
      { id: 'heading', component: 'CardHeader', title: 't', subtitle: 's' },
    ]);
  });

  it('refuses an empty surface, a duplicated id, a reserved prop name and an unnamed child', () => {
    expect(() => toA2ui([], 'main')).toThrow(RangeError);
    const leaf: UiNode = { component: 'CardHeader', props: { title: 't', subtitle: 's' }, children: [] };
    const root: UiNode = { component: 'Card', props: {}, children: [leaf] };
    expect(() =>
      toA2ui(
        [
          { name: 'root', node: root },
          { name: 'root', node: leaf },
        ],
        'main',
      ),
    ).toThrow(RangeError);
    const withReserved: UiNode = {
      component: 'CardHeader',
      props: { title: 't', subtitle: 's', id: 'x' },
      children: [],
    };
    expect(() => toA2ui([{ name: 'root', node: withReserved }], 'main')).toThrow(TypeError);
    const childless: UiNode = { component: 'Card', props: {}, children: [leaf] };
    expect(() => toA2ui([{ name: 'root', node: childless }], 'main')).toThrow(TypeError);
  });
});

describe('decoding A2UI JSON back into the tree', () => {
  it('round-trips the bundled screen without dropping a prop or reordering a child', () => {
    const decoded = fromA2ui(toA2ui(NAMED, 'main'));
    expect(decoded.problems).toEqual([]);
    expect(decoded.surfaceId).toBe('main');
    expect(sameTree(NAMED[0]?.node ?? null, decoded.root)).toBe(true);
  });

  const components = (entries: readonly A2uiComponentEntry[], surfaceId = 's'): readonly A2uiMessage[] => [
    { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: A2UI_CATALOG_ID } },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components: entries } },
  ];

  it('reports a component outside the catalogue, and a missing, unknown or mistyped prop', () => {
    const unknown = fromA2ui(
      components([{ id: 'root', component: 'Sparkline', data: 1 }]),
    );
    expect(unknown.problems).toEqual(['Sparkline is not in the catalogue']);

    const missing = fromA2ui(
      components([{ id: 'root', component: 'GateBadge', verdict: 'PASS' }]),
    );
    expect(missing.problems).toEqual(['GateBadge carries no reason']);

    const extra = fromA2ui(
      components([
        { id: 'root', component: 'GateBadge', verdict: 'PASS', reason: 'ok', colour: 'red' },
      ]),
    );
    expect(extra.problems).toEqual(['GateBadge carries unknown prop colour']);

    const mistyped = fromA2ui(
      components([{ id: 'root', component: 'Metric', label: 'pass', value: 'high', uncertainty: 0.1 }]),
    );
    expect(mistyped.problems).toEqual(['Metric.value is a number, got string']);
  });

  it('applies the catalogue children rule: Card without children, and a leaf with them', () => {
    const card = fromA2ui(components([{ id: 'root', component: 'Card' }]));
    expect(card.problems).toEqual(['Card takes child names and none were given']);

    const leaf = fromA2ui(
      components([
        { id: 'root', component: 'CardHeader', title: 't', subtitle: 's', children: ['x'] },
        { id: 'x', component: 'CardHeader', title: 't', subtitle: 's' },
      ]),
    );
    expect(leaf.problems).toEqual(['CardHeader takes no children']);
  });

  it('reports a missing root, a missing child, a duplicate id, a cycle and a mismatched surface', () => {
    expect(fromA2ui(components([])).problems).toEqual(['no component is named root']);

    const missingChild = fromA2ui(
      components([{ id: 'root', component: 'Card', children: ['nowhere'] }]),
    );
    expect(missingChild.problems).toEqual(['component nowhere is not defined']);

    const duplicate = fromA2ui(
      components([
        { id: 'root', component: 'Card', children: [] },
        { id: 'root', component: 'Card', children: [] },
      ]),
    );
    expect(duplicate.problems).toEqual(['component root is defined twice']);

    const cycle = fromA2ui(
      components([
        { id: 'root', component: 'Card', children: ['a'] },
        { id: 'a', component: 'Card', children: ['root'] },
      ]),
    );
    expect(cycle.problems).toEqual(['component root is its own descendant']);

    const wrongSurface: readonly A2uiMessage[] = [
      { version: A2UI_VERSION, createSurface: { surfaceId: 's', catalogId: A2UI_CATALOG_ID } },
      {
        version: A2UI_VERSION,
        updateComponents: {
          surfaceId: 'other',
          components: [
            { id: 'root', component: 'Card', children: ['h'] },
            { id: 'h', component: 'CardHeader', title: 't', subtitle: 's' },
          ],
        },
      },
    ];
    expect(fromA2ui(wrongSurface).problems).toEqual(['updateComponents names other, not this surface']);

    const twice: readonly A2uiMessage[] = [
      { version: A2UI_VERSION, createSurface: { surfaceId: 's', catalogId: A2UI_CATALOG_ID } },
      { version: A2UI_VERSION, createSurface: { surfaceId: 's', catalogId: A2UI_CATALOG_ID } },
      {
        version: A2UI_VERSION,
        updateComponents: {
          surfaceId: 's',
          components: [
            { id: 'root', component: 'Card', children: ['h'] },
            { id: 'h', component: 'CardHeader', title: 't', subtitle: 's' },
          ],
        },
      },
    ];
    expect(fromA2ui(twice).problems).toEqual(['a second createSurface; a surface has one']);
  });

  it('leaves a failed child out of its parent rather than returning half a node', () => {
    const decoded = fromA2ui(
      components([
        { id: 'root', component: 'Card', children: ['bad', 'good'] },
        { id: 'bad', component: 'Metric', label: 'x', value: 1 },
        { id: 'good', component: 'CardHeader', title: 't', subtitle: 's' },
      ]),
    );
    expect(decoded.problems).toEqual(['Metric carries no uncertainty']);
    const root = decoded.root;
    expect(root?.children).toHaveLength(1);
    expect(root?.children[0]?.component).toBe('CardHeader');
  });

  it('names the surface it read and still returns a tree when the data model is absent', () => {
    const json = toA2uiJsonl(NAMED, 'main');
    const messages = json.split('\n').map((line) => JSON.parse(line) as A2uiMessage);
    const decoded = fromA2ui(messages);
    expect(decoded.surfaceId).toBe('main');
    const props: Json = decoded.root?.props ?? null;
    expect(props).toEqual({});
  });
});

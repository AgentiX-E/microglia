/**
 * The join between the measurement and the screen: one reading, decoded as a state delta.
 *
 * The product's claim is that a cycle shows the measurement it was configured by, and a claim like that is
 * cheap to make in prose. This file makes it in types: `threeArmReading` — an eval module, below this one in
 * the layer order — produces the patch, and `decodeAgUi` merges it into the state a renderer reads. If the
 * two ever disagreed about what a patch is, this test would fail rather than a dispatch reporting a number
 * nobody could see.
 */
import { describe, expect, it } from 'vitest';
import { threeArmReading, type ThreeArmArm } from '@agentix-e/microglia/eval';
import { decodeAgUi } from '../agui.js';

function arm(name: string, count: number, failsFrom: number, servedPacks = count): ThreeArmArm {
  return {
    name,
    tasks: Array.from({ length: count }, (_, index) => ({
      id: `t${String(index + 1)}`,
      passedAll: index + 1 < failsFrom,
    })),
    servedPacks,
  };
}

describe('the three-arm reading as a state delta', () => {
  it('survives the decoder that renders a cycle, with its numbers intact', () => {
    const reading = threeArmReading({
      reference: arm('reference', 100, 21, 0),
      held: arm('held', 100, 41),
      live: arm('live', 100, 61),
    });

    const decoded = decodeAgUi([
      { type: 'RUN_STARTED', runId: 'run:1', threadId: 'thread:1' },
      { type: 'STATE_SNAPSHOT', snapshot: { cycle: 'c1' } },
      { type: 'STATE_DELTA', delta: reading.stateDelta },
      { type: 'RUN_FINISHED', runId: 'run:1' },
    ]);

    expect(decoded.problems).toEqual([]);
    const state = decoded.state as {
      cycle: string;
      hostArms: {
        knowledgePp: number;
        selectionPp: number;
        netPp: number;
        net: string;
        knowledge: string;
        paired: number;
      };
    };
    // The snapshot's own field survives the patch: a delta that replaced the state would be a stream that
    // forgot the cycle it was describing.
    expect(state.cycle).toBe('c1');
    expect(state.hostArms.knowledgePp).toBeCloseTo(20, 10);
    expect(state.hostArms.selectionPp).toBeCloseTo(20, 10);
    expect(state.hostArms.netPp).toBeCloseTo(40, 10);
    expect(state.hostArms.net).toBe('BENEFIT');
    expect(state.hostArms.knowledge).toBe('BENEFIT');
    expect(state.hostArms.paired).toBe(100);
  });

  it('carries a flat grid as a zero with no claim, not as a manufactured direction', () => {
    // A flat grid has no discordance: the interval collapses to a point and the verdict is UNRESOLVED. The
    // patch must survive the round trip carrying that — a field that reported a number and a direction here
    // would be a UI showing a benefit nobody measured.
    const flat = arm('held', 20, 11);
    const reading = threeArmReading({
      reference: arm('reference', 20, 11, 0),
      held: flat,
      live: { ...flat, name: 'live' },
    });
    const decoded = decodeAgUi([
      { type: 'STATE_SNAPSHOT', snapshot: {} },
      { type: 'STATE_DELTA', delta: reading.stateDelta },
      { type: 'RUN_FINISHED', runId: 'run:1' },
    ]);
    expect(decoded.problems).toEqual([]);
    const state = decoded.state as { hostArms: { netPp: number; netHalfWidthPp: number; net: string } };
    expect(state.hostArms.netPp).toBe(0);
    expect(state.hostArms.netHalfWidthPp).toBe(0);
    expect(state.hostArms.net).toBe('UNRESOLVED');
  });
});

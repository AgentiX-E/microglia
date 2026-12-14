import { describe, expect, it } from 'vitest';
import { holdServe } from '../tau2-held.js';

/**
 * A host that answers from a counter, so "did the facade ask again" is a number rather than a story.
 *
 * It is not a stand-in for the unit under test: every line of `holdServe` runs. What it replaces is the one
 * dependency whose behaviour this file is *about* — a recall that changes its mind — and it changes its mind
 * in the most visible way available: the rendered block names the request it answered.
 */
function countingHost(): {
  readonly recall: Parameters<typeof holdServe>[0];
  readonly asked: () => readonly string[];
} {
  const asked: string[] = [];
  return {
    recall: async ({ text }) => {
      asked.push(text);
      return { rendered: `pack for ${text}` };
    },
    asked: () => asked,
  };
}

describe('the held arm serves one answer for the whole phase', () => {
  it('asks the host once and replays that answer, whatever the request', async () => {
    const host = countingHost();
    const held = holdServe(host.recall);

    const first = await held.recall({ task: 'tau2.act', text: 'cancel my order', query: {} });
    const second = await held.recall({ task: 'tau2.act', text: 'where is my refund', query: {} });
    const third = await held.recall({ task: 'tau2.act', text: 'change the address', query: {} });

    // The claim is not "the same score" or "the same ids": it is that the block the agent is given does
    // not change, which is the one thing that separates this arm from the memory arm it is paired with.
    expect(first.rendered).toBe('pack for cancel my order');
    expect(second.rendered).toBe('pack for cancel my order');
    expect(third.rendered).toBe('pack for cancel my order');
    expect(host.asked()).toEqual(['cancel my order']);
    expect(held.census()).toEqual({ asked: 1, replayed: 2, renderedChars: 24 });
  });

  it('holds silence too, because an empty first answer is an answer', async () => {
    // The alternative — re-ask while the pack is empty — would make the arm live exactly on the requests
    // where ranking matters most, which is where the difference between ranking and replaying is largest.
    const host = countingHost();
    const held = holdServe(async ({ text }) => {
      void text;
      return { rendered: '' };
    });
    void host;
    expect((await held.recall({ task: 'tau2.act', text: 'a', query: {} })).rendered).toBe('');
    expect((await held.recall({ task: 'tau2.act', text: 'b', query: {} })).rendered).toBe('');
    expect(held.census()).toEqual({ asked: 1, replayed: 1, renderedChars: 0 });
  });

  it('holds nothing when the first call throws, and answers the next one', async () => {
    // The facade turns a throw into a 500 and the agent continues without a pack. Caching that would turn a
    // transient socket failure into a permanently empty memory for the phase — a treatment nobody dispatched.
    let calls = 0;
    const held = holdServe(async ({ text }) => {
      calls += 1;
      if (calls === 1) throw new Error('socket closed');
      return { rendered: `pack for ${text}` };
    });

    await expect(held.recall({ task: 'tau2.act', text: 'first', query: {} })).rejects.toThrow(/socket closed/);
    // Neither counted nor frozen: the request reached the host and the host did not answer it, so
    // `asked + replayed` still equals the requests the host answered.
    expect(held.census()).toEqual({ asked: 0, replayed: 0, renderedChars: 0 });

    const second = await held.recall({ task: 'tau2.act', text: 'second', query: {} });
    expect(second.rendered).toBe('pack for second');
    expect(held.census()).toEqual({ asked: 1, replayed: 0, renderedChars: 15 });
  });

  it('replays the census the host sent with the answer, not only the block', async () => {
    // The decision travels with the pack (R123a). An arm that replayed the block and dropped the census
    // would report a phase where every request was withheld and none said why.
    const held = holdServe(async () => ({
      rendered: 'one rule',
      decision: { spoke: true, withheld: 2 } as never,
    }));
    expect((await held.recall({ task: 'tau2.act', text: 'a', query: {} })).decision).toEqual({
      spoke: true,
      withheld: 2,
    });
    expect((await held.recall({ task: 'tau2.act', text: 'b', query: {} })).decision).toEqual({
      spoke: true,
      withheld: 2,
    });
  });

  it('hands out a copy, so a caller editing the answer cannot edit the snapshot', async () => {
    const held = holdServe(async () => ({ rendered: 'fixed' }));
    const first = (await held.recall({ task: 'tau2.act', text: 'a', query: {} })) as { rendered: string };
    first.rendered = 'edited by the caller';
    expect((await held.recall({ task: 'tau2.act', text: 'b', query: {} })).rendered).toBe('fixed');
  });

  it('counts every request, so a phase that forgot the switch is visible', async () => {
    // `asked = 1` is the arm working; `asked = 75` is a dispatch whose facade was not wrapped, and the
    // census is the only place those two differ, because both produce a score.
    const host = countingHost();
    const held = holdServe(host.recall);
    for (let index = 0; index < 9; index += 1) {
      await held.recall({ task: 'tau2.act', text: `turn ${String(index)}`, query: {} });
    }
    const census = held.census();
    expect(census.asked + census.replayed).toBe(9);
    expect(census.asked).toBe(1);
    expect(host.asked()).toHaveLength(1);
  });
});

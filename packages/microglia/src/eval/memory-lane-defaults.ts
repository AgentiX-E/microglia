/**
 * The per-lane configuration the evaluation measured as best, exported where the dispatch can adopt it.
 *
 * **The gap this closes.** R377 through R379 measured one treatment per arm over two lanes and found
 * that the best configuration is not one global answer: the token-F1 lane (LoCoMo) rewards a concise
 * answer style while the judge lane (LongMemEval-S) loses a point under it, and the two lanes also
 * differ in granularity, retrieval normalisation, neighbour window and time normalisation. Before
 * this file those choices lived in a workflow input and in the last round's notes, so a dispatch
 * could name any arm — including one a wrong lane had measured — and nothing compared the default a
 * caller got with the arm the numbers were measured at.
 *
 * `eval/manifests/memory-lane-defaults.json` is the single source. This constant restates it, and
 * `memory-lane-defaults.test.ts` reads the file and fails if the two disagree, the way
 * `memory/serving.ts` and its test bind the product's placement default. The dispatch accepts
 * `--memory auto` (and the workflow's default input is `auto`), which resolves through
 * `memoryArmChoiceForLane` to the arm this file names for the lane being run, so the measured
 * configuration is what a default dispatch executes rather than what a note says it should.
 *
 * A named preset still wins: `--memory cortex-notes` runs the arm asked for, which is what makes an
 * ablation possible with the same binary. `auto` is the default, not a lock.
 */
import type { MemoryLaneName } from './memory-lane-dispatch.js';
import { memoryArmChoiceOf, type MemoryArmChoice } from './memory-lane-cortex-arm.js';

export const MEMORY_LANE_DEFAULTS_SCHEMA = 'microglia.memory-lane-defaults/1';

/** Per-lane arm names, restated from the manifest and checked by a test in both repositories. */
export const MEMORY_LANE_DEFAULTS: Readonly<Record<MemoryLaneName, string>> = {
  'longmemeval-s': 'cortex-notes-window-stem-time-budget32k',
  locomo10: 'cortex-notes-window-stem-concise-time',
};

/** The measured arm for one lane. */
export function memoryLaneDefaultOf(lane: MemoryLaneName): string {
  return MEMORY_LANE_DEFAULTS[lane];
}

/**
 * Resolve a `--memory` / workflow value for one lane: `auto` means the measured arm for that lane,
 * `none` means the empty-pack baseline, and any preset name runs exactly that arm.
 */
export function memoryArmChoiceForLane(value: string, lane: MemoryLaneName): MemoryArmChoice {
  const raw = value.trim();
  return raw === 'auto' ? memoryArmChoiceOf(memoryLaneDefaultOf(lane)) : memoryArmChoiceOf(raw);
}

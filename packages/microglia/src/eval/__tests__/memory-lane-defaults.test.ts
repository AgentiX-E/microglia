import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CORTEX_ARM_PRESETS, cortexArmPresetOf } from '../memory-lane-cortex-arm.js';
import {
  MEMORY_LANE_DEFAULTS,
  MEMORY_LANE_DEFAULTS_SCHEMA,
  memoryArmChoiceForLane,
  memoryLaneDefaultOf,
} from '../memory-lane-defaults.js';
import type { MemoryLaneName } from '../memory-lane-dispatch.js';

/**
 * The one test whose subject is a file in another directory, mirroring `memory/serving.test.ts`.
 *
 * `eval/manifests/memory-lane-defaults.json` is what the evaluation measured per lane; the constant in
 * `../memory-lane-defaults.ts` is what the dispatch's `auto` resolves to. Without a comparison, a
 * round could measure a new best arm, write it in the manifest, and leave a default dispatch running
 * the previous one while every other test stays green.
 */
const manifestPath = fileURLToPath(
  new URL('../../../../../eval/manifests/memory-lane-defaults.json', import.meta.url),
);

type Manifest = {
  readonly schema: string;
  readonly status: string;
  readonly defaults: Record<MemoryLaneName, string>;
  readonly provenance: Record<MemoryLaneName, { readonly value: string; readonly measuredIn: string; readonly evidence: string }>;
  readonly notYet: Record<string, string>;
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
const LANES: readonly MemoryLaneName[] = ['longmemeval-s', 'locomo10'];

describe('the per-lane defaults are the measured defaults', () => {
  it('reads a manifest this repository can act on', () => {
    expect(manifest.schema).toBe(MEMORY_LANE_DEFAULTS_SCHEMA);
    expect(['pending', 'confirmed']).toContain(manifest.status);
    expect(Object.keys(manifest.defaults).sort()).toEqual([...LANES].sort());
  });

  it('ships the arm each lane names in the manifest', () => {
    for (const lane of LANES) {
      expect(MEMORY_LANE_DEFAULTS[lane]).toBe(manifest.defaults[lane]);
      expect(memoryLaneDefaultOf(lane)).toBe(manifest.defaults[lane]);
    }
  });

  it('names a notes-only preset that exists for each lane, and a different one per lane', () => {
    const names = LANES.map((lane) => MEMORY_LANE_DEFAULTS[lane]);
    expect(new Set(names).size).toBe(LANES.length);
    for (const name of names) {
      const preset = cortexArmPresetOf(name);
      expect(preset).toBeDefined();
      expect(preset?.evidence).toBe('memory-only');
      expect(CORTEX_ARM_PRESETS.some((candidate) => candidate.name === name)).toBe(true);
    }
  });

  it('carries provenance whose value agrees with the defaults it explains', () => {
    for (const lane of LANES) {
      const entry = manifest.provenance[lane];
      expect(entry.value).toBe(manifest.defaults[lane]);
      expect(entry.measuredIn).toMatch(/^R\d+$/);
      expect(entry.evidence.length).toBeGreaterThan(40);
    }
    expect(Object.keys(manifest.notYet).length).toBeGreaterThanOrEqual(2);
  });
});

describe('resolving a memory choice for one lane', () => {
  it('resolves auto to the lane default, none to the baseline and a preset to itself', () => {
    for (const lane of LANES) {
      const auto = memoryArmChoiceForLane('auto', lane);
      expect(auto).toBe(cortexArmPresetOf(MEMORY_LANE_DEFAULTS[lane]));
      expect(auto).not.toBe('none');
    }
    expect(memoryArmChoiceForLane('', 'locomo10')).toBe('none');
    expect(memoryArmChoiceForLane('none', 'longmemeval-s')).toBe('none');
    expect(memoryArmChoiceForLane(' cortex-notes ', 'longmemeval-s')).toBe(
      cortexArmPresetOf('cortex-notes'),
    );
    expect(memoryArmChoiceForLane('auto', 'longmemeval-s')).toBe(
      cortexArmPresetOf('cortex-notes-session-stem-time'),
    );
    expect(memoryArmChoiceForLane('auto', 'locomo10')).toBe(
      cortexArmPresetOf('cortex-notes-stem-window-concise-time'),
    );
  });

  it('refuses an unknown value instead of falling back to the default', () => {
    expect(() => memoryArmChoiceForLane('Auto', 'locomo10')).toThrow('memory layer must be none or one of');
    expect(() => memoryArmChoiceForLane('best', 'longmemeval-s')).toThrow(
      'memory layer must be none or one of',
    );
  });
});

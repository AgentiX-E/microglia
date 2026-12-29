import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOST_LANE_SCHEMA,
  buildHostLaneRecord,
  hostLaneLine,
  hostLaneProblems,
  pairedHostReading,
  type HostLaneCase,
  type HostLaneRecord,
} from '../host-lane.js';

const CASES: readonly HostLaneCase[] = [
  { id: 'a', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
  { id: 'b', controlPassed: true, memoryPassed: true, repairs: 0, packs: 0 },
  { id: 'c', controlPassed: false, memoryPassed: false, repairs: 1, packs: 0 },
];

function recordOf(cases: readonly HostLaneCase[] = CASES): HostLaneRecord {
  return buildHostLaneRecord({
    mode: 'seam',
    claim: 'unit fixture',
    dependency: {
      host: { name: '@agentix-e/nl2charts-ai', version: '1.0.0' },
      microglia: { name: '@agentix-e/microglia', version: '1.0.0', resolution: 'workspace' },
    },
    teaching: { cases: 2, rules: 1, rule: 'a rule' },
    cases,
    modelCalls: 0,
    cny: 0,
  });
}

function clone(record: HostLaneRecord): HostLaneRecord {
  return JSON.parse(JSON.stringify(record)) as HostLaneRecord;
}

describe('paired host reading', () => {
  it('counts both arms, helped, harmed and the paired p', () => {
    const paired = pairedHostReading(CASES);
    expect(paired).toEqual({
      cases: 3,
      controlPassed: 1,
      memoryPassed: 2,
      helped: 1,
      harmed: 0,
      deltaPp: 33.33,
      mcnemarP: 1,
    });
  });

  it('returns zero delta and p=1 for an empty case list', () => {
    expect(pairedHostReading([])).toEqual({
      cases: 0,
      controlPassed: 0,
      memoryPassed: 0,
      helped: 0,
      harmed: 0,
      deltaPp: 0,
      mcnemarP: 1,
    });
  });

  it('counts a harmed case when the memory arm alone loses', () => {
    const paired = pairedHostReading([
      { id: 'a', controlPassed: true, memoryPassed: false, repairs: 0, packs: 0 },
      { id: 'b', controlPassed: true, memoryPassed: false, repairs: 0, packs: 0 },
      { id: 'c', controlPassed: true, memoryPassed: false, repairs: 0, packs: 0 },
    ]);
    expect(paired.helped).toBe(0);
    expect(paired.harmed).toBe(3);
    expect(paired.deltaPp).toBe(-100);
    expect(paired.mcnemarP).toBe(0.25);
  });
});

describe('host lane record validation', () => {
  it('accepts a record whose counts recompute', () => {
    expect(hostLaneProblems(recordOf())).toEqual([]);
  });

  it('names every structural disagreement', () => {
    const record = recordOf([
      { id: 'a', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
    ]);
    const cases: Record<string, (r: HostLaneRecord) => void> = {
      schema: (r) => {
        (r as { schema: string }).schema = 'other/1';
      },
      empty: (r) => {
        (r as { cases: HostLaneCase[] }).cases = [];
      },
      duplicate: (r) => {
        (r as { cases: HostLaneCase[] }).cases = [
          { id: 'x', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
          { id: 'x', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
        ];
      },
      repairsNegative: (r) => {
        (r.cases[0] as { repairs: number }).repairs = -1;
      },
      repairsFraction: (r) => {
        (r.cases[0] as { repairs: number }).repairs = 0.5;
      },
      packsNegative: (r) => {
        (r.cases[0] as { packs: number }).packs = -1;
      },
      packsFraction: (r) => {
        (r.cases[0] as { packs: number }).packs = 0.5;
      },
      packsExceedRepairs: (r) => {
        (r.cases[0] as { packs: number; repairs: number }).packs = 2;
        (r.cases[0] as { repairs: number }).repairs = 1;
      },
      pairedCases: (r) => {
        (r.paired as { cases: number }).cases = 9;
      },
      pairedCounts: (r) => {
        (r.paired as { helped: number }).helped = 99;
      },
      teachingCases: (r) => {
        (r.teaching as { cases: number }).cases = 0;
      },
      teachingRules: (r) => {
        (r.teaching as { rules: number }).rules = 0;
      },
      costCalls: (r) => {
        (r.cost as { modelCalls: number }).modelCalls = -1;
      },
      costCny: (r) => {
        (r.cost as { cny: number }).cny = -0.01;
      },
    };
    const messages: Record<string, string> = {
      schema: 'unknown schema',
      empty: 'no cases',
      duplicate: 'duplicate case id',
      repairsNegative: 'repairs must be >= 0',
      repairsFraction: 'repairs must be >= 0',
      packsNegative: 'packs must be >= 0',
      packsFraction: 'packs must be >= 0',
      packsExceedRepairs: 'exceed repairs',
      pairedCases: 'paired cases',
      pairedCounts: 'do not recompute',
      teachingCases: 'no teaching case',
      teachingRules: 'no teaching case',
      costCalls: 'cost cannot be negative',
      costCny: 'cost cannot be negative',
    };
    for (const [name, mutate] of Object.entries(cases)) {
      const mutated = clone(record);
      mutate(mutated);
      const problems = hostLaneProblems(mutated);
      expect(problems.some((problem) => problem.includes(messages[name] as string)), name).toBe(true);
    }
  });
});

describe('host lane record builder', () => {
  it('refuses a microglia dependency that is not resolved from the workspace', () => {
    expect(() =>
      buildHostLaneRecord({
        mode: 'seam',
        claim: 'x',
        dependency: {
          host: { name: '@agentix-e/nl2charts-ai', version: '1.0.0' },
          microglia: { name: '@agentix-e/microglia', version: '1.0.0', resolution: 'registry' as 'workspace' },
        },
        teaching: { cases: 1, rules: 1, rule: 'x' },
        cases: CASES,
        modelCalls: 0,
        cny: 0,
      }),
    ).toThrow('workspace');
  });

  it('refuses a missing host package name or version', () => {
    for (const host of [
      { name: '', version: '1.0.0' },
      { name: '@agentix-e/nl2charts-ai', version: '' },
    ]) {
      expect(() =>
        buildHostLaneRecord({
          mode: 'seam',
          claim: 'x',
          dependency: {
            host,
            microglia: { name: '@agentix-e/microglia', version: '1.0.0', resolution: 'workspace' },
          },
          teaching: { cases: 1, rules: 1, rule: 'x' },
          cases: CASES,
          modelCalls: 0,
          cny: 0,
        }),
      ).toThrow('host package version');
    }
  });

  it('refuses an input whose own arithmetic fails', () => {
    expect(() =>
      buildHostLaneRecord({
        mode: 'seam',
        claim: 'x',
        dependency: {
          host: { name: '@agentix-e/nl2charts-ai', version: '1.0.0' },
          microglia: { name: '@agentix-e/microglia', version: '1.0.0', resolution: 'workspace' },
        },
        teaching: { cases: 1, rules: 1, rule: 'x' },
        cases: [
          { id: 'same', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
          { id: 'same', controlPassed: false, memoryPassed: true, repairs: 1, packs: 1 },
        ],
        modelCalls: 0,
        cny: 0,
      }),
    ).toThrow('duplicate case id');
  });
});

describe('host lane line', () => {
  it('renders a positive delta with an explicit sign', () => {
    const line = hostLaneLine(recordOf());
    expect(line).toContain('[nl2charts-host-lane] mode=seam');
    expect(line).toContain('host=@agentix-e/nl2charts-ai@1.0.0');
    expect(line).toContain('microglia=@agentix-e/microglia@1.0.0(workspace)');
    expect(line).toContain('cases=3 control=1/3 memory=2/3 helped=1 harmed=0');
    expect(line).toContain('delta=+33.33pp');
    expect(line).toContain('calls=0 cny=0.00');
  });

  it('renders a negative delta without a plus sign', () => {
    const line = hostLaneLine(
      recordOf([
        { id: 'a', controlPassed: true, memoryPassed: false, repairs: 0, packs: 0 },
        { id: 'b', controlPassed: true, memoryPassed: false, repairs: 0, packs: 0 },
      ]),
    );
    expect(line).toContain('delta=-100.00pp');
  });
});

describe('the committed seam record', () => {
  const path = join(process.cwd(), 'eval/results/poc-nl2charts-host-lane-r474.json');
  const record = JSON.parse(readFileSync(path, 'utf8')) as HostLaneRecord;

  it('is the schema this module writes and carries no structural problem', () => {
    expect(record.schema).toBe(HOST_LANE_SCHEMA);
    expect(hostLaneProblems(record)).toEqual([]);
  });

  it('resolves the published host package and the workspace microglia', () => {
    expect(record.dependency.host).toEqual({ name: '@agentix-e/nl2charts-ai', version: '1.0.0' });
    expect(record.dependency.microglia).toEqual({
      name: '@agentix-e/microglia',
      version: '1.0.0',
      resolution: 'workspace',
    });
  });

  it('records the seam reading at zero cost', () => {
    expect(record.mode).toBe('seam');
    expect(record.paired).toEqual({
      cases: 8,
      controlPassed: 0,
      memoryPassed: 8,
      helped: 8,
      harmed: 0,
      deltaPp: 100,
      mcnemarP: 0.0078125,
    });
    expect(record.cost).toEqual({ modelCalls: 0, cny: 0 });
    expect(record.teaching).toEqual({
      cases: 2,
      rules: 1,
      rule: "For revenue questions, count only paid orders: filter status = 'paid'.",
    });
  });

  it('renders the line CI greps', () => {
    expect(hostLaneLine(record)).toBe(
      '[nl2charts-host-lane] mode=seam host=@agentix-e/nl2charts-ai@1.0.0' +
        ' microglia=@agentix-e/microglia@1.0.0(workspace) cases=8 control=0/8 memory=8/8' +
        ' helped=8 harmed=0 delta=+100.00pp p=0.0078125 calls=0 cny=0.00',
    );
  });
});

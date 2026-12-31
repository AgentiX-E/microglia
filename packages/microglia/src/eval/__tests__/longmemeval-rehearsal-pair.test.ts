import { describe, expect, it } from 'vitest';
import {
  LME_REHEARSAL_METRIC,
  LME_REHEARSAL_SCHEMA,
  buildLmeRehearsalPair,
  checkLmeRehearsalPair,
  lmeRehearsalPairLines,
  type LmeRehearsalArm,
  type LmeRehearsalConfig,
  type LmeRehearsalInput,
  type LmeRehearsalRecord,
} from '../longmemeval-rehearsal-pair.js';

const SHA = 'a'.repeat(64);
const CONFIG: LmeRehearsalConfig = {
  alpha: 0.05,
  deltaGatePp: 1.5,
  treatmentParseFailureLimit: 10,
  baselineArm: 'baseline-arm',
  baselineCorrect: 0,
  baselineCny: 2.9952,
  treatmentCeilingCny: 6,
  treatmentCeilingCalls: 1100,
  pairCeilingCny: 9.4,
  pairCeilingCalls: 2100,
};

function tasksOf(length: number): readonly string[] {
  return Array.from({ length }, (_, index) => `t${String(index).padStart(3, '0')}`);
}

function armOf(
  id: LmeRehearsalArm['id'],
  outcomes: string,
  extra: Partial<LmeRehearsalArm> = {},
): LmeRehearsalArm {
  const correct = [...outcomes].filter((bit) => bit === '1').length;
  return {
    id,
    arm: `${id}-arm`,
    record: `eval/results/${id}.json`,
    sha256: SHA,
    total: outcomes.length,
    correct,
    cny: 1,
    calls: 10,
    parseFailures: 0,
    unscored: [],
    outcomes,
    taskClasses: 'f'.repeat(outcomes.length),
    bands: { peak: 0, offPeak: 2 * outcomes.length },
    replay: { items: outcomes.length, mismatches: 0, totalsAgree: true, verdictsOk: true },
    ...extra,
  };
}

function inputOf(
  baselineOutcomes: string,
  treatmentOutcomes: string,
  extra: {
    baseline?: Partial<LmeRehearsalArm>;
    treatment?: Partial<LmeRehearsalArm>;
    config?: Partial<LmeRehearsalConfig>;
    abstention?: readonly string[];
  } = {},
): LmeRehearsalInput {
  const tasks = tasksOf(baselineOutcomes.length);
  return {
    schema: LME_REHEARSAL_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    config: { ...CONFIG, ...extra.config },
    tasks,
    abstention: extra.abstention ?? [],
    arms: [
      armOf('baseline', baselineOutcomes, extra.baseline),
      armOf('treatment', treatmentOutcomes, extra.treatment),
    ],
  };
}

/** 500 tasks: the rehearsal rescues eight, net +8 = +1.6 pp, exact p = 0.0078125. */
function claimInput(): LmeRehearsalInput {
  return inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492));
}

describe('the pre-registered decision rule', () => {
  it('claims when p is below alpha, delta clears +1.5 pp and the refusal guard holds', () => {
    const record = buildLmeRehearsalPair(claimInput());
    expect(record.metric).toBe(LME_REHEARSAL_METRIC);
    expect(record.pair.gains).toBe(8);
    expect(record.pair.losses).toBe(0);
    expect(record.pair.net).toBe(8);
    expect(record.pair.deltaPp).toBe(1.6);
    expect(record.pair.mcnemarP).toBe(0.007813);
    expect(record.pair.discordance).toBe(0.016);
    expect(record.pair.ciLowPp).toBeGreaterThan(0);
    expect(record.verdict.outcome).toBe('claim');
    expect(record.verdict.claim).toBe(true);
    expect(record.verdict.reason).toContain('the rule claims the rehearsal arm');
    expect(record.gates.mcnemarOk).toBe(true);
    expect(record.gates.deltaGateOk).toBe(true);
    expect(record.gates.refusalGuardOk).toBe(true);
  });

  it('retires when the delta is positive but not significant at n=500', () => {
    const record = buildLmeRehearsalPair(inputOf('0'.repeat(500), '1'.repeat(2) + '0'.repeat(498)));
    expect(record.pair.mcnemarP).toBe(0.5);
    expect(record.pair.deltaPp).toBe(0.4);
    expect(record.gates.mcnemarOk).toBe(false);
    expect(record.gates.deltaGateOk).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.reason).toContain('does not clear p below 0.05 at or above +1.5 pp');
  });

  it('retires when p is below alpha but the delta stays under the +1.5 pp gate', () => {
    const record = buildLmeRehearsalPair(inputOf('0'.repeat(500), '1'.repeat(6) + '0'.repeat(494)));
    expect(record.pair.mcnemarP).toBe(0.03125);
    expect(record.pair.deltaPp).toBe(1.2);
    expect(record.gates.mcnemarOk).toBe(true);
    expect(record.gates.deltaGateOk).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.claim).toBe(false);
  });

  it('refuses the claim when the rehearsal turns a correct refusal into a wrong answer', () => {
    const base = '0'.repeat(500);
    const trt = '0'.repeat(8) + '1'.repeat(8) + '0'.repeat(484);
    const record = buildLmeRehearsalPair(
      inputOf(base, trt, { abstention: ['t000', 't008'] }),
    );
    // t000 is a baseline refusal lost; t008 is an abstention gain: one loss, one gain -> guard holds
    expect(record.refusal.tasks).toBe(2);
    expect(record.refusal.gains).toBe(1);
    expect(record.refusal.losses).toBe(0);
    expect(record.refusal.guardOk).toBe(true);

    const lost = buildLmeRehearsalPair(
      inputOf('1' + '0'.repeat(499), '0'.repeat(8) + '1'.repeat(9) + '0'.repeat(483), {
        abstention: ['t000'],
        config: { baselineCorrect: 1 },
      }),
    );
    expect(lost.refusal.losses).toBe(1);
    expect(lost.refusal.gains).toBe(0);
    expect(lost.refusal.baselineCorrect).toBe(1);
    expect(lost.refusal.treatmentCorrect).toBe(0);
    expect(lost.gates.refusalGuardOk).toBe(false);
    expect(lost.verdict.outcome).toBe('refusal_guard');
    expect(lost.verdict.claim).toBe(false);
    expect(lost.verdict.reason).toContain('abstention losses 1 exceed abstention gains 0');
  });

  it('holds the guard when an abstention loss is balanced by an abstention gain', () => {
    const record = buildLmeRehearsalPair(
      inputOf('1' + '0'.repeat(499), '0' + '1'.repeat(9) + '0'.repeat(490), {
        abstention: ['t000', 't001'],
        config: { baselineCorrect: 1 },
      }),
    );
    expect(record.refusal.losses).toBe(1);
    expect(record.refusal.gains).toBe(1);
    expect(record.refusal.guardOk).toBe(true);
    expect(record.verdict.outcome).toBe('claim');
  });

  it('records an answer-allowance finding when the rehearsal leaves too many answers unparsed', () => {
    const unscored = tasksOf(11);
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '0'.repeat(11) + '1'.repeat(8) + '0'.repeat(481), {
        treatment: { parseFailures: 11, unscored },
      }),
    );
    expect(record.gates.parseOk).toBe(false);
    expect(record.verdict.outcome).toBe('answer_allowance');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.reason).toContain('no claim is made');
  });

  it('allows up to the registered parse-failure limit', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '0'.repeat(10) + '1'.repeat(8) + '0'.repeat(482), {
        treatment: { parseFailures: 10, unscored: tasksOf(10) },
      }),
    );
    expect(record.gates.parseOk).toBe(true);
    expect(record.verdict.outcome).toBe('claim');
  });
});

describe('the gates that make a pair readable', () => {
  it('refuses a record that fails its replay', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        treatment: { replay: { items: 500, mismatches: 1, totalsAgree: true, verdictsOk: true } },
      }),
    );
    expect(record.gates.replayOk).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
    expect(record.verdict.reason).toContain('failed its replay');
  });

  it('refuses a baseline that is not its registered reading', () => {
    const record = buildLmeRehearsalPair(
      inputOf('1' + '0'.repeat(499), '1'.repeat(9) + '0'.repeat(491), {
        config: { baselineCorrect: 0 },
      }),
    );
    expect(record.gates.baselineOk).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
  });

  it('refuses a baseline whose arm is not the registered preset', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        baseline: { arm: 'some-other-arm' },
      }),
    );
    expect(record.gates.baselineOk).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
  });

  it('records an incomplete dispatch when an arm did not stop at completed', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        treatment: { replay: { items: 500, mismatches: 0, totalsAgree: true, verdictsOk: false } },
      }),
    );
    expect(record.gates.completeOk).toBe(false);
    expect(record.verdict.outcome).toBe('incomplete');
    expect(record.verdict.claim).toBe(false);
  });

  it('refuses a pair that billed a peak turn', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        treatment: { bands: { peak: 1, offPeak: 999 } },
      }),
    );
    expect(record.gates.bandOk).toBe(false);
    expect(record.bands.allOffPeak).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
    expect(record.verdict.reason).toContain('peak band');
  });

  it('refuses a treatment bill past its ceiling', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        treatment: { cny: 6.01, calls: 1000 },
      }),
    );
    expect(record.gates.ceilingOk).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
    expect(record.verdict.reason).toContain('past a ceiling');
  });

  it('refuses a pair whose combined bill passes the pair ceiling', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        baseline: { cny: 4, calls: 1000 },
        treatment: { cny: 5.5, calls: 1000 },
      }),
    );
    expect(record.cost.totalCny).toBe(9.5);
    expect(record.gates.ceilingOk).toBe(false);
    expect(record.verdict.outcome).toBe('unreadable');
  });

  it('prices the pair inside its ceilings and reports both bands', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        baseline: { cny: 2.9952, calls: 999 },
        treatment: { cny: 4.1, calls: 999 },
      }),
    );
    expect(record.cost).toEqual({
      baselineCny: 2.9952,
      treatmentCny: 4.1,
      totalCny: 7.0952,
      calls: 1998,
      treatmentCeilingCny: 6,
      treatmentCeilingCalls: 1100,
      pairCeilingCny: 9.4,
      pairCeilingCalls: 2100,
      withinCeiling: true,
    });
    expect(record.bands).toEqual({
      baselinePeak: 0,
      baselineOffPeak: 1000,
      treatmentPeak: 0,
      treatmentOffPeak: 1000,
      allOffPeak: true,
    });
  });
});

describe('the mechanism table and the record', () => {
  it('reports class counts and transitions beside the pair', () => {
    const record = buildLmeRehearsalPair(
      inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), {
        baseline: { taskClasses: 't'.repeat(8) + 'f'.repeat(492) },
        treatment: { taskClasses: 'f'.repeat(500) },
      }),
    );
    expect(record.mechanism.baselineClasses.truncated).toBe(8);
    expect(record.mechanism.baselineClasses.full).toBe(492);
    expect(record.mechanism.treatmentClasses.full).toBe(500);
    expect(record.mechanism.changedClasses).toBe(8);
    expect(record.mechanism.transitions).toEqual([
      { from: 'truncated', to: 'full', count: 8 },
      { from: 'full', to: 'full', count: 492 },
    ]);
  });

  it('lists the arm summaries and builds a record that checks to itself', () => {
    const input = claimInput();
    const record = buildLmeRehearsalPair(input);
    expect(record.corpus.tasks).toBe(500);
    expect(record.corpus.arms.map((arm) => arm.id)).toEqual(['baseline', 'treatment']);
    expect(record.corpus.arms[1]!.accuracy).toBe(0.016);
    expect(record.limitations).toHaveLength(8);
    expect(() => checkLmeRehearsalPair(record, input)).not.toThrow();
  });

  it('refuses a drifted record and a wrong schema or source digest', () => {
    const input = claimInput();
    const record = buildLmeRehearsalPair(input);
    const drifted: LmeRehearsalRecord = {
      ...record,
      pair: { ...record.pair, gains: record.pair.gains + 1 },
    };
    expect(() => checkLmeRehearsalPair(drifted, input)).toThrow('record drifted from inputs');
    expect(() => checkLmeRehearsalPair({ ...record, schema: 'other' }, input)).toThrow('schema mismatch');
    expect(() =>
      checkLmeRehearsalPair({ ...record, source: { ...record.source, sha256: 'nothex' } }, input),
    ).toThrow('source sha256 must be a sha256 hex digest');
    expect(() =>
      checkLmeRehearsalPair({ ...record, source: { ...record.source, sha256: 'b'.repeat(64) } }, input),
    ).toThrow('source sha256 mismatch');
  });

  it('prints one line per block with the registered outcome', () => {
    const record = buildLmeRehearsalPair(claimInput());
    const lines = lmeRehearsalPairLines(record);
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe(`metric: ${LME_REHEARSAL_METRIC}`);
    expect(lines[1]).toContain('500 tasks, baseline staged and treatment fresh');
    expect(lines[2]).toContain('arm baseline: baseline-arm correct 0 (0)');
    expect(lines[3]).toContain('arm treatment: treatment-arm correct 8 (0.016)');
    expect(lines[4]).toContain('gains 8 losses 0 net 8, delta 1.6 pp');
    expect(lines[5]).toContain('0 abstention tasks');
    expect(lines[6]).toContain('cost: 1 + 1 = 2 cny, 20 calls');
    expect(lines[7]).toContain('allOffPeak true');
    expect(lines[8]).toContain('classes changed 0');
    expect(lines[8]).toContain('transitions full->full 500');
    expect(lines[9]).toContain('refusalGuard true');
    expect(lines[10]).toContain('outcome: claim — claim true');
    const retired = lmeRehearsalPairLines(buildLmeRehearsalPair(inputOf('0'.repeat(500), '1'.repeat(2) + '0'.repeat(498))));
    expect(retired[9]).toContain('deltaGate false, mcnemar false');
    expect(retired[10]).toContain('outcome: retire — claim false');
  });
});

describe('input validation refuses a malformed fixture', () => {
  const cases: readonly (readonly [string, () => LmeRehearsalInput, RegExp])[] = [
    ['empty tasks', () => inputOf('', ''), /tasks must not be empty/],
    [
      'duplicate tasks',
      () => ({ ...claimInput(), tasks: ['t000', ...tasksOf(499)] }),
      /task ids must be unique/,
    ],
    [
      'one arm',
      () => ({ ...claimInput(), arms: [armOf('baseline', '0'.repeat(500))] }),
      /exactly two arms/,
    ],
    [
      'two baselines',
      () => ({
        ...claimInput(),
        arms: [armOf('baseline', '0'.repeat(500)), { ...armOf('baseline', '0'.repeat(500)), arm: 'x' }],
      }),
      /arm ids must be baseline and treatment/,
    ],
    ['alpha low', () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { alpha: 0 } }), /alpha must lie in \(0, 1\)/],
    ['alpha high', () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { alpha: 1 } }), /alpha must lie in \(0, 1\)/],
    ['delta gate', () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { deltaGatePp: 0 } }), /delta gate must be positive/],
    [
      'parse limit negative',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { treatmentParseFailureLimit: -1 } }),
      /parse-failure limit/,
    ],
    [
      'parse limit fractional',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { treatmentParseFailureLimit: 1.5 } }),
      /parse-failure limit/,
    ],
    [
      'empty baseline arm',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { baselineArm: '  ' } }),
      /baseline arm must be named/,
    ],
    [
      'baseline correct negative',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { baselineCorrect: -1 } }),
      /baseline correct count/,
    ],
    [
      'baseline bill',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { baselineCny: 0 } }),
      /baseline bill must be positive/,
    ],
    [
      'treatment cny ceiling',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { treatmentCeilingCny: 0 } }),
      /treatment ceiling must be positive/,
    ],
    [
      'treatment call ceiling',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { treatmentCeilingCalls: 0 } }),
      /treatment ceiling must be positive/,
    ],
    [
      'pair cny ceiling',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { pairCeilingCny: 0 } }),
      /pair ceiling must be positive/,
    ],
    [
      'pair call ceiling',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { config: { pairCeilingCalls: 0 } }),
      /pair ceiling must be positive/,
    ],
    [
      'abstention outside corpus',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { abstention: ['nope'] }),
      /abstention task nope is outside the corpus/,
    ],
    [
      'duplicate abstention',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { abstention: ['t000', 't000'] }),
      /abstention task ids must be unique/,
    ],
    [
      'total mismatch',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { total: 499 } }),
      /claims 499 tasks/,
    ],
    [
      'outcomes length',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { outcomes: '0'.repeat(499) } }),
      /499 outcomes for 500 tasks/,
    ],
    [
      'classes length',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { taskClasses: 'f'.repeat(499) } }),
      /499 task classes for 500 tasks/,
    ],
    [
      'replay items',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { replay: { items: 499, mismatches: 0, totalsAgree: true, verdictsOk: true } } }),
      /replayed 499 of 500 items/,
    ],
    [
      'replay negative',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { replay: { items: 500, mismatches: -1, totalsAgree: true, verdictsOk: true } } }),
      /mismatches cannot be negative/,
    ],
    [
      'unscored short of failures',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { parseFailures: 2, unscored: ['t000'] } }),
      /parse failures but names only 1/,
    ],
    [
      'negative bands',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { bands: { peak: -1, offPeak: 2 } } }),
      /band counts cannot be negative/,
    ],
    [
      'unscored outside',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { unscored: ['nope'] } }),
      /marks nope unscored, outside the corpus/,
    ],
    [
      'outcome bit',
      () => inputOf('0'.repeat(500), 'x'.repeat(500)),
      /outcomes must be 0 or 1/,
    ],
    [
      'correct count mismatch',
      () => inputOf('0'.repeat(500), '1'.repeat(8) + '0'.repeat(492), { treatment: { correct: 7 } }),
      /carries 8 correct but totals say 7/,
    ],
    [
      'class code',
      () => inputOf('0'.repeat(500), '0'.repeat(500), { treatment: { taskClasses: 'z'.repeat(500) } }),
      /task class code z is not a locus class/,
    ],
    [
      'unscored scored correct',
      () => inputOf('0'.repeat(500), '1' + '0'.repeat(499), { treatment: { unscored: ['t000'] } }),
      /scores t000 correct although its verdict was unparsed/,
    ],
  ];

  it.each(cases)('refuses %s', (_name, build, message) => {
    expect(() => buildLmeRehearsalPair(build())).toThrow(message);
  });
});

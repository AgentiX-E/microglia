/**
 * Tests for the R389 memory unit-budget gate.
 *
 * The committed fixture is recomputed byte for byte, every verdict is flipped on its own rows,
 * the official-shaped sample fixtures are replayed end to end through the cortex store, and every
 * refusal branch is exercised.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  UB_CONFIG,
  UB_LANES,
  UNIT_BUDGET_GATE_METRIC,
  UNIT_BUDGET_GATE_SCHEMA,
  buildMemoryUnitBudgetGate,
  checkMemoryUnitBudgetGate,
  deriveUnitBudgetRows,
  memoryUnitBudgetGateLines,
  ubSha256Hex,
  validateUnitBudgetInput,
  type MemoryUnitBudgetRecord,
  type UbInput,
  type UbRow,
} from '../memory-unit-budget-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-unit-budget-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-unit-budget-r389.json');
const LME_SAMPLE = join(process.cwd(), 'eval', 'fixtures', 'lanes', 'longmemeval-oracle-sample.json');
const LOCOMO_SAMPLE = join(process.cwd(), 'eval', 'fixtures', 'lanes', 'locomo-sample.json');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');

function source() {
  return { path: 'eval/fixtures/memory-unit-budget-gate.json', sha256: ubSha256Hex(FIXTURE_TEXT) };
}

function load(): DeepMutable<Omit<UbInput, 'source'>> {
  return JSON.parse(FIXTURE_TEXT) as DeepMutable<Omit<UbInput, 'source'>>;
}

function build(
  mutate: (input: DeepMutable<Omit<UbInput, 'source'>>) => void = () => {},
): MemoryUnitBudgetRecord {
  const copy = load();
  mutate(copy);
  return buildMemoryUnitBudgetGate({ ...copy, source: source() } as unknown as UbInput);
}

function rowsOf(
  input: DeepMutable<Omit<UbInput, 'source'>>,
  lane: (typeof UB_LANES)[number],
  predicate: (row: UbRow) => boolean = () => true,
): DeepMutable<UbRow>[] {
  return input.rows.filter((row) => row.lane === lane && predicate(row)) as DeepMutable<UbRow>[];
}

function setDesign(
  row: Record<string, any>,
  design: 'turn' | 'session' | 'window',
  hit: number,
  gold: boolean,
): void {
  row[`${design}EvidenceHit`] = hit;
  row[`${design}Complete`] = row['evidenceRefs'] > 0 && hit === row['evidenceRefs'];
  row[`${design}Gold`] = gold;
}

function rejects(mutate: (input: Record<string, any>) => void, message?: string): void {
  const copy = load() as unknown as Record<string, any>;
  mutate(copy);
  const call = (): void =>
    validateUnitBudgetInput({ ...copy, source: source() } as unknown as UbInput);
  if (message === undefined) expect(call).toThrow(RangeError);
  else expect(call).toThrow(message);
}

const SOURCES = [
  { lane: 'longmemeval-s', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
  { lane: 'locomo10', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
];

function minimalRow(lane: 'longmemeval-s' | 'locomo10', stratum: string): UbRow {
  return {
    lane,
    stratum,
    answerable: true,
    budget: 16_000,
    evidenceRefs: 2,
    turnUnits: 2,
    turnChars: 100,
    turnEvidenceHit: 1,
    turnComplete: false,
    turnGold: true,
    sessionUnits: 1,
    sessionChars: 50,
    sessionEvidenceHit: 1,
    sessionComplete: false,
    sessionGold: true,
    windowUnits: 2,
    windowChars: 80,
    windowEvidenceHit: 2,
    windowComplete: true,
    windowGold: true,
    sessionCapChars: 50,
    sessionCapMax: 50,
    windowCapChars: 60,
    windowCapMax: 40,
  };
}

function minimalInput(rows: readonly UbRow[]): UbInput {
  return {
    schema: UNIT_BUDGET_GATE_SCHEMA,
    source: source(),
    config: UB_CONFIG,
    sources: SOURCES,
    rows,
    reference: ['x'],
    notes: ['y'],
  } as unknown as UbInput;
}

describe('the committed R389 record', () => {
  it('recomputes the stored record byte for byte', () => {
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryUnitBudgetRecord;
    checkMemoryUnitBudgetGate(stored, { ...load(), source: source() } as unknown as UbInput);
    expect(stored.metric).toBe(UNIT_BUDGET_GATE_METRIC);
    expect(stored.schema).toBe(UNIT_BUDGET_GATE_SCHEMA);
    expect(stored.config).toEqual(UB_CONFIG);
    expect(stored.verdicts.replicationVerified).toBe(true);
  });

  it('holds the retrieval budget constant while the write unit moves', () => {
    const record = build();
    expect(record.config).toEqual({
      limit: 16,
      maxChars: 16_000,
      windowChars: 1_600,
      stemming: true,
      time: true,
    });
    const lme = record.lanes['longmemeval-s'];
    const locomo = record.lanes.locomo10;
    expect(lme.n).toBe(500);
    expect(locomo.n).toBe(1986);
    expect(lme.answerable).toBe(500);
    expect(locomo.answerable).toBe(1540);
    expect(lme.budget).toBe(16_000);
    expect(locomo.budget).toBe(16_000);
  });

  it('reports window packs above session packs on evidence, complete share and gold', () => {
    const record = build();
    const lme = record.lanes['longmemeval-s'];
    const locomo = record.lanes.locomo10;
    for (const lane of [lme, locomo]) {
      expect(lane.window.evidenceRecall).not.toBeNull();
      expect(lane.session.evidenceRecall).not.toBeNull();
      expect(lane.turn.evidenceRecall).not.toBeNull();
      expect(lane.window.evidenceRecall as number).toBeGreaterThan(lane.session.evidenceRecall as number);
      expect(lane.window.completeShare).toBeGreaterThan(lane.session.completeShare);
      expect(lane.window.goldShare).toBeGreaterThan(lane.session.goldShare);
      expect(lane.window.emptyShare).toBe(0);
      expect(lane.window.meanChars).toBeLessThanOrEqual(lane.budget);
    }
    expect(lme.windowCapacityFit).toBe(lme.answerable);
    expect(lme.sessionCapacityFitShare).toBeLessThan(0.3);
    expect(record.verdicts).toMatchObject({
      windowRecallBeatsSessionOnLongMemEval: true,
      windowCompleteBeatsSessionOnLongMemEval: true,
      windowGoldBeatsSessionOnLongMemEval: true,
      locomoWindowRecallBeatsSession: true,
      locomoWindowRecallBeatsTurn: true,
      locomoWindowCompleteBeatsSession: true,
      locomoWindowCompleteBeatsTurn: true,
      locomoWindowGoldBeatsSession: true,
      locomoWindowGoldBeatsTurn: true,
    });
  });

  it('renders deterministic lines and a flipped replication flag', () => {
    const lines = memoryUnitBudgetGateLines(build());
    expect(lines[0]).toBe(`metric: ${UNIT_BUDGET_GATE_METRIC}`);
    expect(lines.some((line) => line.startsWith('lane longmemeval-s: n=500 answerable=500 budget=16000'))).toBe(
      true,
    );
    expect(lines.some((line) => line.startsWith('lane locomo10: n=1986 answerable=1540 budget=16000'))).toBe(
      true,
    );
    expect(lines.some((line) => line.trimStart().startsWith('window: meanUnits='))).toBe(true);
    expect(lines.some((line) => line.trimStart().startsWith('multi-session: n=133'))).toBe(true);
    expect(lines).toContain('replicationVerified: true');

    const broken = build((input) => {
      input.rows[0]!.budget = 8_000;
    });
    expect(broken.verdicts.budgetHeldConstantAcrossRows).toBe(false);
    expect(memoryUnitBudgetGateLines(broken)).toContain('replicationVerified: false');
  });
});

describe('verdicts are falsifiable one at a time', () => {
  it('flips the LongMemEval window claims when the window rows lose their hits', () => {
    const noWindow = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        setDesign(row as unknown as Record<string, any>, 'window', 0, false);
      }
    });
    expect(noWindow.verdicts.windowRecallBeatsSessionOnLongMemEval).toBe(false);
    expect(noWindow.verdicts.windowCompleteBeatsSessionOnLongMemEval).toBe(false);
    expect(noWindow.verdicts.windowGoldBeatsSessionOnLongMemEval).toBe(false);
    expect(noWindow.verdicts.windowRecallNearTurnOnLongMemEval).toBe(false);
    expect(noWindow.verdicts.windowGoldBeatsTurnOnLongMemEval).toBe(false);
    expect(noWindow.verdicts.windowRaisesCompleteOnEveryLocomoStratum).toBe(true);
  });

  it('flips the LoCoMo window claims when window hits fall below session and turn', () => {
    const noWindow = build((input) => {
      for (const row of rowsOf(input, 'locomo10')) {
        setDesign(row as unknown as Record<string, any>, 'window', 0, false);
      }
    });
    expect(noWindow.verdicts.locomoWindowRecallBeatsSession).toBe(false);
    expect(noWindow.verdicts.locomoWindowRecallBeatsTurn).toBe(false);
    expect(noWindow.verdicts.locomoWindowCompleteBeatsSession).toBe(false);
    expect(noWindow.verdicts.locomoWindowCompleteBeatsTurn).toBe(false);
    expect(noWindow.verdicts.locomoWindowGoldBeatsSession).toBe(false);
    expect(noWindow.verdicts.locomoWindowGoldBeatsTurn).toBe(false);
    expect(noWindow.verdicts.windowRaisesCompleteOnEveryLocomoStratum).toBe(false);
  });

  it('flips the capacity claims through the capacity columns', () => {
    const oneOver = build((input) => {
      const row = rowsOf(input, 'longmemeval-s')[0]!;
      row.windowCapChars = row.budget + 1;
    });
    expect(oneOver.verdicts.windowCapacityFitsEveryLongMemEval).toBe(false);

    const sessionFits = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        row.sessionCapChars = 0;
        row.sessionCapMax = 0;
      }
    });
    expect(sessionFits.lanes['longmemeval-s'].sessionCapacityFit).toBe(500);
    expect(sessionFits.verdicts.sessionCapacityFailsMostLongMemEval).toBe(false);
  });

  it('flips the pack and budget claims through budget, emptiness and unit columns', () => {
    const overBudget = build((input) => {
      input.rows[0]!.windowChars = input.rows[0]!.budget + 1;
    });
    expect(overBudget.verdicts.everyWindowPackRespectsBudget).toBe(false);

    const empty = build((input) => {
      rowsOf(input, 'locomo10')[0]!.windowChars = 0;
    });
    expect(empty.lanes.locomo10.window.emptyShare).toBeGreaterThan(0);
    expect(empty.verdicts.windowPacksAreNeverEmpty).toBe(false);

    const unfilled = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) row.windowChars = 0;
    });
    expect(unfilled.verdicts.windowFillsLongMemEvalBudget).toBe(false);

    const fewerUnits = build((input) => {
      for (const row of input.rows) row.windowUnits = 0;
    });
    expect(fewerUnits.verdicts.windowPacksMoreUnitsThanSession).toBe(false);

    const constantBudget = build((input) => {
      input.rows[0]!.budget = 8_000;
    });
    expect(constantBudget.verdicts.budgetHeldConstantAcrossRows).toBe(false);
  });

  it('flips the per-stratum claim when one LoCoMo stratum regresses', () => {
    const oneStratum = build((input) => {
      for (const row of rowsOf(input, 'locomo10', (r) => r.stratum === 'single-hop')) {
        setDesign(row as unknown as Record<string, any>, 'window', 0, false);
      }
    });
    expect(oneStratum.verdicts.windowRaisesCompleteOnEveryLocomoStratum).toBe(false);
  });

  it('reports null recall when a lane carries no resolved evidence and fails the window claims', () => {
    const noRefs: UbRow[] = [
      { ...minimalRow('longmemeval-s', 'multi-session'), evidenceRefs: 0, turnEvidenceHit: 0, turnComplete: false, sessionEvidenceHit: 0, sessionComplete: false, windowEvidenceHit: 0, windowComplete: false },
      { ...minimalRow('locomo10', 'single-hop'), evidenceRefs: 0, turnEvidenceHit: 0, turnComplete: false, sessionEvidenceHit: 0, sessionComplete: false, windowEvidenceHit: 0, windowComplete: false },
    ];
    const record = buildMemoryUnitBudgetGate(minimalInput(noRefs));
    expect(record.lanes['longmemeval-s'].evidenceRefs).toBe(0);
    expect(record.lanes['longmemeval-s'].turn.evidenceRecall).toBeNull();
    expect(record.lanes['longmemeval-s'].session.evidenceRecall).toBeNull();
    expect(record.lanes['longmemeval-s'].window.evidenceRecall).toBeNull();
    expect(record.lanes['longmemeval-s'].strata['multi-session']?.windowRecall).toBeNull();
    expect(record.lanes.locomo10.window.evidenceRecall).toBeNull();
    expect(record.verdicts.windowRecallBeatsSessionOnLongMemEval).toBe(false);
    expect(record.verdicts.windowRecallNearTurnOnLongMemEval).toBe(false);
    expect(record.verdicts.windowGoldBeatsTurnOnLongMemEval).toBe(false);
    expect(record.verdicts.locomoWindowRecallBeatsSession).toBe(false);
    expect(record.verdicts.locomoWindowGoldBeatsTurn).toBe(false);
    expect(record.verdicts.windowRaisesCompleteOnEveryLocomoStratum).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });

  it('treats a single minimal row pair as a valid input with the expected capacity shares', () => {
    const record = buildMemoryUnitBudgetGate(
      minimalInput([minimalRow('longmemeval-s', 'multi-session'), minimalRow('locomo10', 'single-hop')]),
    );
    expect(record.lanes['longmemeval-s'].window.evidenceRecall).toBe(1);
    expect(record.lanes['longmemeval-s'].sessionCapacityFit).toBe(1);
    expect(record.lanes['longmemeval-s'].windowCapacityFit).toBe(1);
    expect(record.verdicts.windowRecallBeatsSessionOnLongMemEval).toBe(true);
    expect(record.verdicts.sessionCapacityFailsMostLongMemEval).toBe(false);
  });
});

describe('derivation over the official-shaped sample fixtures', () => {
  it('replays both lanes into consistent, paired rows', async () => {
    const lme = await deriveUnitBudgetRows(
      'longmemeval-s',
      JSON.parse(readFileSync(LME_SAMPLE, 'utf8')) as unknown,
    );
    const locomo = await deriveUnitBudgetRows(
      'locomo10',
      JSON.parse(readFileSync(LOCOMO_SAMPLE, 'utf8')) as unknown,
    );
    expect(lme.length).toBeGreaterThan(0);
    expect(locomo.length).toBeGreaterThan(0);
    for (const row of [...lme, ...locomo]) {
      expect(row.budget).toBe(16_000);
      for (const design of ['turn', 'session', 'window'] as const) {
        const hit = row[`${design}EvidenceHit`];
        expect(hit).toBeLessThanOrEqual(row.evidenceRefs);
        expect(row[`${design}Complete`]).toBe(row.evidenceRefs > 0 && hit === row.evidenceRefs);
        expect(row[`${design}Chars`]).toBeLessThanOrEqual(row.budget);
      }
    }
    expect(lme.every((row) => row.answerable)).toBe(true);
    expect(locomo.some((row) => row.stratum === 'adversarial' && !row.answerable)).toBe(true);
    const record = buildMemoryUnitBudgetGate(minimalInput([...lme, ...locomo]));
    expect(record.source.sha256).toBe(source().sha256);
  });

  it('derives zero-reference rows when annotations carry no evidence', async () => {
    const lmeDoc = JSON.parse(readFileSync(LME_SAMPLE, 'utf8')) as Record<string, unknown>[];
    delete lmeDoc[0]!['answer_session_ids'];
    const lme = await deriveUnitBudgetRows('longmemeval-s', lmeDoc);
    const empty = lme.find((row) => row.evidenceRefs === 0);
    expect(empty).toBeDefined();
    expect(empty?.sessionCapChars).toBe(0);
    expect(empty?.windowCapChars).toBe(0);
    expect(empty?.windowComplete).toBe(false);

    const locoDoc = JSON.parse(readFileSync(LOCOMO_SAMPLE, 'utf8')) as Record<string, any>[];
    for (const sample of locoDoc) {
      sample['qa'] = [{ question: 'Unanswered?', answer: 'x', evidence: ['ZZZ:999'], category: 4 }];
    }
    const locomo = await deriveUnitBudgetRows('locomo10', locoDoc);
    expect(locomo.every((row) => row.evidenceRefs === 0)).toBe(true);
    expect(locomo[0]?.windowCapMax).toBe(0);
  });

  it('refuses a fixture that is not a list and a record that drifted', async () => {
    await expect(deriveUnitBudgetRows('longmemeval-s', {})).rejects.toThrow(
      'longmemeval-s fixture must be a list of tasks',
    );
    await expect(deriveUnitBudgetRows('locomo10', {})).rejects.toThrow(
      'locomo10 fixture must be a list of tasks',
    );
    const record = build();
    expect(() =>
      checkMemoryUnitBudgetGate({ ...record, schema: 'other' }, { ...load(), source: source() } as unknown as UbInput),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkMemoryUnitBudgetGate({ ...record, metric: 'drifted' }, { ...load(), source: source() } as unknown as UbInput),
    ).toThrow('memory-unit-budget: the record does not recompute from its inputs');
  });
});

describe('validation refuses malformed inputs', () => {
  it('refuses wrong schema, source and config', () => {
    rejects((input) => {
      input['schema'] = 'other';
    }, `schema must be ${UNIT_BUDGET_GATE_SCHEMA}`);
    rejects((input) => {
      input['config'] = null;
    }, 'config must be an object');
    rejects((input) => {
      input['config']['limit'] = 8;
    }, 'config.limit must be 16');
    rejects((input) => {
      input['config']['maxChars'] = 4000;
    }, 'config.maxChars must be 16000');
    rejects((input) => {
      input['config']['windowChars'] = 800;
    }, 'config.windowChars must be 1600');
    rejects((input) => {
      input['config']['stemming'] = false;
    }, 'config must hold stemming and time at true');
    rejects((input) => {
      input['config']['time'] = false;
    }, 'config must hold stemming and time at true');
    const copy = load() as unknown as Record<string, any>;
    expect(() =>
      validateUnitBudgetInput({ ...copy, source: { path: 'x', sha256: 1 } }),
    ).toThrow('source must carry path and sha256');
    expect(() =>
      validateUnitBudgetInput({ ...copy, source: undefined }),
    ).toThrow('source must carry path and sha256');
    expect(() => validateUnitBudgetInput(null)).toThrow('input must be an object');
  });

  it('refuses malformed sources, rows and text blocks', () => {
    rejects((input) => {
      input['sources'] = 'x';
    }, 'sources must be a non-empty list');
    rejects((input) => {
      input['sources'] = [];
    }, 'sources must be a non-empty list');
    rejects((input) => {
      input['sources'][0] = null;
    }, 'source 0 must be an object');
    rejects((input) => {
      input['sources'][0]['lane'] = 'unknown';
    }, "source 0 has unknown lane 'unknown'");
    rejects((input) => {
      input['sources'][0]['fixture'] = '';
    }, 'source 0.fixture must be a non-empty string');
    rejects((input) => {
      input['rows'] = {};
    }, 'rows must be a non-empty list');
    rejects((input) => {
      input['rows'] = [];
    }, 'rows must be a non-empty list');
    rejects((input) => {
      input['rows'][0] = null;
    }, 'row 0 must be an object');
    rejects((input) => {
      input['rows'][0]['lane'] = 'unknown';
    }, "row 0 has unknown lane 'unknown'");
    rejects((input) => {
      input['rows'][0]['stratum'] = 'nope';
    }, "row 0 has unknown stratum 'nope'");
    rejects((input) => {
      input['rows'][0]['answerable'] = 'yes';
    }, 'row 0.answerable must be a boolean');
    rejects((input) => {
      input['rows'][0]['budget'] = -1;
    }, 'row 0.budget must be a non-negative integer');
    rejects((input) => {
      input['rows'][0]['budget'] = 0;
    }, 'row 0.budget must be positive');
    rejects((input) => {
      input['rows'][0]['turnChars'] = 1.5;
    }, 'row 0.turnChars must be a non-negative integer');
    rejects((input) => {
      const row = input['rows'][0];
      row['windowEvidenceHit'] = row['evidenceRefs'] + 1;
    }, 'row 0.windowEvidenceHit cannot exceed evidenceRefs');
    rejects((input) => {
      input['rows'][0]['sessionComplete'] = !input['rows'][0]['sessionComplete'];
    }, 'row 0.sessionComplete does not match evidenceHit/evidenceRefs');
    rejects((input) => {
      input['reference'] = [];
    }, 'reference must have at least one entry');
    rejects((input) => {
      input['reference'] = [1];
    }, 'reference must be a list of strings');
    rejects((input) => {
      input['notes'] = [];
    }, 'notes must have at least one entry');
    rejects((input) => {
      input['notes'] = ['leaks nl2sql'];
    }, 'input leaks a coupled downstream-domain keyword (nl2sql)');
  });

  it('refuses a build with a missing lane source, missing rows or no answerable rows', () => {
    const noSource = load();
    noSource.sources = noSource.sources.filter((s) => s.lane !== 'locomo10');
    expect(() => buildMemoryUnitBudgetGate({ ...noSource, source: source() } as unknown as UbInput)).toThrow(
      'sources must include every lane',
    );

    const noLocomoRows = load();
    noLocomoRows.rows = noLocomoRows.rows.filter((row) => row.lane !== 'locomo10');
    expect(() => buildMemoryUnitBudgetGate({ ...noLocomoRows, source: source() } as unknown as UbInput)).toThrow(
      "lane 'locomo10' has no rows",
    );

    const noneAnswerable = [
      { ...minimalRow('longmemeval-s', 'multi-session'), answerable: false },
      { ...minimalRow('locomo10', 'single-hop'), answerable: false },
    ];
    expect(() => buildMemoryUnitBudgetGate(minimalInput(noneAnswerable))).toThrow(
      "lane 'longmemeval-s' has no answerable rows",
    );

    const noAnswerableLocomo = [
      minimalRow('longmemeval-s', 'multi-session'),
      { ...minimalRow('locomo10', 'adversarial'), answerable: false },
    ];
    expect(() => buildMemoryUnitBudgetGate(minimalInput(noAnswerableLocomo))).toThrow(
      "lane 'locomo10' has no answerable rows",
    );
  });
});

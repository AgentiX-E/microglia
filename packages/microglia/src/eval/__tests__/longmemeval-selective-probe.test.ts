import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { longMemEvalTasks } from '../memory-lane-adapters.js';
import { laneChunks } from '../memory-lane-cortex-arm.js';
import { buildSessionExtractPrompt } from '../longmemeval-extract-pilot.js';
import type { ExtractPilotRecord } from '../longmemeval-extract-pilot.js';
import { LME_SELECTIVE_INDEX_FIXTURE_SCHEMA } from '../longmemeval-selective-index.js';
import {
  LME_SELECTIVE_PROBE_CALLS,
  LME_SELECTIVE_PROBE_CNY,
  LME_SELECTIVE_PROBE_FIXTURE_REL,
  LME_SELECTIVE_PROBE_SCHEMA,
  LME_SELECTIVE_PROBE_TASKS,
  checkSelectiveProbeFixture,
  deriveSelectiveProbeFixture,
  probeGoNoGo,
  emptyPacksOf,
  selectiveProbeLines,
} from '../longmemeval-selective-probe.js';

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const RELEASE_SHA = 'a'.repeat(64);
const PROVENANCE = {
  releaseSha256: RELEASE_SHA,
  selectiveIndexSha256: 'b'.repeat(64),
  extractPilotSha256: 'c'.repeat(64),
  residualLedgerSha256: 'd'.repeat(64),
};
const CLASSES = ['truncated', 'numeric', 'unretGold', 'unretOther'] as const;

function rawRow(id: string, withSecondSession: boolean): Record<string, unknown> {
  const first = [{ role: 'user', content: `[${id} alpha beta gamma]` }];
  const second = [{ role: 'user', content: '[unrelated filler session text]' }];
  return {
    question_id: id,
    question_type: 'multi-session',
    question: 'alpha beta gamma',
    answer: '42',
    question_date: '2023/05/20 (Sat) 10:00',
    haystack_sessions: withSecondSession ? [first, second] : [first],
    haystack_dates: withSecondSession
      ? ['2023/05/20 (Sat) 10:00', '2023/05/21 (Sun) 10:00']
      : ['2023/05/20 (Sat) 10:00'],
    haystack_session_ids: withSecondSession ? [`${id}_s0`, `${id}_s1`] : [`${id}_s0`],
    answer_session_ids: [`${id}_s0`],
  };
}

type Synthetic = {
  readonly full: Record<string, unknown>[];
  readonly index: Record<string, unknown>;
  readonly pilot: Record<string, unknown>;
  readonly hashes: readonly string[];
};

function synthetic(): Synthetic {
  const full: Record<string, unknown>[] = [];
  const rows: Record<string, unknown>[] = [];
  const extraction: Record<string, unknown>[] = [];
  const hashes: string[] = [];
  for (let n = 0; n < 500; n += 1) {
    const id = `t${String(n).padStart(3, '0')}`;
    const isTarget = n < 22;
    full.push(rawRow(id, isTarget));
    const statement = laneChunks(longMemEvalTasks([rawRow(id, isTarget)])[0]!, 'session', true)[0]!.statement;
    const hash = sha256(buildSessionExtractPrompt(statement));
    hashes.push(hash);
    if (isTarget) extraction.push({ promptSha256: hash });
    const recovered = n < 8;
    rows.push({
      id,
      sessions: isTarget ? 2 : 1,
      selectedChars: statement.length ? [statement.length, statement.length + 1, statement.length + 2, statement.length + 3, statement.length + 4] : [1, 2, 3, 4, 5],
      ansRank: n < 6 ? 1 : 2,
      tokRank: n < 6 ? 1 : 2,
      missClass: isTarget ? CLASSES[n % CLASSES.length]! : null,
      recovered,
    });
  }
  return {
    full,
    index: {
      schema: LME_SELECTIVE_INDEX_FIXTURE_SCHEMA,
      dataset: { name: 'synthetic', tasks: 500, releaseSha256: RELEASE_SHA },
      provenance: {
        releaseSha256: RELEASE_SHA,
        locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
        locusSha256: 'e'.repeat(64),
        pilotPath: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
        pilotSha256: 'f'.repeat(64),
      },
      anchor: {
        pilotRecord: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
        extractionCalls: 1006,
        extractionCny: 3.6142,
        unitCny: 0.003593,
        meanPromptTokens: 2761,
        meanCompletionTokens: 141,
      },
      ingest: { sessions: 1500, overWindowSessions: 1400, overWindowChars: 999999 },
      rows,
    },
    pilot: {
      schema: 'microglia.longmemeval-extract-pilot/1',
      items: [{ id: 't000', extraction }],
    },
    hashes,
  };
}

function validFixture(): ReturnType<typeof deriveSelectiveProbeFixture> {
  const s = synthetic();
  return deriveSelectiveProbeFixture(s.full, s.index, s.pilot, PROVENANCE);
}

function validRecord(): ExtractPilotRecord {
  return {
    schema: 'microglia.longmemeval-extract-pilot/1',
    metric: 'longmemeval-extract-pilot@write-side-fact-index@session-pilot/1',
    model: 'deepseek-flash',
    ceiling: { calls: LME_SELECTIVE_PROBE_CALLS, cny: LME_SELECTIVE_PROBE_CNY },
    targets: { ids: 22, sha256: '1'.repeat(64), ledgerSha256: PROVENANCE.residualLedgerSha256 },
    fixture: { sha256: '2'.repeat(64), tasks: 500 },
    stop: 'completed',
    items: [],
    totals: {
      tasks: 22,
      sessions: 22,
      extractionCalls: 22,
      emptyExtractions: 0,
      notes: 22,
      packChars: 1000,
      calls: 66,
      promptTokens: 1000,
      cachedTokens: 0,
      completionTokens: 500,
      usd: 0.03,
      cny: 0.216,
      parsed: 22,
      parseFailures: 0,
      judged: 22,
      recovered: 4,
      recoveredByClass: { truncated: 2, unretGold: 0, unretOther: 0, numeric: 2 },
    },
    verdicts: {
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      probeComplete: true,
      parseGuard: true,
    },
    outcome: 'proceed',
    reason: 'synthetic',
    limitations: [],
  } as unknown as ExtractPilotRecord;
}

describe('R520 selective probe fixture derivation', () => {
  it('selects the top-1 session for each of the 22 coverage misses and verifies R506 prompt hashes', () => {
    const fixture = validFixture();
    expect(fixture.schema).toBe(LME_SELECTIVE_PROBE_SCHEMA);
    expect(fixture.dataset.tasks).toBe(LME_SELECTIVE_PROBE_TASKS);
    expect(fixture.selected).toHaveLength(22);
    expect(fixture.tasks).toHaveLength(22);
    expect(fixture.targets.ids).toHaveLength(22);
    expect(new Set(fixture.selected.map((row) => row.sessionId)).size).toBe(22);
    expect(fixture.selected.filter((row) => row.coveredR506Recovery)).toHaveLength(6);
    for (let i = 0; i < 22; i += 1) {
      expect(fixture.selected[i]!.sessionId).toBe(`t${String(i).padStart(3, '0')}_s0`);
      expect(fixture.selected[i]!.chars).toBe(fixture.selected[i]!.statement.length);
    }
    const parsed = longMemEvalTasks(fixture.tasks);
    for (const task of parsed) {
      expect(laneChunks(task, 'session', true)).toHaveLength(1);
    }
  });

  it('rejects a non-array released fixture', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture({ data: s.full }, s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a non-object released row', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture([...s.full, 'bad'], s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a released row without a question_id', () => {
    const s = synthetic();
    const bad = s.full.map((row, index) => (index === 0 ? { ...row, question_id: '' } : row));
    expect(() => deriveSelectiveProbeFixture(bad, s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects misaligned haystack arrays', () => {
    const s = synthetic();
    const bad = s.full.map((row, index) =>
      index === 0 ? { ...row, haystack_dates: ['2023/05/20 (Sat) 10:00'] } : row,
    );
    expect(() => deriveSelectiveProbeFixture(bad, s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a non-array session turns entry', () => {
    const s = synthetic();
    const bad = s.full.map((row, index) =>
      index === 0 ? { ...row, haystack_sessions: ['not-an-array', ...(row['haystack_sessions'] as unknown[]).slice(1)] } : row,
    );
    expect(() => deriveSelectiveProbeFixture(bad, s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a bad turn text', () => {
    const s = synthetic();
    const bad = s.full.map((row, index) =>
      index === 0 ? { ...row, haystack_sessions: [[42], ...(row['haystack_sessions'] as unknown[]).slice(1)] } : row,
    );
    expect(() => deriveSelectiveProbeFixture(bad, s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('joins multiple messages of one session into a single statement', () => {
    const s = synthetic();
    const row = s.full[0]!;
    const sessions = row['haystack_sessions'] as { role: string; content: string }[][];
    sessions[0]!.push({ role: 'assistant', content: 'extra assistant turn' });
    const extraction: { promptSha256: string }[] = [];
    for (let i = 0; i < 22; i += 1) {
      const target = s.full[i]!;
      const statement = laneChunks(longMemEvalTasks([target])[0]!, 'session', true)[0]!.statement;
      extraction.push({ promptSha256: sha256(buildSessionExtractPrompt(statement)) });
    }
    const pilot = { items: [{ extraction }] };
    const fixture = deriveSelectiveProbeFixture(s.full, s.index, pilot, PROVENANCE);
    expect(fixture.selected[0]!.statement).toContain('extra assistant turn');
  });

  it('rejects a rank-table target id that is absent from the released fixture', () => {
    const s = synthetic();
    const index = structuredClone(s.index);
    (index as { rows: { id: string }[] }).rows[0]!.id = 'missing_task';
    expect(() => deriveSelectiveProbeFixture(s.full, index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects an invalid R514 index fixture', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full, { schema: 'bad' }, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a released fixture whose population differs from the R514 rank table', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full.slice(0, 499), s.index, s.pilot, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects an R506 pilot without an items array', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full, s.index, { items: 'bad' }, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects an R506 pilot item without an extraction array', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full, s.index, { items: [{ id: 't000' }] }, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a non-object R506 extraction call', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full, s.index, { items: [{ extraction: [7] }] }, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a missing extraction promptSha256', () => {
    const s = synthetic();
    expect(() => deriveSelectiveProbeFixture(s.full, s.index, { items: [{ extraction: [{}] }] }, PROVENANCE)).toThrow(RangeError);
  });

  it('rejects a selection whose statement was never extracted by R506', () => {
    const s = synthetic();
    const pilot = { items: [{ extraction: [{ promptSha256: '0'.repeat(64) }] }] };
    expect(() => deriveSelectiveProbeFixture(s.full, s.index, pilot, PROVENANCE)).toThrow(RangeError);
  });
});

describe('R520 selective probe fixture validation', () => {
  it('accepts the derived fixture', () => {
    const fixture = validFixture();
    expect(checkSelectiveProbeFixture(fixture).selected).toHaveLength(22);
  });

  it.each([
    ['non-object', null],
    ['schema', { ...validFixture(), schema: 'bad' }],
    ['dataset non-object', { ...validFixture(), dataset: 1 }],
    ['dataset name', { ...validFixture(), dataset: { ...validFixture().dataset, name: '' } }],
    ['dataset tasks', { ...validFixture(), dataset: { ...validFixture().dataset, tasks: 1 } }],
    ['dataset releaseSha256', { ...validFixture(), dataset: { ...validFixture().dataset, releaseSha256: '' } }],
    ['provenance non-object', { ...validFixture(), provenance: 1 }],
    ['provenance releaseSha256', { ...validFixture(), provenance: { ...validFixture().provenance, releaseSha256: '' } }],
    ['provenance selectiveIndexSha256', { ...validFixture(), provenance: { ...validFixture().provenance, selectiveIndexSha256: '' } }],
    ['provenance extractPilotSha256', { ...validFixture(), provenance: { ...validFixture().provenance, extractPilotSha256: '' } }],
    ['provenance residualLedgerSha256', { ...validFixture(), provenance: { ...validFixture().provenance, residualLedgerSha256: '' } }],
    ['targets non-object', { ...validFixture(), targets: 1 }],
    ['targets classes non-object', { ...validFixture(), targets: { ...validFixture().targets, classes: [] } }],
    ['targets ids', { ...validFixture(), targets: { ...validFixture().targets, ids: ['t000'] } }],
    ['selected', { ...validFixture(), selected: [] }],
    ['tasks', { ...validFixture(), tasks: [] }],
  ])('rejects %s', (_label, candidate) => {
    expect(() => checkSelectiveProbeFixture(candidate)).toThrow(RangeError);
  });

  it('rejects a non-object selected row', () => {
    const fixture = validFixture();
    expect(() => checkSelectiveProbeFixture({ ...fixture, selected: [1, ...fixture.selected.slice(1)] })).toThrow(RangeError);
  });

  it('rejects repeated selected ids', () => {
    const fixture = validFixture();
    expect(() => checkSelectiveProbeFixture({ ...fixture, selected: [fixture.selected[1], ...fixture.selected.slice(1)] })).toThrow(RangeError);
  });

  it.each(['id', 'sessionId', 'statement', 'chars', 'coveredR506Recovery'] as const)(
    'rejects a bad selected row field %s',
    (field) => {
      const fixture = validFixture();
      const bad = field === 'chars' ? -1 : field === 'coveredR506Recovery' ? 'yes' : '';
      const selected = fixture.selected.map((row, i) => (i === 0 ? { ...row, [field]: bad } : row));
      expect(() => checkSelectiveProbeFixture({ ...fixture, selected })).toThrow(RangeError);
    },
  );

  it('rejects a missing coverage class', () => {
    const fixture = validFixture();
    const classes = { ...fixture.targets.classes, [fixture.targets.ids[0]!]: 'bogus' };
    expect(() => checkSelectiveProbeFixture({ ...fixture, targets: { ...fixture.targets, classes } })).toThrow(RangeError);
  });

  it('rejects extra coverage classes', () => {
    const fixture = validFixture();
    const classes = { ...fixture.targets.classes, extra: 'numeric' };
    expect(() => checkSelectiveProbeFixture({ ...fixture, targets: { ...fixture.targets, classes } })).toThrow(RangeError);
  });

  it('rejects a trimmed task outside selected', () => {
    const fixture = validFixture();
    const s = synthetic();
    expect(() => checkSelectiveProbeFixture({ ...fixture, tasks: [s.full[499], ...fixture.tasks.slice(1)] })).toThrow(RangeError);
  });

  it('rejects a trimmed task carrying two sessions', () => {
    const fixture = validFixture();
    const s = synthetic();
    expect(() => checkSelectiveProbeFixture({ ...fixture, tasks: [s.full[0], ...fixture.tasks.slice(1)] })).toThrow(RangeError);
  });
});

describe('R520 selective probe go/no-go and readout', () => {
  it('approves a 500-task purchase only when every registered condition holds', () => {
    const fixture = validFixture();
    const verdict = probeGoNoGo(validRecord(), fixture);
    expect(verdict).toMatchObject({ recovered: 4, coveredUpper: 6, stop: 'completed', cny: 0.216, go: true });
    expect(verdict.reason).toContain('go:');
  });

  it.each([
    ['stop', { stop: 'cost-ceiling' }],
    ['tasks', { totals: { ...validRecord().totals, tasks: 21 } }],
    ['judged', { totals: { ...validRecord().totals, judged: 21 } }],
    ['recovered', { totals: { ...validRecord().totals, recovered: 3 } }],
    ['cny', { totals: { ...validRecord().totals, cny: 0.51 } }],
  ])('refuses purchase when %s fails', (_label, patch) => {
    const record = { ...validRecord(), ...patch } as ExtractPilotRecord;
    expect(probeGoNoGo(record, validFixture()).go).toBe(false);
    expect(probeGoNoGo(record, validFixture()).reason).toContain('no-go:');
  });

  it('prints the registered readout lines', () => {
    const lines = selectiveProbeLines(validRecord(), validFixture());
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('longmemeval-selective-probe@k1@22-task-paid/1');
    expect(lines[1]).toContain('covered R506 recoveries 6 of 8');
    expect(lines[2]).toContain('66 / 80');
    expect(lines[3]).toContain('0.8 pp');
    expect(lines[4]).toContain('empty-packs:');
    expect(lines[5]).toContain('go:');
  });

  it('prints the no-go readout when the probe fails its gate', () => {
    const record = { ...validRecord(), totals: { ...validRecord().totals, recovered: 2 } } as ExtractPilotRecord;
    const lines = selectiveProbeLines(record, validFixture());
    expect(lines[5]).toContain('no-go:');
    expect(lines[3]).toContain('0.4 pp');
  });

  it('accounts for rendered packs that retain zero units and the notes they discard', () => {
    const items = Array.from({ length: 22 }, (_, i) => ({
      id: `t${String(i).padStart(3, '0')}`,
      notes: 7,
      pack: { rendered: i < 7 ? '' : '- fact', ids: i < 7 ? [] : ['x0000.0001'] },
    }));
    const record = { ...validRecord(), items } as unknown as ExtractPilotRecord;
    expect(emptyPacksOf(record)).toEqual({ empty: 7, tasks: 22, pct: 31.8, notes: 49 });
    const lines = selectiveProbeLines(record, validFixture());
    expect(lines[4]).toContain('empty-packs: 7 of 22 (31.8%)');
    expect(lines[4]).toContain('49 extracted notes');
  });

  it('commits the registered constants and fixture path', () => {
    expect(LME_SELECTIVE_PROBE_CALLS).toBe(80);
    expect(LME_SELECTIVE_PROBE_CNY).toBe(0.5);
    expect(LME_SELECTIVE_PROBE_TASKS).toBe(22);
    expect(LME_SELECTIVE_PROBE_FIXTURE_REL).toBe('eval/fixtures/longmemeval-selective-probe-r520.json');
  });
});

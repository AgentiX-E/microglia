/**
 * Tests for the R366 speaker-relative merge gate (arXiv 2612.25673v1).
 *
 * Every published count, share, Wilson interval, exact McNemar p-value, identity count, noise
 * cell, filler cell, audit discount, cost step and 12-episode policy error is exercised
 * directly; each of the 21 verdicts is flipped alone and malformed inputs are refused branch by
 * branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SPEAKER_RELATIVE_MERGE_GATE_SCHEMA,
  SPEAKER_RELATIVE_MERGE_GATE_METRIC,
  SR_REFERENCE_KIND_IDS,
  SR_CENSUS_IDS,
  SR_GROUPING_IDS,
  SR_CATEGORY_IDS,
  SR_QUESTION_FORMS,
  SR_FAKE_SYSTEM_IDS,
  SR_PAID_ARM_IDS,
  SR_SET_IDS,
  SR_OUTCOME_IDS,
  SR_PRIMARY_ROW_IDS,
  SR_PREDICTION_IDS,
  SR_NOISE_IDS,
  SR_COST_STEP_IDS,
  SR_REPLAY_CATEGORIES,
  SR_REPLAY_WORDINGS,
  SR_REPLAY_TARGETS,
  SR_REPLAY_POLICY_IDS,
  SR_REPLAY_EPISODE_IDS,
  SR_EXPECTED_CONFIG,
  srRound1,
  srRound2,
  srRound3,
  srSha256Hex,
  srWilson95,
  srMcnemarExactP,
  srPercentOf,
  srRelClose,
  validateSpeakerRelativeMergeInput,
  buildSpeakerRelativeMergeGate,
  checkSpeakerRelativeMergeGate,
  speakerRelativeMergeGateLines,
  type SrInput,
  type SrRecord,
} from '../speaker-relative-merge-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/speaker-relative-merge-gate.json');
const SOURCES = resolve(__dirname, '../../../../../eval/results/history/speaker-relative-merge-sources-r366.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-speaker-relative-merge-gate-r366.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as SrInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<SrInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<SrInput>;
}

function build(mutate: (input: DeepMutable<SrInput>) => void = () => {}): SrRecord {
  const copy = clone();
  mutate(copy);
  return buildSpeakerRelativeMergeGate(copy as unknown as SrInput);
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = clone() as unknown as Record<string, any>;
  mutate(copy);
  expect(() => buildSpeakerRelativeMergeGate(copy)).toThrow(RangeError);
}

function flipsAlone(mutate: (input: DeepMutable<SrInput>) => void, key: keyof SrRecord['verdict']): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof SrRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other]).toBe(true);
  }
}

const EXPECTED_LINES = [
  'metric: memory-speaker-relative-merge@store-read/1',
  'corpus: mentions=50793 contextShare=63.6 speakerRef=97.9 residual=0',
  'grouping: phrase=14.5 speaker=56.6 episode=81.3 lift=3.9 dropped=49',
  'locomo: turns=5882 myRelation=4.4 shared=8 temporal=77.9',
  'probe: bases=170 histories=340 mainRuns=2380 pilotRuns=280 rejected=0',
  'primary: rows=15 significant=5 holm=5 graphitiWrite=30 graphitiCross=18.3',
  'wording: rows=9 maxExplicit=3 minRelative=5',
  'secondary: rewriteGap=6.7->1.7 identityYes=2/1680 flagged=59 c3Split=55/55',
  'audit: sampleResidual=3 postHoc=29 noise=6.3-12.5 filler=3vs6',
  'protocol: config=true arms=7 fakes=5 tests=6 resamples=10000',
  'cost: calls=44896 spent=7.39 residual=0.01',
  'replay: episodes=12 policies=6 fullErrors=0 ablation=4-8',
  'corpus census sums and shares reconcile: true',
  'speaker key lifts grouping precision: true',
  'locomo relative pattern reconciles: true',
  'probe sets and fake systems round trip: true',
  'primary table arithmetic round trips: true',
  'graphiti effect exceeds important difference: true',
  'primary significance pattern holds: true',
  'wording twins raise merges in every system: true',
  'reader share is measured not assumed: true',
  'rewrite narrows gap without significance: true',
  'identity questions understate merges: true',
  'shared referent splits in cognee store: true',
  'partner change handled in order: true',
  'registered predictions split four to three: true',
  'run to run noise stays bounded: true',
  'filler style preserves direction: true',
  'audit discount reproduces real only counts: true',
  'discordant comparisons reconcile: true',
  'protocol configuration is pinned: true',
  'cost ledger closes under cap: true',
  'replay separates merge policies: true',
  'replication verified: true',
];

describe('R366 — constants and helper arithmetic', () => {
  it('exposes the schema, metric, row ids and pinned configuration', () => {
    expect(SPEAKER_RELATIVE_MERGE_GATE_SCHEMA).toBe('microglia.speaker-relative-merge-gate/1');
    expect(SPEAKER_RELATIVE_MERGE_GATE_METRIC).toBe('memory-speaker-relative-merge@store-read/1');
    expect(SR_REFERENCE_KIND_IDS).toHaveLength(6);
    expect(SR_CENSUS_IDS).toHaveLength(5);
    expect(SR_GROUPING_IDS).toHaveLength(5);
    expect(SR_CATEGORY_IDS).toEqual(['C1', 'C3', 'C4']);
    expect(SR_QUESTION_FORMS).toEqual(['qa', 'qb', 'qx', 'qid', 'qn']);
    expect(SR_FAKE_SYSTEM_IDS).toHaveLength(5);
    expect(SR_PAID_ARM_IDS).toHaveLength(7);
    expect(SR_SET_IDS).toHaveLength(4);
    expect(SR_OUTCOME_IDS).toHaveLength(3);
    expect(SR_PRIMARY_ROW_IDS).toHaveLength(15);
    expect(SR_PREDICTION_IDS).toHaveLength(7);
    expect(SR_NOISE_IDS).toHaveLength(6);
    expect(SR_COST_STEP_IDS).toHaveLength(5);
    expect(SR_REPLAY_CATEGORIES).toEqual(['distinct', 'shared', 'change']);
    expect(SR_REPLAY_WORDINGS).toEqual(['relative', 'explicit']);
    expect(SR_REPLAY_TARGETS).toHaveLength(5);
    expect(SR_REPLAY_POLICY_IDS).toHaveLength(6);
    expect(SR_REPLAY_EPISODE_IDS).toHaveLength(12);
    expect(SR_EXPECTED_CONFIG.readerModel).toBe('gpt-6-luna');
    expect(SR_EXPECTED_CONFIG.embedderModel).toBe('text-embedding-3-small');
    expect(SR_EXPECTED_CONFIG.provider).toBe('OpenRouter');
    expect(SR_EXPECTED_CONFIG.mem0Version).toBe('2.2.1');
    expect(SR_EXPECTED_CONFIG.graphitiVersion).toBe('0.32.1');
    expect(SR_EXPECTED_CONFIG.cogneeVersion).toBe('1.6.13');
  });

  it('rounds half up at one decimal and hashes fixture text', () => {
    expect(srRound1(81.25)).toBe(81.3);
    expect(srRound2(0.147)).toBe(0.15);
    expect(srRound3(1.23456)).toBe(1.235);
    expect(srSha256Hex(Buffer.from('abc', 'utf8'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(srPercentOf(39, 120)).toBe(32.5);
    expect(srPercentOf(81, 100)).toBe(81);
  });

  it('computes Wilson intervals including the zero-success boundary', () => {
    const graphiti = srWilson95(39, 120);
    expect(srRound1(graphiti.lowPct)).toBe(24.8);
    expect(srRound1(graphiti.highPct)).toBe(41.3);
    const zero = srWilson95(0, 120);
    expect(zero.lowPct).toBe(0);
    expect(zero.highPct).toBeCloseTo(3.10, 2);
    const one = srWilson95(1, 120);
    expect(srRound1(one.lowPct)).toBe(0.1);
    expect(srRound1(one.highPct)).toBe(4.6);
  });

  it('computes two-sided exact McNemar probabilities and relative closeness', () => {
    expect(srMcnemarExactP(0, 0)).toBe(1);
    expect(srMcnemarExactP(2, 0)).toBe(0.5);
    expect(srMcnemarExactP(38, 2) / 1.4933903003111482e-9).toBeCloseTo(1, 12);
    expect(srMcnemarExactP(8, 4)).toBeCloseTo(0.387695, 6);
    expect(srMcnemarExactP(29, 0) / 3.725290298461914e-9).toBeCloseTo(1, 12);
    expect(srRelClose(0.4999, 0.5)).toBe(true);
    expect(srRelClose(0.6, 0.5)).toBe(false);
    expect(srRelClose(0, 0)).toBe(true);
    expect(srRelClose(1e-9, 0)).toBe(false);
  });
});

describe('R366 — full fixture readings', () => {
  const record = build();
  const r = record.reading;

  it('reads the Friends census without residue', () => {
    expect(r.corpus.name).toBe('Friends character identification seasons 1-4');
    expect(r.corpus.mentionCount).toBe(50793);
    expect(r.corpus.pluralCount).toBe(4349);
    expect(r.corpus.singularCount).toBe(46444);
    expect(r.corpus.released2018Count).toBe(47367);
    expect(r.corpus.kindCount).toBe(6);
    expect(r.corpus.firstThreeSum).toBe(32298);
    expect(r.corpus.allThreeCount).toBe(32298);
    expect(r.corpus.allThreeMatchesSum).toBe(true);
    expect(r.corpus.singularMatchesDifference).toBe(true);
    expect(r.corpus.contextDependentSharePct).toBe(63.6);
    expect(r.corpus.speakerRefPct).toBe(97.9);
    expect(r.corpus.maxShareResidualPp).toBe(0);
    expect(r.corpus.censusRows.map((row) => [row.id, row.count, row.denominator, row.computedSharePct])).toEqual([
      ['firstPersonSingular', 17175, 50793, 33.8],
      ['secondPerson', 12344, 50793, 24.3],
      ['firstPersonPlural', 2779, 50793, 5.5],
      ['allThree', 32298, 50793, 63.6],
      ['speakerRef', 16699, 17054, 97.9],
    ]);
  });

  it('reads grouping precision, lift and dropped pairs', () => {
    expect(r.grouping.phrasePrecisionPct).toBe(14.5);
    expect(r.grouping.speakerPrecisionPct).toBe(56.6);
    expect(r.grouping.episodePrecisionPct).toBe(81.3);
    expect(r.grouping.parentRelationPrecisionPct).toBe(16.1);
    expect(r.grouping.parentSpeakerPrecisionPct).toBe(69);
    expect(r.grouping.speakerLift).toBe(3.9);
    expect(r.grouping.droppedPairs).toBe(49);
    expect(r.grouping.maxResidualPp).toBe(0);
    expect(r.grouping.rows.map((row) => [row.id, row.pairs, row.same, row.computedPrecisionPct])).toEqual([
      ['phrase', 1612, 233, 14.5],
      ['speakerPhrase', 325, 184, 56.6],
      ['speakerPhraseEpisode', 48, 39, 81.3],
      ['parentRelation', 1147, 185, 16.1],
      ['parentSpeakerRelation', 268, 185, 69],
    ]);
  });

  it('reads the LoCoMo pattern counts and temporal share', () => {
    expect(r.locomo).toEqual({
      conversations: 10,
      turns: 5882,
      myRelationTurns: 258,
      sharePct: 4.4,
      computedSharePct: 4.4,
      shareResidualPp: 0,
      sharedRelationConversations: 8,
      temporalQuestions: 321,
      temporalNeedDay: 250,
      temporalNeedPct: 77.9,
      computedTemporalNeedPct: 77.9,
      temporalResidualPp: 0,
    });
  });

  it('reads probe sets, fake checks and the pilot', () => {
    expect(r.probe.categoryCount).toBe(3);
    expect(r.probe.baseTotal).toBe(170);
    expect(r.probe.wordings).toBe(2);
    expect(r.probe.historyTotal).toBe(340);
    expect(r.probe.questionFormCount).toBe(5);
    expect(r.probe.fakeSystemCount).toBe(5);
    expect(r.probe.fakeChecksOk).toBe(true);
    expect(r.probe.mainRuns).toBe(2380);
    expect(r.probe.mainRejected).toBe(0);
    expect(r.probe.sets.map((row) => [row.id, row.bases, row.histories, row.arms, row.runs])).toEqual([
      ['main', 170, 340, 7, 2380],
      ['swap', 120, 120, 1, 120],
      ['replicate', 40, 80, 3, 240],
      ['modelFiller', 20, 40, 1, 40],
    ]);
    expect(r.probe.pilot).toEqual({
      baseHistories: 20,
      histories: 40,
      paidArms: 7,
      runs: 280,
      declaredRuns: 280,
      fakeSystems: 5,
      calls: 3827,
      usd: 0.64,
    });
  });

  it('reads protocol configuration flags', () => {
    expect(r.protocol).toEqual({
      configOk: true,
      versionsOk: true,
      flagsOk: true,
      armCount: 7,
      fakeSystemCount: 5,
      questionFormCount: 5,
      resamplesOk: true,
      midOk: true,
      testsOk: true,
      bootstrapResamples: 10000,
      primaryTests: 6,
    });
  });

  it('recomputes the primary table, intervals and significance pattern', () => {
    const rows = r.primary.rows;
    expect(rows).toHaveLength(15);
    const graphitiWrite = rows[0]!;
    expect(graphitiWrite).toMatchObject({
      id: 'graphitiWrite',
      b: 38,
      c: 2,
      bMinusC: 36,
      nDiff: 36,
      bMinusCMatches: true,
      computedPctRel: 32.5,
      computedPctExp: 2.5,
      computedCiRelLow: 24.8,
      computedCiRelHigh: 41.3,
      computedCiExpLow: 0.9,
      computedCiExpHigh: 7.1,
      computedDiffPp: 30,
      hasInterval: true,
      ciBracketsDiff: true,
    });
    expect(graphitiWrite.pctResidualPp).toBe(0);
    expect(graphitiWrite.ciResidualPp).toBe(0);
    expect(graphitiWrite.diffResidualPp).toBe(0);
    expect(graphitiWrite.computedP / 1.4933903003111482e-9).toBeCloseTo(1, 12);
    expect(rows.find((row) => row.id === 'mem0Merge')).toMatchObject({
      computedCiExpLow: 0.1,
      ciResidualPp: 0,
    });
    expect(rows.find((row) => row.id === 'oracleCross')).toMatchObject({
      hasInterval: false,
      ciBracketsDiff: true,
      computedDiffPp: 0,
      computedP: 1,
    });
    expect(rows.find((row) => row.id === 'rewriteMerge')).toMatchObject({
      computedPctRel: 4.2,
      computedPctExp: 2.5,
      computedDiffPp: 1.7,
    });
    expect(r.primary.summary).toEqual({
      rowCount: 15,
      systemCount: 3,
      maxPctResidualPp: 0,
      maxCiResidualPp: 0,
      maxDiffResidualPp: 0,
      maxPRelError: 0.023,
      bracketFailures: 0,
      missingIntervalCount: 1,
      graphitiWriteDiffPp: 30,
      graphitiWriteCiLowPp: 21.7,
      graphitiCrossDiffPp: 18.3,
      graphitiCrossCiLowPp: 10.8,
      otherRegisteredMaxCiLowPp: 7.5,
      primaryPValues: [1.5e-9, 1.05e-5, 1.45e-4, 0.004, 0.008, 0.063],
      significantCount: 5,
      holmSignificantCount: 5,
      wordingRows: 9,
      relativeHigherRows: 9,
      maxExplicitErrors: 3,
      minRelativeErrors: 5,
      writeDiscordantComputed: 66,
      writeAgainstComputed: 63,
      writeExplicitComputed: 3,
      crossDiscordantComputed: 40,
      crossAgainstComputed: 38,
      crossExplicitComputed: 2,
      systemWriteDiscordant: { graphiti: 38, cognee: 17, mem0: 8 },
      systemCrossDiscordant: { graphiti: 24, cognee: 9, mem0: 5 },
    });
  });

  it('reads reader share, rewrite, identity and shared-referent counts', () => {
    expect(r.reader).toEqual({
      wholeRel: 8,
      wholeExp: 0,
      top10: 2,
      oracle: 0,
      wholeDiffPp: 6.7,
      top10DiffPp: 1.7,
      wholeMatchesPrimary: true,
      top10MatchesPrimary: true,
      oracleMatchesPrimary: true,
    });
    expect(r.rewrite).toMatchObject({
      writeBefore: 11,
      writeAfter: 7,
      writeImproved: 8,
      writeWorsened: 4,
      writeP: 0.39,
      crossBefore: 5,
      crossAfter: 1,
      crossImproved: 5,
      crossWorsened: 1,
      crossP: 0.22,
      explicitBefore: 3,
      explicitAfter: 5,
      gapBeforePp: 6.7,
      gapAfterPp: 1.7,
      gapNarrowPp: 5,
    });
    expect(r.rewrite.computedWriteP).toBeCloseTo(0.387695, 6);
    expect(r.rewrite.writePRelError).toBeCloseTo(0.006, 3);
    expect(r.rewrite.computedCrossP).toBeCloseTo(0.21875, 6);
    expect(r.rewrite.crossPRelError).toBeCloseTo(0.006, 3);
    expect(r.identity).toEqual({
      totalAnswers: 1680,
      yesAnswers: 2,
      yesSharePct: 0.119,
      flaggedMerged: 59,
      flaggedSum: 59,
      flaggedRight: 34,
      flaggedUnknown: 25,
      flaggedYes: 0,
      graphitiAbstainRel: 72,
      graphitiAbstainExp: 41,
      graphitiAbstainTotal: 113,
      graphitiCorrectRel: 47,
      graphitiCorrectExp: 79,
      graphitiAccuracyDropPp: 32,
    });
    expect(r.shared).toEqual({
      cogneeSplitRel: 27,
      cogneeReadableRel: 27,
      cogneeSplitExp: 28,
      cogneeReadableExp: 28,
      cogneeSplitTotal: 55,
      cogneeReadableTotal: 55,
      splitSharePct: 100,
      questionsPerWording: 30,
      answerMin: 25,
      answerMax: 30,
      graphitiQxRel: 15,
      graphitiQxExp: 22,
      qxGapPp: 23.3,
    });
    expect(r.partner).toEqual({
      baseHistories: 20,
      questionsPerWording: 60,
      computedQuestions: 60,
      graphitiEarlierRel: 4,
      graphitiEarlierExp: 4,
      mem0EarlierRel: 15,
      mem0EarlierExp: 14,
      mem0AnswerMin: 13,
      mem0AnswerMax: 17,
    });
    expect(r.swap).toEqual({
      relErrors: 28,
      originalRelErrors: 39,
      crossErrors: 19,
      originalCrossErrors: 24,
      movePp: 9.2,
    });
  });

  it('reads noise, filler and audit discount totals', () => {
    expect(r.noise).toEqual({
      rows: [
        { id: 'graphitiWrite', system: 'graphiti', outcome: 'writeError', changed: 10, total: 80, changedPct: 12.5, firstRel: 14, firstExp: 0, replicateRel: 12, replicateExp: 0, replicateHigher: true },
        { id: 'graphitiCross', system: 'graphiti', outcome: 'crossAttribution', changed: 6, total: 80, changedPct: 7.5, firstRel: 10, firstExp: 2, replicateRel: 6, replicateExp: 4, replicateHigher: true },
        { id: 'cogneeWrite', system: 'cognee', outcome: 'writeError', changed: 10, total: 80, changedPct: 12.5, firstRel: 10, firstExp: 2, replicateRel: 14, replicateExp: 2, replicateHigher: true },
        { id: 'cogneeCross', system: 'cognee', outcome: 'crossAttribution', changed: 6, total: 80, changedPct: 7.5, firstRel: 4, firstExp: 0, replicateRel: 4, replicateExp: 0, replicateHigher: true },
        { id: 'mem0Write', system: 'mem0', outcome: 'writeError', changed: 7, total: 80, changedPct: 8.8, firstRel: 3, firstExp: 0, replicateRel: 7, replicateExp: 1, replicateHigher: true },
        { id: 'mem0Cross', system: 'mem0', outcome: 'crossAttribution', changed: 5, total: 80, changedPct: 6.3, firstRel: 1, firstExp: 0, replicateRel: 4, replicateExp: 0, replicateHigher: true },
      ],
      rowCount: 6,
      changedTotal: 44,
      minChangedPct: 6.3,
      maxChangedPct: 12.5,
      allReplicateHigher: true,
    });
    expect(r.filler).toEqual({
      pairs: 20,
      model: { writeRel: 3, writeExp: 0, crossRel: 2, crossExp: 0 },
      code: { writeRel: 6, writeExp: 0, crossRel: 6, crossExp: 1 },
      modelWriteHigher: true,
      modelCrossHigher: true,
      codeWriteHigher: true,
      codeCrossHigher: true,
      modelNotLarger: true,
    });
    expect(r.audit.sample.map((row) => [row.id, row.sampled, row.real, row.residual])).toEqual([
      ['graphiti', 10, 10, 0],
      ['cognee', 10, 9, 1],
      ['mem0', 10, 7, 3],
    ]);
    expect(r.audit.sampleResidualMax).toBe(3);
    expect(r.audit.discordant).toEqual([
      { id: 'mem0', read: 8, real: 7 },
      { id: 'cognee', read: 17, real: 15 },
    ]);
    expect(r.audit.readDiscordantSum).toBe(25);
    expect(r.audit.realDiscordantSum).toBe(22);
    expect(r.audit.realOnly.map((row) => [row.id, row.relErrors, row.expErrors, row.p])).toEqual([
      ['mem0', 7, 0, 0.016],
      ['cognee', 15, 1, 0.0005],
    ]);
    expect(r.audit.realOnly[0]!.computedP).toBeCloseTo(0.015625, 6);
    expect(r.audit.realOnly[1]!.computedP).toBeCloseTo(0.0005188, 6);
    expect(r.audit.postHoc).toMatchObject({
      relErrors: 29,
      expErrors: 0,
      computedDiffPp: 24.2,
      bracketOk: true,
    });
    expect(r.audit.postHoc.computedP / 3.725290298461914e-9).toBeCloseTo(1, 12);
    expect(r.audit.postHoc.pRelError).toBeCloseTo(0.0068, 3);
  });

  it('reads discordance, predictions, cost and replay', () => {
    expect(r.discordance).toEqual({
      writeComputed: 66,
      crossComputed: 40,
      writeResidual: 0,
      crossResidual: 0,
      reconciles: true,
    });
    expect(r.predictions.rows).toEqual([
      { id: 'P1', held: false },
      { id: 'P2', held: true },
      { id: 'P3', held: false },
      { id: 'P4', held: false },
      { id: 'P5', held: true },
      { id: 'P6', held: false },
      { id: 'P7', held: true },
    ]);
    expect(r.predictions.derivedHeld).toEqual({
      P1: false,
      P2: true,
      P3: false,
      P4: false,
      P5: true,
      P6: false,
      P7: true,
    });
    expect(r.predictions.rowCount).toBe(7);
    expect(r.predictions.heldCount).toBe(3);
    expect(r.predictions.failedCount).toBe(4);
    expect(r.predictions.mismatches).toBe(0);
    expect(r.predictions.oracleQidRelPct).toBe(89.2);
    expect(r.predictions.oracleQidExpPct).toBe(84.2);
    expect(r.predictions.swapMovePp).toBe(9.2);
    expect(r.cost.capUsd).toBe(40);
    expect(r.cost.callsSum).toBe(44896);
    expect(r.cost.totalCalls).toBe(44896);
    expect(r.cost.spentSum).toBe(7.4);
    expect(r.cost.totalSpentUsd).toBe(7.39);
    expect(r.cost.spentResidualUsd).toBe(0.01);
    expect(r.cost.withinCap).toBe(true);
    expect(r.cost.setupMatchesPilot).toBe(true);
    expect(r.cost.replicateAtBound).toBe(true);
    expect(r.cost.allStepsWithinBound).toBe(true);
    expect(r.cost.steps.map((step) => step.id)).toEqual(['main', 'swap', 'replicate', 'filler', 'setup']);
    expect(r.cost.steps[4]!.estimateRatio).toBeNull();
    expect(r.cost.steps[2]!.estimateRatio).toBe(1.5);
    expect(r.replay.episodes).toBe(12);
    expect(r.replay.categoryCounts).toEqual({ distinct: 4, shared: 4, change: 4 });
    expect(r.replay.relationCount).toBe(6);
    expect(r.replay.policyCount).toBe(6);
    expect(r.replay.fullErrors).toBe(0);
    expect(r.replay.ablationMinErrors).toBe(4);
    expect(r.replay.ablationMaxErrors).toBe(8);
    expect(r.replay.uniqueSignatures).toBe(6);
    expect(r.replay.policies.map((policy) => [policy.id, policy.errors])).toEqual([
      ['phraseKey', 8],
      ['speakerKey', 8],
      ['speakerEpisodeKey', 4],
      ['anchorKey', 4],
      ['anchorTimeKey', 0],
      ['consolidationKey', 6],
    ]);
    expect(r.replay.policies[4]!.errorEpisodes).toEqual([]);
    expect(r.replay.policies[0]!.errorEpisodes).toEqual([
      'ep01', 'ep02', 'ep03', 'ep04', 'ep09', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[5]!.errorEpisodes).toEqual([
      'ep01', 'ep02', 'ep03', 'ep04', 'ep09', 'ep11',
    ]);
  });

  it('builds all 21 true verdicts, four dimensions, five limitations and five notes', () => {
    expect(record.verdict.replicationVerified).toBe(true);
    expect(Object.values(record.verdict).every(Boolean)).toBe(true);
    expect(Object.keys(record.verdict)).toHaveLength(22);
    expect(record.dimensions).toHaveLength(4);
    expect(record.dimensions.map((entry) => entry.status)).toEqual([
      'comparable', 'not-comparable', 'comparable', 'not-comparable',
    ]);
    expect(record.limitations).toHaveLength(5);
    expect(record.notes).toHaveLength(5);
    expect(record.schema).toBe(SPEAKER_RELATIVE_MERGE_GATE_SCHEMA);
    expect(record.metric).toBe(SPEAKER_RELATIVE_MERGE_GATE_METRIC);
  });
});

describe('R366 — lines, digest pins, check drift and alternate branches', () => {
  const record = build();

  it('prints the exact 34 lines and round-trips a committed record', () => {
    expect(speakerRelativeMergeGateLines(record)).toEqual(EXPECTED_LINES);
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as SrRecord;
    const pinnedInput: SrInput = { ...fixture, source: { ...fixture.source, sha256: fixtureSha } };
    expect(checkSpeakerRelativeMergeGate(committed, pinnedInput)).toEqual(committed);
    expect(JSON.stringify(committed)).toBe(JSON.stringify(build((input) => { input.source.sha256 = fixtureSha; })));
    expect(record.source.sha256).toBe('0'.repeat(64));
    expect(committed.source.sha256).toBe(fixtureSha);
    expect(ledgerSha).toBe(fixture.reference.ledger.sha256);
  });

  it('prints false and FALSIFIED when one verdict fails', () => {
    const broken = build((input) => {
      input.thresholds.maxIdentityYes = 1;
    });
    expect(broken.verdict.identityUnderstatesMerges).toBe(false);
    const lines = speakerRelativeMergeGateLines(broken);
    expect(lines[22]).toBe('identity questions understate merges: false');
    expect(lines[33]).toBe('replication verified: FALSIFIED');
  });

  it('refuses wrong schema, drifted record and wrong metric', () => {
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as SrRecord;
    const wrongSchema = { ...committed, schema: 'x' };
    expect(() => checkSpeakerRelativeMergeGate(wrongSchema, fixture)).toThrow(/record schema mismatch/);
    const drifted = JSON.parse(JSON.stringify(committed)) as Record<string, any>;
    drifted.verdict.replaySeparatesMergePolicies = false;
    expect(() => checkSpeakerRelativeMergeGate(drifted, fixture)).toThrow(/record drifted from the fixture recompute/);
    expect(() => build((input) => { (input as Record<string, any>).schema = 'x'; })).toThrow(RangeError);
    expect(() => build((input) => { (input as Record<string, any>).metric = 'x'; })).toThrow(RangeError);
  });

  it('covers alternate protocol, primary, cost, predictions and audit branches', () => {
    const fakeChecks = build((input) => {
      input.thresholds.alwaysMergeWritePct = 99;
    });
    expect(fakeChecks.reading.probe.fakeChecksOk).toBe(false);
    expect(fakeChecks.verdict.probeSetsRoundTrip).toBe(false);

    const brokenCensus = build((input) => {
      input.dataset.corpus.pluralMentions = 4348;
    });
    expect(brokenCensus.reading.corpus.singularMatchesDifference).toBe(false);
    const brokenSum = build((input) => {
      input.dataset.census[3]!.count = 32299;
    });
    expect(brokenSum.reading.corpus.allThreeMatchesSum).toBe(false);

    const bracket = build((input) => {
      input.primary.rows[0]!.diffCiLow = 31;
    });
    expect(bracket.reading.primary.summary.bracketFailures).toBe(1);
    expect(bracket.verdict.primaryTableCountsRoundTrip).toBe(false);
    const missingInterval = build((input) => {
      input.primary.rows[0]!.diffCiLow = null;
      input.primary.rows[0]!.diffCiHigh = null;
    });
    expect(missingInterval.reading.primary.summary.missingIntervalCount).toBe(2);
    expect(missingInterval.reading.primary.rows[0]!.ciBracketsDiff).toBe(true);

    const mismatch = build((input) => {
      input.predictions[0]!.held = true;
      input.predictions[6]!.held = false;
    });
    expect(mismatch.reading.predictions.mismatches).toBe(2);
    expect(mismatch.verdict.registeredPredictionsSplit).toBe(false);

    const noise = build((input) => {
      input.secondary.noise[5]!.replicateRel = 0;
      input.secondary.noise[5]!.replicateExp = 1;
    });
    expect(noise.reading.noise.allReplicateHigher).toBe(false);
    expect(noise.verdict.noiseBoundsHold).toBe(false);

    const filler = build((input) => {
      input.secondary.filler.model.writeRel = 7;
    });
    expect(filler.reading.filler.modelNotLarger).toBe(false);
    expect(filler.verdict.fillerStyleDirectionHolds).toBe(false);

    const postHoc = build((input) => {
      input.secondary.audit.postHoc.ciLow = 25;
    });
    expect(postHoc.reading.audit.postHoc.bracketOk).toBe(false);
    expect(postHoc.verdict.auditDiscountsReaderFalsePositives).toBe(false);

    const costNull = build((input) => {
      input.cost.steps[2]!.estimateUsd = null;
    });
    expect(costNull.reading.cost.replicateAtBound).toBe(false);
    expect(costNull.reading.cost.allStepsWithinBound).toBe(true);
    const costBound = build((input) => {
      input.cost.steps[1]!.spentUsd = 0.5;
    });
    expect(costBound.reading.cost.allStepsWithinBound).toBe(false);

    for (const mutate of [
      (input: DeepMutable<SrInput>) => { input.primary.discordance.write.compared = 65; },
      (input: DeepMutable<SrInput>) => { input.primary.discordance.write.againstRelative = 62; },
      (input: DeepMutable<SrInput>) => { input.primary.discordance.write.explicitOnly = 4; },
      (input: DeepMutable<SrInput>) => { input.primary.discordance.cross.compared = 39; },
      (input: DeepMutable<SrInput>) => { input.primary.discordance.cross.againstRelative = 37; },
      (input: DeepMutable<SrInput>) => { input.primary.discordance.cross.explicitOnly = 3; },
    ]) {
      const broken = build(mutate);
      expect(broken.reading.discordance.reconciles).toBe(false);
      expect(broken.verdict.discordantComparisonsConsistent).toBe(false);
    }
  });

  it('turns each alternate configuration into a specific false flag', () => {
    const cases: [((input: DeepMutable<SrInput>) => void), keyof SrRecord['verdict']][] = [
      [(input) => { input.protocol.readerModel = 'other'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.embedderModel = 'other'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.provider = 'other'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.maxCompletionTokens = 1500; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.systemTemperature = 1; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.systemVersions.mem0 = '9'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.systemVersions.graphiti = '9'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.systemVersions.cognee = '9'; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.preregistered = false; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.oneProtocol = false; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.pinnedCommits = false; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.fixedReader = false; }, 'protocolConfigurationPinned'],
      [(input) => { input.thresholds.alwaysMergeWritePct = 99; }, 'probeSetsRoundTrip'],
      [(input) => { input.thresholds.perfectWriteMergePct = 1; }, 'probeSetsRoundTrip'],
      [(input) => { input.dataset.probe.sets[1]!.bases = 121; }, 'probeSetsRoundTrip'],
      [(input) => { input.dataset.probe.pilot.runs = 281; }, 'probeSetsRoundTrip'],
      [(input) => { input.dataset.probe.mainRejected = 1; }, 'probeSetsRoundTrip'],
      [(input) => { input.dataset.probe.categories[0]!.bases = 121; }, 'probeSetsRoundTrip'],
      [(input) => { input.protocol.bootstrapResamples = 9999; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.minImportantDiffPp = 9; }, 'protocolConfigurationPinned'],
      [(input) => { input.protocol.primaryTests = 5; }, 'protocolConfigurationPinned'],
    ];
    for (const [mutate, key] of cases) {
      const record = build(mutate);
      expect(record.verdict[key]).toBe(false);
    }
  });
});

describe('R366 — each of the 21 verdicts flips alone', () => {
  it('flips one verdict without moving the other twenty', () => {
    flipsAlone((input) => { input.thresholds.minContextDependentSharePct = 64; }, 'corpusCensusReconciles');
    flipsAlone((input) => { input.thresholds.minSpeakerLift = 4; }, 'groupingPrecisionRisesWithSpeaker');
    flipsAlone((input) => { input.thresholds.minLocomoSharePct = 4.5; }, 'locomoRelativePatternHolds');
    flipsAlone((input) => { input.thresholds.expectedMainRuns = 2381; }, 'probeSetsRoundTrip');
    flipsAlone((input) => { input.thresholds.primaryRowCount = 14; }, 'primaryTableCountsRoundTrip');
    flipsAlone((input) => { input.thresholds.minGraphitiWriteCiLowPp = 22; }, 'graphitiEffectExceedsMid');
    flipsAlone((input) => { input.thresholds.minSignificantPrimaryTests = 6; }, 'primarySignificancePattern');
    flipsAlone((input) => { input.thresholds.minRelativeErrorsPerCell = 12; }, 'wordingTwinsAllRaiseMerges');
    flipsAlone((input) => { input.thresholds.maxReaderWholeRelErrors = 7; }, 'readerShareIsMeasured');
    flipsAlone((input) => { input.thresholds.minRewritePValue = 0.5; }, 'rewriteNarrowsGapExploratory');
    flipsAlone((input) => { input.thresholds.maxIdentityYes = 1; }, 'identityUnderstatesMerges');
    flipsAlone((input) => { input.thresholds.minC3QxGapPp = 24; }, 'sharedReferentSplitsInStore');
    flipsAlone((input) => { input.thresholds.maxGraphitiC4Earlier = 3; }, 'partnerChangeHandled');
    flipsAlone((input) => { input.thresholds.expectedPredictionFailed = 3; }, 'registeredPredictionsSplit');
    flipsAlone((input) => { input.thresholds.maxNoiseSharePct = 12; }, 'noiseBoundsHold');
    flipsAlone((input) => { input.thresholds.maxModelFillerWriteRel = 2; }, 'fillerStyleDirectionHolds');
    flipsAlone((input) => { input.thresholds.minPostHocGraphitiRel = 30; }, 'auditDiscountsReaderFalsePositives');
    flipsAlone((input) => { input.primary.discordance.write.distinctBaseHistories = 48; }, 'discordantComparisonsConsistent');
    flipsAlone((input) => { input.protocol.retrievalLimit = 11; }, 'protocolConfigurationPinned');
    flipsAlone((input) => { input.thresholds.maxCostResidualUsd = 0.005; }, 'costLedgerCloses');
    flipsAlone((input) => { input.thresholds.minReplayAblationErrors = 5; }, 'replaySeparatesMergePolicies');
  });
});

describe('R366 — digest pins and malformed inputs are refused branch by branch', () => {
  it('pins the fixture and ledger sha and exposes the validator', () => {
    expect(fixtureSha).toBe('5bce16dd60360fc7d1be7b4e7284f6ed64a16d76324ad863344fc9547190cdd9');
    expect(ledgerSha).toBe('cbae9ae81f508f81cc9d70aa7b2b96a6947470b06a1ac811092d4cfbb85513f5');
    expect(ledgerText).toContain('"round": "R366"');
    expect(fixture.reference.paper.arxiv).toBe('arXiv:2612.25673v1');
    expect(fixture.reference.paper.authors).toContain('Ali Rahbar');
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(build().source.sha256).toBe('0'.repeat(64));
    expect(() => validateSpeakerRelativeMergeInput(clone())).not.toThrow();
  });

  it('rejects root, schema, metric, source and reference defects', () => {
    expect(() => buildSpeakerRelativeMergeGate(null)).toThrow(RangeError);
    expect(() => buildSpeakerRelativeMergeGate([])).toThrow(RangeError);
    rejects((input) => { input.schema = 'x'; });
    rejects((input) => { input.metric = 'x'; });
    rejects((input) => { input.source = null; });
    rejects((input) => { input.source.path = ''; });
    rejects((input) => { input.source.sha256 = ''; });
    rejects((input) => { input.reference = null; });
    rejects((input) => { input.reference.paper = null; });
    rejects((input) => { input.reference.paper.title = ''; });
    rejects((input) => { input.reference.paper.authors = []; });
    rejects((input) => { input.reference.paper.authors = 'x'; });
    rejects((input) => { input.reference.paper.authors = ['']; });
    for (const key of ['arxiv', 'url', 'submitted', 'updated', 'venue']) {
      rejects((input) => { input.reference.paper[key] = ''; });
    }
    rejects((input) => { input.reference.note = ''; });
    rejects((input) => { input.reference.headline = ''; });
    rejects((input) => { input.reference.ledger = null; });
    rejects((input) => { input.reference.ledger.sha256 = ''; });
    rejects((input) => { input.reference.reported = null; });
    for (const key of ['contextDependentPct', 'phrasePrecisionPct', 'speakerPrecisionPct', 'episodePrecisionPct', 'graphitiWriteDiffPp', 'graphitiCrossDiffPp', 'postHocDiffPp']) {
      rejects((input) => { input.reference.reported[key] = 101; });
    }
    rejects((input) => { input.reference.reported.mentions = 0; });
    rejects((input) => { input.reference.reported.totalCalls = 0; });
    rejects((input) => { input.reference.reported.totalUsd = -1; });
  });

  it('rejects thresholds defects and every threshold rule type', () => {
    rejects((input) => { input.thresholds = null; });
    rejects((input) => { input.thresholds.extraKey = 1; });
    rejects((input) => { input.thresholds.benchmark = ''; });
    rejects((input) => { input.thresholds.benchmark = 5; });
    rejects((input) => { input.thresholds.corpusMentions = 0; });
    rejects((input) => { input.thresholds.corpusMentions = 1.5; });
    rejects((input) => { input.thresholds.pluralMentions = -1; });
    rejects((input) => { input.thresholds.minContextDependentSharePct = 101; });
    rejects((input) => { input.thresholds.minContextDependentSharePct = -1; });
    rejects((input) => { input.thresholds.maxCorpusShareResidualPp = -0.1; });
    rejects((input) => { input.thresholds.costCapUsd = 0; });
    rejects((input) => { input.thresholds.costCapUsd = -5; });
    rejects((input) => { input.thresholds.minRewritePValue = 0; });
    rejects((input) => { input.thresholds.minRewritePValue = 1.5; });
    rejects((input) => { input.thresholds.expectedBaseHistories = 'x'; });
  });

  it('rejects dataset, census, grouping, locomo and probe defects', () => {
    rejects((input) => { input.dataset = null; });
    rejects((input) => { input.dataset.corpus = null; });
    rejects((input) => { input.dataset.corpus.name = ''; });
    rejects((input) => { input.dataset.corpus.license = ''; });
    rejects((input) => { input.dataset.corpus.source = ''; });
    rejects((input) => { input.dataset.corpus.mentions = 0; });
    rejects((input) => { input.dataset.corpus.pluralMentions = -1; });
    rejects((input) => { input.dataset.corpus.singularMentions = 0; });
    rejects((input) => { input.dataset.corpus.released2018Mentions = 0; });
    rejects((input) => { input.dataset.corpus.kinds = 'x'; });
    rejects((input) => { input.dataset.corpus.kinds = null; });
    rejects((input) => { input.dataset.corpus.kinds[0] = null; });
    rejects((input) => { input.dataset.corpus.kinds[0].id = ''; });
    rejects((input) => { input.dataset.corpus.kinds[0].id = 'ghost'; });
    rejects((input) => { input.dataset.corpus.kinds[1].id = input.dataset.corpus.kinds[0].id; });
    rejects((input) => { input.dataset.corpus.kinds.pop(); });
    rejects((input) => { input.dataset.corpus.kinds[0].example = ''; });
    rejects((input) => { input.dataset.corpus.kinds[0].resolvedAgainst = ''; });
    rejects((input) => { input.dataset.corpus.kinds[0].typicalFailure = ''; });
    rejects((input) => { input.dataset.census = null; });
    rejects((input) => { input.dataset.census[0].label = ''; });
    rejects((input) => { input.dataset.census[0].count = -1; });
    rejects((input) => { input.dataset.census[0].count = 1.5; });
    rejects((input) => { input.dataset.census[0].denominator = 0; });
    rejects((input) => { input.dataset.census[0].sharePct = 101; });
    rejects((input) => { input.dataset.census[0].id = 'ghost'; });
    rejects((input) => { input.dataset.grouping = null; });
    rejects((input) => { input.dataset.grouping[0].pairs = 0; });
    rejects((input) => { input.dataset.grouping[0].same = -1; });
    rejects((input) => { input.dataset.grouping[0].precisionPct = 101; });
    rejects((input) => { input.dataset.locomo = null; });
    rejects((input) => { input.dataset.locomo.conversations = 0; });
    rejects((input) => { input.dataset.locomo.turns = 'x'; });
    rejects((input) => { input.dataset.locomo.myRelationTurns = -1; });
    rejects((input) => { input.dataset.locomo.sharePct = 101; });
    rejects((input) => { input.dataset.locomo.sharedRelationConversations = 'x'; });
    rejects((input) => { input.dataset.locomo.temporalQuestions = 0; });
    rejects((input) => { input.dataset.locomo.temporalNeedDay = -1; });
    rejects((input) => { input.dataset.locomo.temporalNeedPct = 101; });
    rejects((input) => { input.dataset.probe = null; });
    rejects((input) => { input.dataset.probe.categories = null; });
    rejects((input) => { input.dataset.probe.categories[0].bases = 0; });
    rejects((input) => { input.dataset.probe.categories[0].role = 'cloud'; });
    rejects((input) => { input.dataset.probe.categories[0].id = 'C9'; });
    rejects((input) => { input.dataset.probe.wordings = 0; });
    rejects((input) => { input.dataset.probe.questionForms = null; });
    rejects((input) => { input.dataset.probe.questionForms = ['qa']; });
    rejects((input) => { input.dataset.probe.questionForms[0] = ''; });
    rejects((input) => { input.dataset.probe.fakeSystems = null; });
    rejects((input) => { input.dataset.probe.fakeSystems[0] = 'ghost'; });
    rejects((input) => { input.dataset.probe.fakeChecks = null; });
    rejects((input) => { input.dataset.probe.fakeChecks.alwaysMergeWritePct = 101; });
    rejects((input) => { input.dataset.probe.fakeChecks.alwaysMergeQidPct = -1; });
    rejects((input) => { input.dataset.probe.fakeChecks.perfectWritePct = 'x'; });
    rejects((input) => { input.dataset.probe.fakeChecks.perfectQidPct = 101; });
    rejects((input) => { input.dataset.probe.sets = null; });
    rejects((input) => { input.dataset.probe.sets[0].bases = 0; });
    rejects((input) => { input.dataset.probe.sets[0].wordings = 0; });
    rejects((input) => { input.dataset.probe.sets[0].arms = 0; });
    rejects((input) => { input.dataset.probe.sets[0].id = 'ghost'; });
    rejects((input) => { input.dataset.probe.mainRejected = -1; });
    rejects((input) => { input.dataset.probe.pilot = null; });
    rejects((input) => { input.dataset.probe.pilot.c1Bases = -1; });
    rejects((input) => { input.dataset.probe.pilot.c3Bases = 1.5; });
    rejects((input) => { input.dataset.probe.pilot.c4Bases = 'x'; });
    rejects((input) => { input.dataset.probe.pilot.paidArms = -1; });
    rejects((input) => { input.dataset.probe.pilot.runs = -1; });
    rejects((input) => { input.dataset.probe.pilot.fakeSystems = -1; });
    rejects((input) => { input.dataset.probe.pilot.calls = -1; });
    rejects((input) => { input.dataset.probe.pilot.usd = -1; });
  });

  it('rejects protocol defects', () => {
    rejects((input) => { input.protocol = null; });
    rejects((input) => { input.protocol.readerModel = ''; });
    rejects((input) => { input.protocol.embedderModel = ''; });
    rejects((input) => { input.protocol.provider = ''; });
    rejects((input) => { input.protocol.systemVersions = null; });
    rejects((input) => { input.protocol.systemVersions.mem0 = ''; });
    rejects((input) => { input.protocol.systemVersions.graphiti = ''; });
    rejects((input) => { input.protocol.systemVersions.cognee = ''; });
    rejects((input) => { input.protocol.retrievalLimit = 0; });
    rejects((input) => { input.protocol.maxCompletionTokens = 0; });
    rejects((input) => { input.protocol.systemTemperature = -1; });
    rejects((input) => { input.protocol.systemTemperature = 1.5; });
    rejects((input) => { input.protocol.arms = null; });
    rejects((input) => { input.protocol.arms[0].label = ''; });
    rejects((input) => { input.protocol.arms[0].id = 'ghost'; });
    rejects((input) => { input.protocol.bootstrapResamples = 0; });
    rejects((input) => { input.protocol.minImportantDiffPp = -1; });
    rejects((input) => { input.protocol.minImportantDiffPp = 'x'; });
    rejects((input) => { input.protocol.primaryTests = 0; });
    rejects((input) => { input.protocol.preregistered = 'yes'; });
    rejects((input) => { input.protocol.oneProtocol = 'yes'; });
    rejects((input) => { input.protocol.pinnedCommits = 'yes'; });
    rejects((input) => { input.protocol.fixedReader = 'yes'; });
  });

  it('rejects primary table defects', () => {
    rejects((input) => { input.primary = null; });
    rejects((input) => { input.primary.pairsPerArm = 0; });
    rejects((input) => { input.primary.rows = null; });
    rejects((input) => { input.primary.rows = []; });
    rejects((input) => { input.primary.rows[0] = null; });
    rejects((input) => { input.primary.rows[0].id = ''; });
    rejects((input) => { input.primary.rows[0].id = 'ghost'; });
    rejects((input) => { input.primary.rows[0].system = ''; });
    rejects((input) => { input.primary.rows[0].outcome = 'ghost'; });
    rejects((input) => { input.primary.rows[0].nRel = -1; });
    rejects((input) => { input.primary.rows[0].nRel = 1.5; });
    rejects((input) => { input.primary.rows[0].nExp = -1; });
    rejects((input) => { input.primary.rows[0].b = -1; });
    rejects((input) => { input.primary.rows[0].c = 1.5; });
    for (const key of ['pctRel', 'pctExp', 'ciRelLow', 'ciRelHigh', 'ciExpLow', 'ciExpHigh', 'diffPp']) {
      rejects((input) => { input.primary.rows[0][key] = 101; });
    }
    rejects((input) => { input.primary.rows[0].diffCiLow = 101; });
    rejects((input) => { input.primary.rows[0].diffCiHigh = -1; });
    rejects((input) => { input.primary.rows[0].p = 0; });
    rejects((input) => { input.primary.rows[0].p = 1.5; });
    rejects((input) => { input.primary.rows[0].p = 'x'; });
    rejects((input) => { input.primary.rows[0].id = input.primary.rows[1].id; });
    rejects((input) => { input.primary.rows.pop(); });
    rejects((input) => { input.primary.discordance = null; });
    rejects((input) => { input.primary.discordance.write = null; });
    for (const key of ['compared', 'againstRelative', 'explicitOnly', 'distinctBaseHistories']) {
      rejects((input) => { input.primary.discordance.write[key] = -1; });
      rejects((input) => { input.primary.discordance.cross[key] = 1.5; });
    }
  });

  it('rejects secondary section defects', () => {
    rejects((input) => { input.secondary = null; });
    rejects((input) => { input.secondary.reader = null; });
    for (const key of ['wholeRel', 'wholeExp', 'top10', 'oracle']) {
      rejects((input) => { input.secondary.reader[key] = -1; });
    }
    rejects((input) => { input.secondary.rewrite = null; });
    for (const key of [
      'writeBefore', 'writeAfter', 'writeImproved', 'writeWorsened',
      'crossBefore', 'crossAfter', 'crossImproved', 'crossWorsened',
      'explicitBefore', 'explicitAfter',
    ]) {
      rejects((input) => { input.secondary.rewrite[key] = -1; });
    }
    rejects((input) => { input.secondary.rewrite.writeP = 0; });
    rejects((input) => { input.secondary.rewrite.crossP = 1.5; });
    rejects((input) => { input.secondary.identity = null; });
    for (const key of [
      'totalAnswers', 'yesAnswers', 'flaggedMerged', 'flaggedRight', 'flaggedUnknown', 'flaggedYes',
      'graphitiAbstainRel', 'graphitiAbstainExp', 'graphitiCorrectRel', 'graphitiCorrectExp',
    ]) {
      rejects((input) => { input.secondary.identity[key] = -1; });
    }
    rejects((input) => { input.secondary.shared = null; });
    for (const key of [
      'cogneeSplitRel', 'cogneeReadableRel', 'cogneeSplitExp', 'cogneeReadableExp',
      'questionsPerWording', 'answerMin', 'answerMax', 'graphitiQxRel', 'graphitiQxExp',
    ]) {
      rejects((input) => { input.secondary.shared[key] = -1; });
    }
    rejects((input) => { input.secondary.partner = null; });
    for (const key of [
      'baseHistories', 'questionsPerWording', 'graphitiEarlierRel', 'graphitiEarlierExp',
      'mem0EarlierRel', 'mem0EarlierExp', 'mem0AnswerMin', 'mem0AnswerMax',
    ]) {
      rejects((input) => { input.secondary.partner[key] = -1; });
    }
    rejects((input) => { input.secondary.swap = null; });
    for (const key of ['graphitiRelErrors', 'graphitiOriginalRelErrors', 'graphitiCrossErrors', 'graphitiOriginalCrossErrors']) {
      rejects((input) => { input.secondary.swap[key] = -1; });
    }
    rejects((input) => { input.secondary.noise = null; });
    rejects((input) => { input.secondary.noise[0].system = ''; });
    rejects((input) => { input.secondary.noise[0].outcome = 'ghost'; });
    rejects((input) => { input.secondary.noise[0].changed = -1; });
    rejects((input) => { input.secondary.noise[0].changed = 1.5; });
    rejects((input) => { input.secondary.noise[0].total = 0; });
    for (const key of ['firstRel', 'firstExp', 'replicateRel', 'replicateExp']) {
      rejects((input) => { input.secondary.noise[0][key] = -1; });
    }
    rejects((input) => { input.secondary.filler = null; });
    rejects((input) => { input.secondary.filler.pairs = -1; });
    rejects((input) => { input.secondary.filler.model = null; });
    rejects((input) => { input.secondary.filler.code = null; });
    for (const key of ['writeRel', 'writeExp', 'crossRel', 'crossExp']) {
      rejects((input) => { input.secondary.filler.model[key] = -1; });
      rejects((input) => { input.secondary.filler.code[key] = -1; });
    }
    rejects((input) => { input.secondary.audit = null; });
    rejects((input) => { input.secondary.audit.sample = null; });
    rejects((input) => { input.secondary.audit.sample[0].sampled = 0; });
    rejects((input) => { input.secondary.audit.sample[0].real = -1; });
    rejects((input) => { input.secondary.audit.sample[0].id = 'ghost'; });
    rejects((input) => { input.secondary.audit.discordant = null; });
    rejects((input) => { input.secondary.audit.discordant[0].read = -1; });
    rejects((input) => { input.secondary.audit.discordant[0].real = -1; });
    rejects((input) => { input.secondary.audit.discordant[0].id = 'ghost'; });
    rejects((input) => { input.secondary.audit.realOnly = null; });
    rejects((input) => { input.secondary.audit.realOnly[0].relErrors = -1; });
    rejects((input) => { input.secondary.audit.realOnly[0].expErrors = -1; });
    rejects((input) => { input.secondary.audit.realOnly[0].p = 0; });
    rejects((input) => { input.secondary.audit.realOnly[0].id = 'ghost'; });
    rejects((input) => { input.secondary.audit.postHoc = null; });
    rejects((input) => { input.secondary.audit.postHoc.relErrors = -1; });
    rejects((input) => { input.secondary.audit.postHoc.expErrors = -1; });
    rejects((input) => { input.secondary.audit.postHoc.diffPp = 101; });
    rejects((input) => { input.secondary.audit.postHoc.ciLow = -1; });
    rejects((input) => { input.secondary.audit.postHoc.ciHigh = 101; });
    rejects((input) => { input.secondary.audit.postHoc.p = 0; });
  });

  it('rejects prediction, cost, replay, notes and domain-word defects', () => {
    rejects((input) => { input.predictions = null; });
    rejects((input) => { input.predictions[0].prediction = ''; });
    rejects((input) => { input.predictions[0].result = ''; });
    rejects((input) => { input.predictions[0].held = 'yes'; });
    rejects((input) => { input.predictions[0].id = 'P9'; });
    rejects((input) => { input.cost = null; });
    rejects((input) => { input.cost.capUsd = 0; });
    rejects((input) => { input.cost.steps = null; });
    rejects((input) => { input.cost.steps[0].calls = -1; });
    rejects((input) => { input.cost.steps[0].calls = 1.5; });
    rejects((input) => { input.cost.steps[0].spentUsd = -1; });
    rejects((input) => { input.cost.steps[0].estimateUsd = 0; });
    rejects((input) => { input.cost.steps[0].estimateUsd = 'x'; });
    rejects((input) => { input.cost.steps[0].id = 'ghost'; });
    rejects((input) => { input.cost.total = null; });
    rejects((input) => { input.cost.total.calls = 0; });
    rejects((input) => { input.cost.total.spentUsd = -1; });
    rejects((input) => { input.replay = null; });
    rejects((input) => { input.replay.episodes = null; });
    rejects((input) => { input.replay.episodes[0].category = 'cloud'; });
    rejects((input) => { input.replay.episodes[0].wording = 'cloud'; });
    rejects((input) => { input.replay.episodes[0].relation = ''; });
    rejects((input) => { input.replay.episodes[0].target = 'cloud'; });
    rejects((input) => { input.replay.episodes[0].id = 'ep99'; });
    rejects((input) => { input.replay.episodes[1].id = 'ep01'; });
    rejects((input) => { input.replay.episodes.pop(); });
    rejects((input) => { input.replay.policies = null; });
    rejects((input) => { input.replay.policies = ['phraseKey']; });
    rejects((input) => { input.replay.policies[0] = ''; });
    rejects((input) => { input.replay.policies[0] = 'ghost'; });
    rejects((input) => { input.notes = null; });
    rejects((input) => { input.notes = []; });
    rejects((input) => { input.notes = ['']; });
    rejects((input) => { input.notes = [5]; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => { input.notes = [`leak ${word.toUpperCase()}`]; });
    }
  });
});

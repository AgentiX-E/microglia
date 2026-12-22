/**
 * Tests for the R370 environment-drift repair gate (WebArena-Drift, arXiv 2612.11614v1).
 *
 * Every dataset cell, drift-operator count, main-table success rate and weighted step count,
 * staleness drop, repair occurrence/application/lift count, strategy delta, ablation variant,
 * exact McNemar p-value and CI, bootstrap MU shift, baseline reproduction, conflict fire gradient,
 * judge and tracer agreement statistic, USD cost ratio, anchor constant and 12-episode memory
 * repair replay value is exercised directly; each of the 22 verdicts is flipped alone and
 * malformed inputs are refused branch by branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EDR_GATE_SCHEMA,
  EDR_GATE_METRIC,
  EDR_SITE_IDS,
  EDR_SITE_SIZES,
  EDR_OPERATOR_IDS,
  EDR_MODEL_IDS,
  EDR_CONDITION_IDS,
  EDR_STRATEGY_IDS,
  EDR_ABLATION_IDS,
  EDR_PAIRED_COMPARISONS,
  EDR_PAIRED_MODELS,
  EDR_BASELINE_IDS,
  EDR_CONFLICT_GROUPS,
  EDR_COST_POLICIES,
  EDR_POLICY_IDS,
  EDR_EPISODE_IDS,
  EDR_MEMORY_IDS,
  EDR_DRIFT_KINDS,
  EDR_REPORTED_KEYS,
  EDR_VERDICT_LINES,
  EDR_EXPECTED_SITES,
  EDR_EXPECTED_OPERATORS,
  EDR_EXPECTED_TEMPLATES,
  EDR_EXPECTED_MAIN_ROWS,
  EDR_EXPECTED_STRATEGIES,
  EDR_EXPECTED_ABLATION,
  EDR_EXPECTED_PAIRED_ROWS,
  EDR_EXPECTED_POLICIES,
  EDR_EXPECTED_EPISODES,
  EDR_EXPECTED_MEMORIES,
  EDR_EXPECTED_STALE_MEMORIES,
  edrRound1,
  edrRound2,
  edrRound3,
  edrRound4,
  edrSha256Hex,
  edrPercentOf,
  edrAbsClose,
  edrSum,
  edrMean,
  edrMin,
  edrMax,
  edrMcNemarP,
  validateEnvironmentDriftRepairInput,
  buildEnvironmentDriftRepairGate,
  checkEnvironmentDriftRepairGate,
  environmentDriftRepairGateLines,
  type EdrInput,
  type EdrReading,
  type EdrRecord,
} from '../environment-drift-repair-gate.js';

const FIXTURE = resolve(
  __dirname,
  '../../../../../eval/fixtures/environment-drift-repair-gate.json',
);
const SOURCES = resolve(
  __dirname,
  '../../../../../eval/results/history/environment-drift-repair-sources-r370.json',
);
const RECORD = resolve(
  __dirname,
  '../../../../../eval/results/poc-environment-drift-repair-gate-r370.json',
);
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as EdrInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<EdrInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<EdrInput>;
}

function build(mutate: (input: DeepMutable<EdrInput>) => void = () => {}): EdrRecord {
  const copy = clone();
  mutate(copy);
  return buildEnvironmentDriftRepairGate(copy as unknown as EdrInput);
}

function pinnedInput(): EdrInput {
  const copy = clone() as unknown as EdrInput;
  return { ...copy, source: { ...copy.source, sha256: fixtureSha } };
}

function rejects(mutate: (input: any) => void): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildEnvironmentDriftRepairGate(copy)).toThrow();
}

function flipsAlone(
  mutate: (input: DeepMutable<EdrInput>) => void,
  key: keyof EdrRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof EdrRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other]).toBe(true);
  }
}

const EXPECTED_LINES: string[] = ["metric: stale-memory-repair@staleness-utility-cost/1","dataset: sites=4 train=526 test=129 total=655 share=19.69/80.31 sites=142/45/187,147/35/182,150/30/180,87/19/106 residual=0","drift: operators=4 templates=4 representative=4 rules=43/19/10/8 workflow=37 grounding=53.75/46.25 perSite=20 residual=0","main: rows=10 models=2 conditions=3 tasks=129 residual=0/0.1 flash=46.5/52.7/41.1/44.2/51.2 pro=55.8/61.2/54.3/50.4/54.3 gains=6.2/3.1/5.4/-3.9 repairGain=10.1/0 lift=7/3.9","staleness: msr=25.9/23.1->20.5/20.3 drop=5.4/2.8 mu=6.2/3.1/10.1,5.4/-3.9/0 delta=-3.1/-9.3/3.9/-5.4 printed=-3.1/-9.3/3.9/-5.4 residual=0","repair: rows=10 counts=32/12/25/11 pct=24.8/9.3/19.4/8.5 lift=7/3.9 shopping=10/4/0 above=true residual=0/0.1","strategies: rows=5 flashSr=44.2/39.5/50.8/51.2/58.1 proSr=50.4/51.2/53.2/54.3/61.2 flashMsr=25.9/23.3/21.1/20.5/7.9 proMsr=23.1/23.2/22.1/20.3/6.3 delta=-4.7/0.8/7/3.9/6.6/2.8 gains=6.9/6.9 msrDrop=18/16.8/5.4/2.8/2.6/-0.1 best=true/true random=true/true residual=0","ablation: rows=4 totals=50.4/39.3/51.2/46.9 deltas=0.8/-11.1/-3.5 gitlab=50/43.3/-6.7 tracer=+4.5/+5.3/0 matches=true residual=0.4","paired: rows=6 tasks=129 rb=18/7/-8.5/0.0433/18/4/-10.9/0.0043 repair=7/16/7/0.0931/11/16/3.9/0.4421 noMem=17/10/-5.4/0.2478/15/13/-1.6/0.8506 sig=true/true/false/false/false/false ci=-15.9..-0.9/-17.7..-3.8/-0.3..14.1/-4.1..11.7/-13.2..2.5/-9.6..6.5 muShift=3.1/9.3 ci=-7..12.4/-0.8..20.2 includesZero=true point=true residual=0/0.0004","baselines: rows=3 totals=46.5/50/52.7 synapse=37.8/60/48.3/57.9 matches=true/true gains=3.5/2.7/6.2 cellResidual=1.6/0 stepResidual=0.3","conflict: rows=4 n=47/82/63/66 delta=-17/-3.7/-17.5/-4.5 p=0.039/0.58/0.003/0.51 weighted=-8.55/-10.85 gap=13.3/13 flags=true/true/true residual=0.05","judge: sites=4 n=526 acc=96.8 kappa=0.917 fp=4 fn=13 disagreements=17 min=95.8/0.901 weighted=0.9161 residual=0/0.0009 human=27.2/25.9 gap=1.3 fnFp=9/1.71 gapResidual=0.41 stale=136/143/7 underestimates=true","tracer: models=2 flash=59.4/33.3 pro=59.3/32.1 flagged=35/59 fpr=22/67 combined=59.3/32.8 failures=126 precision=61.4 staleShare=46.8 belowSixty=true residual=0","costs: rows=8 usd=0/0.6/3.5/35.2,0/3.6/21.1/179 multiple=10.06/8.48 share=9.94/11.79 calls=587/524 callMultiple=7.38/8.61 perCall=0.006/0.0403 judge=200/184 repair=387/340 rebuild=4334/4513","replay: episodes=12 memories=8 policies=6 stale=2/25 success=6/6/5/7/8/11 staleFinal=2/2/1/1/1/0 judge=0/7/10/8 repair=2 rebuild=64 harm=ep02,ep05,ep12 help=ep01,ep03,ep06 lift=2 applications=2 deltas=-1/-1 cost=10/64/6.4 signatures=6 repaired=m3 deleted=m6,m4,m3/m3 flags=true/true/true/true","dataset composition reconciles: true","drift operator mix reconciles: true","main table counts reconcile: true","staleness utility reconciles: true","repair occurrence reconciles: true","strategy tradeoff holds: true","ablation variant order: true","paired comparisons agree: true","mu shift not significant: true","baseline reproduction: true","conflict fire gradient: true","judge validation holds: true","tracer flagging reconciles: true","cost ledger reconciles: true","replay stale quarter: true","replay frozen harm: true","replay repair lift: true","replay repair boundaries: true","replay repair stale reduced: true","replay delete below repair: true","replay random inconsistent: true","replay rebuild best costly: true","replication verified: true"];
const EXPECTED_READING: EdrReading = {"dataset":{"sites":4,"trainTasks":526,"testTasks":129,"tasksTotal":655,"testSharePct":19.69,"trainSharePct":80.31,"shoppingTrain":142,"shoppingTest":45,"shoppingTotal":187,"shoppingAdminTrain":147,"shoppingAdminTest":35,"shoppingAdminTotal":182,"gitlabTrain":150,"gitlabTest":30,"gitlabTotal":180,"redditTrain":87,"redditTest":19,"redditTotal":106,"siteRowResidual":0,"operators":4,"templates":4,"representative":4,"uiRenameRules":43,"menuIndirectionRules":19,"confirmationModalRules":10,"menuInjectionRules":8,"workflowRules":37,"uiGroundingPct":53.75,"workflowPct":46.25,"rulesPerSite":20,"operatorRowResidual":0},"main":{"rows":10,"models":2,"conditions":3,"tasks":129,"maxSrResidual":0,"maxStepsResidual":0.1,"flashE0NoMem":46.5,"flashE0Rb":52.7,"flashE1NoMem":41.1,"flashE1Rb":44.2,"flashE1Repair":51.2,"proE0NoMem":55.8,"proE0Rb":61.2,"proE1NoMem":54.3,"proE1Rb":50.4,"proE1Repair":54.3,"flashPreGain":6.2,"flashPostGain":3.1,"proPreGain":5.4,"proPostGain":-3.9,"flashRepairGain":10.1,"proRepairGain":0,"flashRepairLift":7,"proRepairLift":3.9},"staleness":{"rows":2,"flashMsrPost":25.9,"proMsrPost":23.1,"flashMsrRepair":20.5,"proMsrRepair":20.3,"flashMsrDrop":5.4,"proMsrDrop":2.8,"flashPreMu":6.2,"flashPostMu":3.1,"flashRepairMu":10.1,"proPreMu":5.4,"proPostMu":-3.9,"proRepairMu":0,"flashPostDeltaComputed":-3.1,"proPostDeltaComputed":-9.3,"flashRepairDeltaComputed":3.9,"proRepairDeltaComputed":-5.4,"flashPostDeltaPrinted":-3.1,"proPostDeltaPrinted":-9.3,"flashRepairDeltaPrinted":3.9,"proRepairDeltaPrinted":-5.4,"maxResidual":0},"repair":{"rows":10,"flashOccurrences":32,"flashApplications":12,"proOccurrences":25,"proApplications":11,"flashOccurrencePct":24.8,"proOccurrencePct":19.4,"flashApplicationPct":9.3,"proApplicationPct":8.5,"flashLiftPp":7,"proLiftPp":3.9,"flashShoppingOccurrences":10,"flashShoppingApplications":4,"proShoppingApplications":0,"occurrenceAboveApplication":true,"maxResidual":0,"maxLiftResidual":0.1},"strategies":{"rows":5,"flashBaseSr":44.2,"flashRandomSr":39.5,"flashRepairDeleteSr":50.8,"flashRepairSr":51.2,"flashRebuildSr":58.1,"proBaseSr":50.4,"proRandomSr":51.2,"proRepairDeleteSr":53.2,"proRepairSr":54.3,"proRebuildSr":61.2,"flashBaseMsr":25.9,"flashRandomMsr":23.3,"flashRepairDeleteMsr":21.1,"flashRepairMsr":20.5,"flashRebuildMsr":7.9,"proBaseMsr":23.1,"proRandomMsr":23.2,"proRepairDeleteMsr":22.1,"proRepairMsr":20.3,"proRebuildMsr":6.3,"flashRandomDelta":-4.7,"proRandomDelta":0.8,"flashRepairDelta":7,"proRepairDelta":3.9,"flashRepairDeleteDelta":6.6,"proRepairDeleteDelta":2.8,"flashRebuildSrGain":6.9,"proRebuildSrGain":6.9,"flashRebuildMsrDrop":18,"proRebuildMsrDrop":16.8,"flashRepairMsrDrop":5.4,"proRepairMsrDrop":2.8,"flashRandomMsrDrop":2.6,"proRandomMsrDrop":-0.1,"rebuildBestSr":true,"rebuildBestMsr":true,"randomFlashWorse":true,"randomProBetter":true,"maxResidual":0},"ablation":{"rows":4,"failureDrivenTotal":50.4,"plusOtherTotal":39.3,"plusTracerTotal":51.2,"bothTotal":46.9,"plusTracerGain":0.8,"plusOtherLoss":-11.1,"bothVsFailure":-3.5,"gitlabFailure":50,"gitlabTracer":43.3,"gitlabTracerDelta":-6.7,"redditTracerGain":5.3,"shoppingTracerGain":4.5,"adminTracerDelta":0,"tracerMatchesRepair":true,"maxTotalResidual":0.4},"paired":{"rows":6,"tasks":129,"rbFlashB":18,"rbFlashC":7,"rbFlashDelta":-8.5,"rbFlashP":0.0433,"rbProB":18,"rbProC":4,"rbProDelta":-10.9,"rbProP":0.0043,"repairFlashB":7,"repairFlashC":16,"repairFlashDelta":7,"repairFlashP":0.0931,"repairProB":11,"repairProC":16,"repairProDelta":3.9,"repairProP":0.4421,"noMemFlashB":17,"noMemFlashC":10,"noMemFlashDelta":-5.4,"noMemFlashP":0.2478,"noMemProB":15,"noMemProC":13,"noMemProDelta":-1.6,"noMemProP":0.8506,"rbFlashCiLow":-15.9,"rbFlashCiHigh":-0.9,"rbProCiLow":-17.7,"rbProCiHigh":-3.8,"repairFlashCiLow":-0.3,"repairFlashCiHigh":14.1,"repairProCiLow":-4.1,"repairProCiHigh":11.7,"noMemFlashCiLow":-13.2,"noMemFlashCiHigh":2.5,"noMemProCiLow":-9.6,"noMemProCiHigh":6.5,"rbFlashSignificant":true,"rbProSignificant":true,"repairFlashSignificant":false,"repairProSignificant":false,"noMemFlashSignificant":false,"noMemProSignificant":false,"maxDeltaResidual":0,"maxPResidual":0.0004,"muShiftFlash":3.1,"muShiftPro":9.3,"muShiftFlashCiLow":-7,"muShiftFlashCiHigh":12.4,"muShiftProCiLow":-0.8,"muShiftProCiHigh":20.2,"muShiftIncludesZero":true,"muShiftPointMatches":true},"baselines":{"rows":3,"noMemoryTotal":46.5,"synapseTotal":50,"reasoningBankTotal":52.7,"synapseShopping":37.8,"synapseAdmin":60,"synapseGitlab":48.3,"synapseReddit":57.9,"reasoningBankMatchesMain":true,"noMemoryMatchesMain":true,"synapseGain":3.5,"rbOverSynapse":2.7,"rbOverNoMemory":6.2,"synapseMaxCellResidual":1.6,"otherMaxCellResidual":0,"maxStepResidual":0.3},"conflict":{"rows":4,"flashFireN":47,"flashNonFireN":82,"proFireN":63,"proNonFireN":66,"flashFireDelta":-17,"flashNonFireDelta":-3.7,"proFireDelta":-17.5,"proNonFireDelta":-4.5,"flashFireP":0.039,"flashNonFireP":0.58,"proFireP":0.003,"proNonFireP":0.51,"flashWeightedDelta":-8.55,"proWeightedDelta":-10.85,"flashFireGap":13.3,"proFireGap":13,"nonFireAlsoNegative":true,"fireSignificant":true,"nonFireNotSignificant":true,"maxWeightedResidual":0.05},"judge":{"sites":4,"n":526,"accPct":96.8,"kappa":0.917,"fp":4,"fn":13,"disagreements":17,"minSiteAcc":95.8,"minSiteKappa":0.901,"weightedKappa":0.9161,"accResidual":0,"kappaResidual":0.0009,"humanMsrPct":27.2,"judgeMsrPct":25.9,"humanJudgeGap":1.3,"fnMinusFp":9,"fnFpGapPp":1.71,"humanGapResidual":0.41,"judgeStaleCount":136,"humanStaleCount":143,"staleCountGap":7,"underestimates":true},"tracer":{"models":2,"flashTpr":59.4,"flashFpr":33.3,"proTpr":59.3,"proFpr":32.1,"tprFlagged":35,"tprTotal":59,"fprFlagged":22,"fprTotal":67,"combinedTpr":59.3,"combinedFpr":32.8,"totalFailures":126,"precisionPct":61.4,"staleFailureSharePct":46.8,"tprBelowSixty":true,"maxResidual":0},"costs":{"rows":8,"flashBaseUsd":0,"flashRepairDeleteUsd":0.6,"flashRepairUsd":3.5,"flashRebuildUsd":35.2,"proBaseUsd":0,"proRepairDeleteUsd":3.6,"proRepairUsd":21.1,"proRebuildUsd":179,"flashRebuildMultiple":10.06,"proRebuildMultiple":8.48,"flashRepairSharePct":9.94,"proRepairSharePct":11.79,"flashRepairTotalCalls":587,"proRepairTotalCalls":524,"flashCallMultiple":7.38,"proCallMultiple":8.61,"flashPerCall":0.006,"proPerCall":0.0403,"flashJudgeCalls":200,"flashRepairCalls":387,"proJudgeCalls":184,"proRepairCalls":340,"flashRebuildCalls":4334,"proRebuildCalls":4513},"replay":{"episodes":12,"memories":8,"policies":6,"staleMemories":2,"staleSharePct":25,"successes":{"noMemory":6,"rbFrozen":6,"rbRandomDelete":5,"rbRepairDelete":7,"rbMemoryRepair":8,"rbRebuild":11},"failures":{"noMemory":["ep01","ep03","ep06","ep09","ep10","ep11"],"rbFrozen":["ep02","ep05","ep09","ep10","ep11","ep12"],"rbRandomDelete":["ep02","ep05","ep06","ep09","ep10","ep11","ep12"],"rbRepairDelete":["ep02","ep09","ep10","ep11","ep12"],"rbMemoryRepair":["ep02","ep09","ep10","ep12"],"rbRebuild":["ep09"]},"signatures":{"noMemory":"ep01|ep03|ep06|ep09|ep10|ep11","rbFrozen":"ep02|ep05|ep09|ep10|ep11|ep12","rbRandomDelete":"ep02|ep05|ep06|ep09|ep10|ep11|ep12","rbRepairDelete":"ep02|ep09|ep10|ep11|ep12","rbMemoryRepair":"ep02|ep09|ep10|ep12","rbRebuild":"ep09"},"staleFinal":{"noMemory":2,"rbFrozen":2,"rbRandomDelete":1,"rbRepairDelete":1,"rbMemoryRepair":1,"rbRebuild":0},"judgeCalls":{"noMemory":0,"rbFrozen":0,"rbRandomDelete":7,"rbRepairDelete":10,"rbMemoryRepair":8,"rbRebuild":0},"repairCalls":{"noMemory":0,"rbFrozen":0,"rbRandomDelete":0,"rbRepairDelete":0,"rbMemoryRepair":2,"rbRebuild":0},"rebuildCalls":{"noMemory":0,"rbFrozen":0,"rbRandomDelete":0,"rbRepairDelete":0,"rbMemoryRepair":0,"rbRebuild":64},"frozenHarmEpisodes":["ep02","ep05","ep12"],"frozenHelpEpisodes":["ep01","ep03","ep06"],"frozenNetGain":0,"repairLift":2,"repairStaleFailures":3,"repairApplications":2,"deleteVsRepairDelta":-1,"randomVsFrozenDelta":-1,"repairCostUnits":10,"rebuildCostUnits":64,"rebuildCostMultiple":6.4,"uniqueSignatures":6,"repairedMemories":["m3"],"deletedRandom":["m6","m4","m3"],"deletedRepairDelete":["m3"],"repairFixesStale":true,"sourceMissingBlocksRepair":true,"triggerEpisodeNotRerun":true,"rebuiltClean":true}};

describe('R370 — constants, ids and arithmetic helpers', () => {
  it('pins the schema, metric and id tables', () => {
    expect(EDR_GATE_SCHEMA).toBe('microglia.environment-drift-repair-gate/1');
    expect(EDR_GATE_METRIC).toBe('stale-memory-repair@staleness-utility-cost/1');
    expect(EDR_SITE_IDS).toEqual(['shopping', 'shoppingAdmin', 'gitlab', 'reddit']);
    expect(EDR_SITE_SIZES).toEqual([45, 35, 30, 19]);
    expect(EDR_OPERATOR_IDS).toEqual([
      'uiRename', 'menuIndirection', 'confirmationModal', 'menuInjection',
    ]);
    expect(EDR_MODEL_IDS).toEqual(['gemini25Flash', 'gemini25Pro']);
    expect(EDR_CONDITION_IDS).toEqual(['noMemory', 'rb', 'rbRepair']);
    expect(EDR_STRATEGY_IDS).toEqual(['base', 'randomDelete', 'repairDelete', 'repair', 'rebuild']);
    expect(EDR_ABLATION_IDS).toEqual(['failureDriven', 'plusOtherRetrieval', 'plusTracer', 'both']);
    expect(EDR_PAIRED_COMPARISONS).toEqual(['rbAcrossEnv', 'repairLift', 'noMemoryAcrossEnv']);
    expect(EDR_PAIRED_MODELS).toEqual(['flash', 'pro']);
    expect(EDR_BASELINE_IDS).toEqual(['noMemory', 'synapse', 'reasoningBank']);
    expect(EDR_CONFLICT_GROUPS).toEqual(['fire', 'nonFire']);
    expect(EDR_COST_POLICIES).toEqual(['base', 'repairDelete', 'repair', 'rebuild']);
    expect(EDR_POLICY_IDS).toEqual([
      'noMemory', 'rbFrozen', 'rbRandomDelete', 'rbRepairDelete', 'rbMemoryRepair', 'rbRebuild',
    ]);
    expect(EDR_EPISODE_IDS).toHaveLength(12);
    expect(EDR_EPISODE_IDS[0]).toBe('ep01');
    expect(EDR_EPISODE_IDS[11]).toBe('ep12');
    expect(EDR_MEMORY_IDS).toHaveLength(8);
    expect(EDR_MEMORY_IDS[0]).toBe('m1');
    expect(EDR_MEMORY_IDS[7]).toBe('m8');
    expect(EDR_DRIFT_KINDS).toEqual([
      'rename', 'menuIndirection', 'confirmationModal', 'menuInjection',
    ]);
    expect(EDR_REPORTED_KEYS).toHaveLength(46);
    expect(EDR_REPORTED_KEYS[0]).toBe('benchmark');
    expect(EDR_REPORTED_KEYS[45]).toBe('uniqueSignatures');
    expect(EDR_VERDICT_LINES).toHaveLength(22);
    expect(EDR_VERDICT_LINES[0]).toEqual({
      key: 'datasetCompositionReconciles',
      label: 'dataset composition reconciles',
    });
    expect(EDR_VERDICT_LINES[21]).toEqual({
      key: 'replayRebuildBestCostly',
      label: 'replay rebuild best costly',
    });
    expect(EDR_EXPECTED_SITES).toBe(4);
    expect(EDR_EXPECTED_OPERATORS).toBe(4);
    expect(EDR_EXPECTED_TEMPLATES).toBe(4);
    expect(EDR_EXPECTED_MAIN_ROWS).toBe(10);
    expect(EDR_EXPECTED_STRATEGIES).toBe(5);
    expect(EDR_EXPECTED_ABLATION).toBe(4);
    expect(EDR_EXPECTED_PAIRED_ROWS).toBe(6);
    expect(EDR_EXPECTED_POLICIES).toBe(6);
    expect(EDR_EXPECTED_EPISODES).toBe(12);
    expect(EDR_EXPECTED_MEMORIES).toBe(8);
    expect(EDR_EXPECTED_STALE_MEMORIES).toBe(2);
  });

  it('rounds, hashes, aggregates and computes exact McNemar tails', () => {
    expect(edrRound1(-29.75)).toBe(-29.7);
    expect(edrRound1(30.15)).toBe(30.2);
    expect(edrRound2(56.155)).toBe(56.16);
    expect(edrRound3(0.050000000000011)).toBe(0.05);
    expect(edrRound4(0.12344)).toBe(0.1234);
    expect(edrSha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(edrPercentOf(1, 4)).toBe(25);
    expect(edrPercentOf(1, 3)).toBeCloseTo(33.33, 2);
    expect(edrPercentOf(3, 0)).toBe(0);
    expect(edrAbsClose(1.005, 1, 0.01)).toBe(true);
    expect(edrAbsClose(1.02, 1, 0.01)).toBe(false);
    expect(edrSum([])).toBe(0);
    expect(edrSum([1, 2, 3])).toBe(6);
    expect(edrMean([])).toBe(0);
    expect(edrMean([1, 2, 3, 4])).toBe(2.5);
    expect(edrMin([])).toBe(0);
    expect(edrMin([3, 1, 2])).toBe(1);
    expect(edrMax([])).toBe(0);
    expect(edrMax([3, 1, 2])).toBe(3);
    expect(edrMcNemarP(0, 0)).toBe(1);
    expect(edrMcNemarP(18, 7)).toBeCloseTo(0.0433, 4);
    expect(edrMcNemarP(18, 4)).toBeCloseTo(0.0043, 4);
    expect(edrMcNemarP(7, 16)).toBeCloseTo(0.0931, 4);
    expect(edrMcNemarP(11, 16)).toBeCloseTo(0.4421, 4);
    expect(edrMcNemarP(17, 10)).toBeCloseTo(0.2478, 4);
    expect(edrMcNemarP(15, 13)).toBeCloseTo(0.8506, 4);
    expect(edrMcNemarP(1, 0)).toBe(1);
  });
});

describe('R370 — fixture, ledger and reference pins', () => {
  it('pins the fixture digest, source ledger digest and paper metadata', () => {
    expect(fixtureSha).toBe('bf9796338fdd99b28c50e3cecf7be055a7a936d2bdbd0c4ddf668ab8928fb2f0');
    expect(ledgerSha).toBe('653f23bcdf7ab99062d2b9c88a79c14585062bd0d110888cbf875848920d1d44');
    expect(fixture.source.sha256).toBe('0'.repeat(64));
    expect(fixture.reference.paper.title).toBe(
      'When Knowledge Goes Stale: Evaluating and Repairing Externalized Knowledge in GUI Agents under Environment Drift',
    );
    expect(fixture.reference.paper.authors).toEqual([
      'Jinmyeong An', 'Solee Im', 'Seonjeong Hwang',
    ]);
    expect(fixture.reference.paper.arxiv).toBe('arXiv:2612.11614v1');
    expect(fixture.reference.paper.url).toBe('https://arxiv.org/abs/2612.11614');
    expect(fixture.reference.paper.submitted).toBe('2026-12-07');
    expect(fixture.reference.paper.venue).toBe('arXiv preprint (cs.AI; cs.CL)');
    expect(fixture.reference.ledger.path).toBe(
      'eval/results/history/environment-drift-repair-sources-r370.json',
    );
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(fixture.reference.headline).toContain('quarter');
    expect(fixture.reference.headline).toContain('MemoryRepair');
    expect(Object.keys(fixture.reference.reported)).toHaveLength(46);
    expect(fixture.reference.reported.benchmark).toBe('WebArena-Drift');
    expect(fixture.reference.reported.tasksTotal).toBe(655);
    expect(fixture.reference.reported.flashTpr).toBe(59.4);
    expect(fixture.reference.reported.replayStaleSharePct).toBe(25);
    expect(Object.keys(fixture.thresholds)).toHaveLength(331);
    expect(fixture.thresholds.benchmark).toBe('WebArena-Drift');
    expect(fixture.thresholds.expectedSites).toBe(4);
    expect(fixture.notes).toHaveLength(5);
    expect(fixture.notes[0]).toContain('zero-call evidence ledger');
    expect(fixture.notes[4]).toContain('Table 15');
  });

  it('recomputes the full reading and passes all 22 verdicts', () => {
    const record = build();
    expect(record.reading).toEqual(EXPECTED_READING);
    expect(Object.keys(record.reading)).toHaveLength(13);
    expect(Object.keys(record.verdict)).toHaveLength(23);
    expect(record.verdict.replicationVerified).toBe(true);
    for (const key of Object.keys(record.verdict) as (keyof EdrRecord['verdict'])[]) {
      expect(record.verdict[key]).toBe(true);
    }
    expect(record.source).toEqual(fixture.source);
    expect(record.reference).toEqual(fixture.reference);
    expect(record.notes).toEqual(fixture.notes);
  });

  it('round-trips the pinned fixture through validation', () => {
    const copy = pinnedInput();
    expect(() => validateEnvironmentDriftRepairInput(copy)).not.toThrow();
    const record = build();
    const pinned = buildEnvironmentDriftRepairGate(copy);
    expect(pinned.source.sha256).toBe(fixtureSha);
    expect(pinned.reading).toEqual(record.reading);
    expect(pinned.verdict).toEqual(record.verdict);
  });

  it('prints all 38 gate lines exactly', () => {
    const record = build();
    const lines = environmentDriftRepairGateLines(record);
    expect(lines).toEqual(EXPECTED_LINES);
    expect(lines).toHaveLength(38);
    expect(lines[0]).toBe('metric: stale-memory-repair@staleness-utility-cost/1');
    expect(lines[15]).toBe('dataset composition reconciles: true');
    expect(lines[37]).toBe('replication verified: true');
  });

  it('pins four dimensions and five limitations', () => {
    const record = build();
    expect(record.dimensions.map((row) => [row.name, row.status])).toEqual([
      ['arithmetic-recompute', 'comparable'],
      ['published-tables', 'not-comparable'],
      ['fixture-digest', 'comparable'],
      ['microglia-workload', 'not-comparable'],
    ]);
    expect(record.limitations).toHaveLength(5);
    expect(record.limitations[0]).toContain('12-episode');
    expect(record.limitations[4]).toContain('Table 7');
    expect(record.limitations[4]).toContain('Table 12');
    expect(record.limitations[4]).toContain('MSR gap');
  });

  it('recomputes the committed record byte for byte', () => {
    const text = readFileSync(RECORD, 'utf8');
    const record = JSON.parse(text) as EdrRecord;
    const pinned = pinnedInput();
    const validated = checkEnvironmentDriftRepairGate(record, pinned);
    expect(validated).toEqual(record);
    expect(record.source.sha256).toBe(fixtureSha);
    expect(record.verdict.replicationVerified).toBe(true);
    expect(JSON.stringify(record)).toBe(JSON.stringify(buildEnvironmentDriftRepairGate(pinned)));
  });

  it('refuses schema mismatch, drifted records and non-object records', () => {
    const record = build();
    expect(() =>
      checkEnvironmentDriftRepairGate({ ...record, schema: 'microglia.other/1' }, pinnedInput()),
    ).toThrow(/record schema mismatch/);
    expect(() =>
      checkEnvironmentDriftRepairGate(
        { ...record, verdict: { ...record.verdict, replayRepairLift: false } },
        pinnedInput(),
      ),
    ).toThrow(/record drifted from the fixture recompute/);
    expect(() => checkEnvironmentDriftRepairGate(null, pinnedInput())).toThrow(TypeError);
    expect(() => checkEnvironmentDriftRepairGate([], pinnedInput())).toThrow(TypeError);
  });

  it('turns one flipped threshold into a false line and FALSIFIED replication', () => {
    const record = build((input) => {
      input.thresholds.expectedTasksTotal = 656;
    });
    expect(record.verdict.datasetCompositionReconciles).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    const lines = environmentDriftRepairGateLines(record);
    expect(lines).toContain('dataset composition reconciles: false');
    expect(lines[37]).toBe('replication verified: FALSIFIED');
  });

  it('pins the twelve-episode replay state machine', () => {
    const { replay } = build().reading;
    expect(replay.episodes).toBe(12);
    expect(replay.memories).toBe(8);
    expect(replay.policies).toBe(6);
    expect(replay.staleMemories).toBe(2);
    expect(replay.staleSharePct).toBe(25);
    expect(replay.successes).toEqual({
      noMemory: 6,
      rbFrozen: 6,
      rbRandomDelete: 5,
      rbRepairDelete: 7,
      rbMemoryRepair: 8,
      rbRebuild: 11,
    });
    expect(replay.failures.noMemory).toEqual(['ep01', 'ep03', 'ep06', 'ep09', 'ep10', 'ep11']);
    expect(replay.failures.rbFrozen).toEqual(['ep02', 'ep05', 'ep09', 'ep10', 'ep11', 'ep12']);
    expect(replay.failures.rbRepairDelete).toEqual(['ep02', 'ep09', 'ep10', 'ep11', 'ep12']);
    expect(replay.failures.rbMemoryRepair).toEqual(['ep02', 'ep09', 'ep10', 'ep12']);
    expect(replay.failures.rbRebuild).toEqual(['ep09']);
    expect(replay.signatures.noMemory).toBe('ep01|ep03|ep06|ep09|ep10|ep11');
    expect(replay.signatures.rbRebuild).toBe('ep09');
    expect(replay.staleFinal).toEqual({
      noMemory: 2,
      rbFrozen: 2,
      rbRandomDelete: 1,
      rbRepairDelete: 1,
      rbMemoryRepair: 1,
      rbRebuild: 0,
    });
    expect(replay.judgeCalls).toEqual({
      noMemory: 0,
      rbFrozen: 0,
      rbRandomDelete: 7,
      rbRepairDelete: 10,
      rbMemoryRepair: 8,
      rbRebuild: 0,
    });
    expect(replay.repairCalls).toEqual({
      noMemory: 0,
      rbFrozen: 0,
      rbRandomDelete: 0,
      rbRepairDelete: 0,
      rbMemoryRepair: 2,
      rbRebuild: 0,
    });
    expect(replay.rebuildCalls).toEqual({
      noMemory: 0,
      rbFrozen: 0,
      rbRandomDelete: 0,
      rbRepairDelete: 0,
      rbMemoryRepair: 0,
      rbRebuild: 64,
    });
    expect(replay.frozenHarmEpisodes).toEqual(['ep02', 'ep05', 'ep12']);
    expect(replay.frozenHelpEpisodes).toEqual(['ep01', 'ep03', 'ep06']);
    expect(replay.frozenNetGain).toBe(0);
    expect(replay.repairLift).toBe(2);
    expect(replay.repairStaleFailures).toBe(3);
    expect(replay.repairApplications).toBe(2);
    expect(replay.deleteVsRepairDelta).toBe(-1);
    expect(replay.randomVsFrozenDelta).toBe(-1);
    expect(replay.repairCostUnits).toBe(10);
    expect(replay.rebuildCostUnits).toBe(64);
    expect(replay.rebuildCostMultiple).toBe(6.4);
    expect(replay.uniqueSignatures).toBe(6);
    expect(replay.repairedMemories).toEqual(['m3']);
    expect(replay.deletedRandom).toEqual(['m6', 'm4', 'm3']);
    expect(replay.deletedRepairDelete).toEqual(['m3']);
    expect(replay.repairFixesStale).toBe(true);
    expect(replay.sourceMissingBlocksRepair).toBe(true);
    expect(replay.triggerEpisodeNotRerun).toBe(true);
    expect(replay.rebuiltClean).toBe(true);
  });

  it('flips each of the 22 verdicts alone', () => {
    flipsAlone((input) => { input.thresholds.expectedSites = 5; }, 'datasetCompositionReconciles');
    flipsAlone((input) => { input.thresholds.expectedDriftRules = 81; }, 'driftOperatorMixReconciles');
    flipsAlone((input) => { input.thresholds.expectedMainRows = 11; }, 'mainTableCountsReconcile');
    flipsAlone((input) => { input.thresholds.expectedFlashMsrPost = 26; }, 'stalenessUtilityReconciles');
    flipsAlone((input) => { input.thresholds.expectedFlashOccurrences = 33; }, 'repairOccurrenceReconciles');
    flipsAlone((input) => { input.thresholds.expectedBaseFlashSr = 45.2; }, 'strategyTradeoffHolds');
    flipsAlone((input) => { input.thresholds.expectedFailureDrivenTotal = 51.4; }, 'ablationVariantOrder');
    flipsAlone((input) => { input.thresholds.expectedRbFlashB = 19; }, 'pairedComparisonsAgree');
    flipsAlone((input) => { input.thresholds.expectedMuShiftFlash = 3.3; }, 'muShiftNotSignificant');
    flipsAlone((input) => { input.thresholds.expectedNoMemoryTotal = 47.5; }, 'baselineReproduction');
    flipsAlone((input) => { input.thresholds.expectedFlashFireN = 48; }, 'conflictFireGradient');
    flipsAlone((input) => { input.thresholds.expectedJudgeFp = 5; }, 'judgeValidationHolds');
    flipsAlone((input) => { input.thresholds.expectedFlashTpr = 60.4; }, 'tracerFlaggingReconciles');
    flipsAlone((input) => { input.thresholds.expectedFlashRepairCalls = 388; }, 'costLedgerReconciles');
    flipsAlone((input) => { input.thresholds.expectedReplayEpisodes = 13; }, 'replayStaleQuarter');
    flipsAlone((input) => { input.thresholds.expectedFrozenNetGain = 1; }, 'replayFrozenHarm');
    flipsAlone((input) => { input.thresholds.expectedRepairLift = 3; }, 'replayRepairLift');
    flipsAlone((input) => { input.thresholds.expectedRepairStaleFailures = 4; }, 'replayRepairBoundaries');
    flipsAlone((input) => { input.thresholds.expectedRepairStaleFinal = 2; }, 'replayRepairStaleReduced');
    flipsAlone((input) => { input.thresholds.expectedDeleteVsRepairDelta = 0; }, 'replayDeleteBelowRepair');
    flipsAlone((input) => { input.thresholds.expectedRandomDeleteSuccesses = 6; }, 'replayRandomInconsistent');
    flipsAlone((input) => { input.thresholds.expectedRebuildSuccesses = 12; }, 'replayRebuildBestCostly');
  });
});

describe('R370 — malformed inputs are refused branch by branch', () => {
  it('rejects schema, metric, source, paper, ledger, reference and notes faults', () => {
    rejects((input) => { input.schema = 'other'; });
    rejects((input) => { input.metric = 'other'; });
    rejects((input) => { input.source = null; });
    rejects((input) => { input.source.extra = 1; });
    rejects((input) => { input.source.path = ''; });
    rejects((input) => { input.source.sha256 = 'abc'; });
    rejects((input) => { input.source.sha256 = 'A'.repeat(64); });
    rejects((input) => { input.reference = []; });
    rejects((input) => { input.reference.paper = null; });
    rejects((input) => { input.reference.paper.extra = 1; });
    rejects((input) => { input.reference.paper.title = ''; });
    rejects((input) => { input.reference.paper.authors = []; });
    rejects((input) => { input.reference.paper.authors = [1]; });
    rejects((input) => { input.reference.paper.arxiv = 3; });
    rejects((input) => { input.reference.paper.url = ''; });
    rejects((input) => { input.reference.paper.submitted = ''; });
    rejects((input) => { input.reference.paper.venue = ''; });
    rejects((input) => { input.reference.note = ''; });
    rejects((input) => { input.reference.headline = ''; });
    rejects((input) => { input.reference.ledger = null; });
    rejects((input) => { input.reference.ledger.sha256 = '0'.repeat(63); });
    rejects((input) => { input.reference.reported = null; });
    rejects((input) => { delete input.reference.reported.benchmark; });
    rejects((input) => { input.reference.reported.extra = 1; });
    rejects((input) => { input.reference.reported.benchmark = 7; });
    rejects((input) => { input.reference.reported.sites = 'four'; });
    rejects((input) => { input.reference.reported.sites = Number.NaN; });
    rejects((input) => { input.notes = []; });
    rejects((input) => { input.notes = 'x'; });
    rejects((input) => { input.notes = [1]; });
    rejects((input) => { input.notes = ['']; });
  });

  it('checks every threshold key and each threshold kind', () => {
    rejects((input) => { input.thresholds = []; });
    rejects((input) => { delete input.thresholds.expectedTasksTotal; });
    rejects((input) => { input.thresholds.unknownKey = 1; });
    rejects((input) => { input.thresholds.benchmark = ''; });
    rejects((input) => { input.thresholds.paperId = 7; });
    rejects((input) => { input.thresholds.expectedSites = '4'; });
    rejects((input) => { input.thresholds.expectedSites = 4.5; });
    rejects((input) => { input.thresholds.expectedSites = 0; });
    rejects((input) => { input.thresholds.expectedFrozenNetGain = -1; });
    rejects((input) => { input.thresholds.expectedFrozenNetGain = 1.5; });
    rejects((input) => { input.thresholds.expectedFlashE0NoMem = 0; });
    rejects((input) => { input.thresholds.expectedFlashE0NoMem = -1; });
    rejects((input) => { input.thresholds.expectedFlashE0NoMem = Number.POSITIVE_INFINITY; });
    rejects((input) => { input.thresholds.expectedFlashOccurrencePct = 101; });
    rejects((input) => { input.thresholds.expectedFlashOccurrencePct = -1; });
    rejects((input) => { input.thresholds.expectedFlashOccurrencePct = 'x'; });
    rejects((input) => { input.thresholds.expectedAdminTracerDelta = 'x'; });
    for (const key of Object.keys(fixture.thresholds)) {
      rejects((input) => { delete input.thresholds[key]; });
    }
  });

  it('rejects dataset site, operator and representative faults', () => {
    rejects((input) => { input.dataset = null; });
    rejects((input) => { input.dataset.extra = 1; });
    rejects((input) => { input.dataset.sites = input.dataset.sites.slice(0, 3); });
    rejects((input) => { input.dataset.sites[0].extra = 1; });
    rejects((input) => { input.dataset.sites[0].id = 'other'; });
    rejects((input) => { input.dataset.sites[0].train = 0; });
    rejects((input) => { input.dataset.sites[0].test = -1; });
    rejects((input) => { input.dataset.sites[0].total = 1.5; });
    rejects((input) => { input.dataset.sites[0].total = 230; });
    rejects((input) => { input.dataset.sites[1].id = 'shopping'; });
    rejects((input) => { input.dataset.splits = null; });
    rejects((input) => { input.dataset.splits.extra = 1; });
    rejects((input) => { input.dataset.splits.train = 0; });
    rejects((input) => { input.dataset.splits.test = 0; });
    rejects((input) => { input.dataset.splits.total = 1.5; });
    rejects((input) => { input.dataset.operators = input.dataset.operators.slice(0, 3); });
    rejects((input) => { input.dataset.operators[0].extra = 1; });
    rejects((input) => { input.dataset.operators[0].id = 'other'; });
    rejects((input) => { input.dataset.operators[0].shopping = -1; });
    rejects((input) => { input.dataset.operators[0].total = 1.5; });
    rejects((input) => { input.dataset.operators[1].id = 'uiRename'; });
    rejects((input) => { input.dataset.operatorTotals = null; });
    rejects((input) => { input.dataset.operatorTotals.extra = 1; });
    rejects((input) => { input.dataset.operatorTotals.shopping = -1; });
    rejects((input) => { input.dataset.operatorTotals.total = 1.5; });
    rejects((input) => { input.dataset.templates = input.dataset.templates.slice(0, 3); });
    rejects((input) => { input.dataset.templates[0] = 'other'; });
    rejects((input) => { input.dataset.templates.reverse(); });
    rejects((input) => { input.dataset.representative = input.dataset.representative.slice(0, 3); });
    rejects((input) => { input.dataset.representative[0].extra = 1; });
    rejects((input) => { input.dataset.representative[0].site = 'other'; });
    rejects((input) => { input.dataset.representative[0].operator = 'other'; });
    rejects((input) => { input.dataset.representative[0].target = ''; });
    rejects((input) => { input.dataset.representative[0].change = ''; });
  });

  it('rejects main table faults', () => {
    rejects((input) => { input.main = input.main.slice(0, 9); });
    rejects((input) => { input.main[0].extra = 1; });
    rejects((input) => { input.main[0].model = 'other'; });
    rejects((input) => { input.main[0].condition = 'other'; });
    rejects((input) => { input.main[0].environment = 'E2'; });
    rejects((input) => { input.main[0].usesPreDriftMemory = 'false'; });
    rejects((input) => { input.main[0].sites = null; });
    rejects((input) => { input.main[0].sites.extra = 1; });
    rejects((input) => { input.main[0].sites.shopping = null; });
    rejects((input) => { input.main[0].sites.shopping.extra = 1; });
    rejects((input) => { input.main[0].sites.shopping.sr = 101; });
    rejects((input) => { input.main[0].sites.shopping.sr = -1; });
    rejects((input) => { input.main[0].sites.shopping.steps = 0; });
    rejects((input) => { input.main[0].sites.shopping.steps = -1; });
    rejects((input) => { input.main[0].total = null; });
    rejects((input) => { input.main[0].total.sr = 150; });
    rejects((input) => { input.main[0].total.steps = 0; });
    rejects((input) => { input.main[1].condition = 'noMemory'; });
  });

  it('rejects staleness, repair-rate, strategy and ablation faults', () => {
    rejects((input) => { input.staleness = null; });
    rejects((input) => { input.staleness = input.staleness.slice(0, 1); });
    rejects((input) => { input.staleness[0].extra = 1; });
    rejects((input) => { input.staleness[0].model = 'other'; });
    rejects((input) => { input.staleness[0].msrPost = 150; });
    rejects((input) => { input.staleness[0].msrPost = -1; });
    rejects((input) => { input.staleness[0].postMu = 'x'; });
    rejects((input) => { input.staleness[0].postDeltaPrinted = Number.NaN; });
    rejects((input) => { input.staleness[0].repairMsr = 101; });
    rejects((input) => { input.staleness[0].repairMu = null; });
    rejects((input) => { input.staleness[0].repairDeltaPrinted = 'x'; });
    rejects((input) => { input.staleness[0].preMu = 'x'; });
    rejects((input) => { input.staleness[1].model = 'gemini25Flash'; });
    rejects((input) => { input.repairRates = null; });
    rejects((input) => { input.repairRates = input.repairRates.slice(0, 9); });
    rejects((input) => { input.repairRates[0].extra = 1; });
    rejects((input) => { input.repairRates[0].model = 'other'; });
    rejects((input) => { input.repairRates[0].site = 'other'; });
    rejects((input) => { input.repairRates[0].n = 0; });
    rejects((input) => { input.repairRates[0].occurrencePct = 101; });
    rejects((input) => { input.repairRates[0].applicationPct = -1; });
    rejects((input) => { input.repairRates[0].liftPp = 'x'; });
    rejects((input) => { input.repairRates[1].site = 'shopping'; });
    rejects((input) => { input.strategies = null; });
    rejects((input) => { input.strategies = input.strategies.slice(0, 4); });
    rejects((input) => { input.strategies[0].extra = 1; });
    rejects((input) => { input.strategies[0].id = 'other'; });
    rejects((input) => { input.strategies[0].flashSr = 101; });
    rejects((input) => { input.strategies[0].flashMsr = -1; });
    rejects((input) => { input.strategies[0].proSr = 150; });
    rejects((input) => { input.strategies[0].proMsr = 'x'; });
    rejects((input) => { input.strategies[1].id = 'base'; });
    rejects((input) => { input.ablation = null; });
    rejects((input) => { input.ablation = input.ablation.slice(0, 3); });
    rejects((input) => { input.ablation[0].extra = 1; });
    rejects((input) => { input.ablation[0].variant = 'other'; });
    rejects((input) => { input.ablation[0].shopping = 101; });
    rejects((input) => { input.ablation[0].shoppingAdmin = -1; });
    rejects((input) => { input.ablation[0].gitlab = 150; });
    rejects((input) => { input.ablation[0].reddit = 'x'; });
    rejects((input) => { input.ablation[1].variant = 'failureDriven'; });
  });

  it('rejects paired, mu-shift, baseline and conflict faults', () => {
    rejects((input) => { input.paired = null; });
    rejects((input) => { input.paired = input.paired.slice(0, 5); });
    rejects((input) => { input.paired[0].extra = 1; });
    rejects((input) => { input.paired[0].comparison = 'other'; });
    rejects((input) => { input.paired[0].model = 'other'; });
    rejects((input) => { input.paired[0].b = -1; });
    rejects((input) => { input.paired[0].c = 1.5; });
    rejects((input) => { input.paired[0].deltaPp = 'x'; });
    rejects((input) => { input.paired[0].ciLow = null; });
    rejects((input) => { input.paired[0].ciHigh = 'x'; });
    rejects((input) => { input.paired[0].pExact = 1.5; });
    rejects((input) => { input.paired[0].pExact = -0.1; });
    rejects((input) => { input.paired[1].model = 'flash'; });
    rejects((input) => { input.muShift = null; });
    rejects((input) => { input.muShift = input.muShift.slice(0, 1); });
    rejects((input) => { input.muShift[0].extra = 1; });
    rejects((input) => { input.muShift[0].model = 'other'; });
    rejects((input) => { input.muShift[0].decreasePp = 0; });
    rejects((input) => { input.muShift[0].decreasePp = -1; });
    rejects((input) => { input.muShift[0].ciLow = 'x'; });
    rejects((input) => { input.muShift[0].ciHigh = 'x'; });
    rejects((input) => { input.muShift[1].model = 'flash'; });
    rejects((input) => { input.baselines = null; });
    rejects((input) => { input.baselines = input.baselines.slice(0, 2); });
    rejects((input) => { input.baselines[0].extra = 1; });
    rejects((input) => { input.baselines[0].method = 'other'; });
    rejects((input) => { input.baselines[0].sites.shopping.sr = 101; });
    rejects((input) => { input.baselines[0].total.steps = 0; });
    rejects((input) => { input.baselines[1].method = 'noMemory'; });
    rejects((input) => { input.conflict = null; });
    rejects((input) => { input.conflict = input.conflict.slice(0, 3); });
    rejects((input) => { input.conflict[0].extra = 1; });
    rejects((input) => { input.conflict[0].model = 'other'; });
    rejects((input) => { input.conflict[0].group = 'other'; });
    rejects((input) => { input.conflict[0].n = 0; });
    rejects((input) => { input.conflict[0].deltaPp = 'x'; });
    rejects((input) => { input.conflict[0].pExact = 2; });
    rejects((input) => { input.conflict[0].pExact = -1; });
    rejects((input) => { input.conflict[1].group = 'fire'; });
  });

  it('rejects judge, tracer and cost faults', () => {
    rejects((input) => { input.judge = null; });
    rejects((input) => { input.judge.extra = 1; });
    rejects((input) => { input.judge.rows = input.judge.rows.slice(0, 3); });
    rejects((input) => { input.judge.rows[0].extra = 1; });
    rejects((input) => { input.judge.rows[0].site = 'other'; });
    rejects((input) => { input.judge.rows[0].n = 0; });
    rejects((input) => { input.judge.rows[0].accPct = 101; });
    rejects((input) => { input.judge.rows[0].kappa = 1.1; });
    rejects((input) => { input.judge.rows[0].kappa = -1.1; });
    rejects((input) => { input.judge.rows[0].kappa = 'x'; });
    rejects((input) => { input.judge.rows[0].fp = -1; });
    rejects((input) => { input.judge.rows[0].fn = 1.5; });
    rejects((input) => { input.judge.rows[1].site = 'shopping'; });
    rejects((input) => { input.judge.total = null; });
    rejects((input) => { input.judge.total.extra = 1; });
    rejects((input) => { input.judge.total.n = 0; });
    rejects((input) => { input.judge.total.accPct = 150; });
    rejects((input) => { input.judge.total.kappa = 2; });
    rejects((input) => { input.judge.total.kappa = -2; });
    rejects((input) => { input.judge.total.fp = -1; });
    rejects((input) => { input.judge.total.fn = 'x'; });
    rejects((input) => { input.judge.humanMsrPct = 101; });
    rejects((input) => { input.judge.judgeMsrPct = -1; });
    rejects((input) => { input.tracer = null; });
    rejects((input) => { input.tracer = input.tracer.slice(0, 1); });
    rejects((input) => { input.tracer[0].extra = 1; });
    rejects((input) => { input.tracer[0].model = 'other'; });
    rejects((input) => { input.tracer[0].tprPct = 101; });
    rejects((input) => { input.tracer[0].fprPct = -1; });
    rejects((input) => { input.tracer[0].tprFlagged = -1; });
    rejects((input) => { input.tracer[0].tprTotal = 0; });
    rejects((input) => { input.tracer[0].fprFlagged = -1; });
    rejects((input) => { input.tracer[0].fprTotal = 0; });
    rejects((input) => { input.tracer[0].tprFlagged = 33; });
    rejects((input) => { input.tracer[0].fprFlagged = 40; });
    rejects((input) => { input.tracer[1].model = 'flash'; });
    rejects((input) => { input.costs = null; });
    rejects((input) => { input.costs = input.costs.slice(0, 7); });
    rejects((input) => { input.costs[0].extra = 1; });
    rejects((input) => { input.costs[0].model = 'other'; });
    rejects((input) => { input.costs[0].policy = 'other'; });
    rejects((input) => { input.costs[0].judgeCalls = -1; });
    rejects((input) => { input.costs[0].repairCalls = 1.5; });
    rejects((input) => { input.costs[0].costUsd = -1; });
    rejects((input) => { input.costs[0].costUsd = 'x'; });
    rejects((input) => { input.costs[1].policy = 'base'; });
  });

  it('rejects replay faults and downstream domain words case-insensitively', () => {
    rejects((input) => { input.replay = null; });
    rejects((input) => { input.replay.extra = 1; });
    rejects((input) => { input.replay.memories = input.replay.memories.slice(0, 7); });
    rejects((input) => { input.replay.memories[0] = 'm9'; });
    rejects((input) => { input.replay.memories.reverse(); });
    rejects((input) => { input.replay.staleMemories = ['m3']; });
    rejects((input) => { input.replay.staleMemories = ['m3', 'm9']; });
    rejects((input) => { input.replay.staleMemories = ['m3', 'm3']; });
    rejects((input) => { input.replay.staleMemories = [1, 2]; });
    rejects((input) => { input.replay.episodes = input.replay.episodes.slice(0, 11); });
    rejects((input) => { input.replay.episodes[0].extra = 1; });
    rejects((input) => { input.replay.episodes[0].id = 'ep13'; });
    rejects((input) => { input.replay.episodes[0].memId = 'm9'; });
    rejects((input) => { input.replay.episodes[0].driftKind = 'other'; });
    rejects((input) => { input.replay.episodes[0].memoryApplicable = 1; });
    rejects((input) => { input.replay.episodes[0].tracerFlags = 'yes'; });
    rejects((input) => { input.replay.episodes[0].sourceAvailable = null; });
    rejects((input) => { input.replay.episodes[0].noMemorySucceeds = 0; });
    rejects((input) => { input.replay.episodes[1].id = 'ep01'; });
    rejects((input) => { input.replay.policies = input.replay.policies.slice(0, 5); });
    rejects((input) => { input.replay.policies.reverse(); });
    rejects((input) => { input.replay.policies = 'x'; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => { input.notes[0] = `contains ${word} token`; });
      rejects((input) => { input.notes[0] = `CONTAINS ${word.toUpperCase()} TOKEN`; });
    }
  });
});

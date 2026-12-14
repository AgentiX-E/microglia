import { describe, expect, it } from 'vitest';
import { COVERAGE_FLOORS } from '../tau2-use-census.js';
import {
  LEARNING_FIELDS,
  PROJECTION,
  armRecordFromDriver,
  samplingOf,
  storeCensus,
  type Tau2Raw,
} from '../tau2-instrument.js';

function raw(over: Partial<Tau2Raw> = {}): Tau2Raw {
  return {
    train: ['t1', 't2'],
    test: ['e1', 'e2'],
    trials: 4,
    unscored: 0,
    servedPackSizes: [1, 2],
    learning: {
      rows: 2,
      unanswered: 0,
      edited: 2,
      distilled: 2,
      distillFailed: 0,
    },
    turns: { total: 40, failed: 0, scope: 'run' },
    domains: { stored: 2, withoutDomain: 0, unscopedIn: 0, widenedIn: 0 },
    scenario: { learn: 'retail', test: 'retail', recall: 'retail' },
    ...over,
  };
}

describe('storeCensus', () => {
  const item = (status: string, domain?: string, statusReason?: string, when?: string) => ({
    status,
    scope: domain === undefined ? {} : { domain },
    ...(statusReason === undefined ? {} : { statusReason }),
    ...(when === undefined ? {} : { when }),
  });

  it('counts the store by status and by what the recall scope can reach', () => {
    const census = storeCensus(
      [
        item('active', 'retail'),
        item('active', 'retail'),
        item('active', 'airline'),
        item('quarantined', 'retail'),
        item('retired'),
      ],
      'retail',
    );
    expect(census.stored).toBe(5);
    expect(census.active).toBe(3);
    // Two of the three active items were stored under the scenario this run recalls in; the third
    // is active and unreachable, which is a different defect from being inactive.
    expect(census.servable).toBe(2);
    expect(census.statuses).toEqual({
      active: 3,
      candidate: 0,
      quarantined: 1,
      retired: 1,
      other: 0,
    });
  });

  it('counts the conditions of the servable items, because a rule with none is recalled by nothing', () => {
    // R51. The R49 store held ten rules, all ten servable, and not one of them
    // stated a condition: every rule was "a request of this shape is resolved by
    // calling ...", which shares no term with the question and says nothing about
    // where it applies. Thirty-eight percent of requests were served an empty pack
    // and the pack that did arrive carried 0.76 rules. A census that counts
    // servable items alone would have called that store healthy.
    const census = storeCensus(
      [
        item('active', 'retail', undefined, 'the customer asks to cancel a shipment'),
        item('active', 'retail', undefined, '   '),
        item('active', 'retail'),
        // Out of scope: unconditioned for a different reason, and folding the two
        // populations together would let one defect hide behind the other.
        item('active', 'airline', undefined, 'a refund on a delayed flight'),
      ],
      'retail',
    );
    expect(census.servable).toBe(3);
    expect(census.conditioned).toBe(1);
    expect(census.unconditioned).toBe(2);
  });

  it('separates "nothing active" from "nothing in scope"', () => {
    expect(storeCensus([item('candidate', 'retail')], 'retail')).toMatchObject({
      active: 0,
      servable: 0,
    });
    expect(storeCensus([item('active', 'airline')], 'retail')).toMatchObject({
      active: 1,
      servable: 0,
    });
  });

  it('counts a status it does not know as other rather than as active', () => {
    const census = storeCensus([item('archived', 'retail')], 'retail');
    expect(census.statuses.other).toBe(1);
    expect(census.active).toBe(0);
    expect(census.servable).toBe(0);
  });

  it('counts why an item was not activated, because the status alone does not say', () => {
    // R43's store held 24 items, none active, and the status could not say whether the admission gate
    // refused them for evidence, for confidence, or for the corroboration rule that prose needs two
    // tasks to clear. Three different repairs wear one status; the reason is what makes the next round
    // a hypothesis rather than a guess.
    const census = storeCensus(
      [
        item('candidate', 'retail', 'insufficient-evidence'),
        item('candidate', 'retail', 'insufficient-evidence'),
        item('candidate', 'retail', 'needs-corroboration'),
        item('active', 'retail', 'confidence-cleared'),
        item('retired'),
      ],
      'retail',
    );
    expect(census.reasons).toEqual({
      'insufficient-evidence': 2,
      'needs-corroboration': 1,
      'confidence-cleared': 1,
    });
  });

  it('invents no reason for an item that records none', () => {
    expect(storeCensus([item('active', 'retail')], 'retail').reasons).toEqual({});
  });

  it('reads an empty store as zero everywhere', () => {
    expect(storeCensus([], 'retail')).toEqual({
      stored: 0,
      active: 0,
      servable: 0,
      reasons: {},
      statuses: {
        active: 0,
        candidate: 0,
        quarantined: 0,
        retired: 0,
        other: 0,
      },
      conditioned: 0,
      unconditioned: 0,
      admission: {
        measured: 0,
        trustMin: 0,
        trustMax: 0,
        trustMean: 0,
        supportMin: 0,
        supportMax: 0,
        supportMean: 0,
        confidenceMin: 0,
        confidenceMax: 0,
        confidenceMean: 0,
        supportOnly: 0,
      },
    });
  });
});

describe('the memoryLayer field', () => {
  it('carries the journal an arm served from, and omits it on an arm that opened no store', () => {
    const cortex = { kind: 'cortex' as const, storage: 'SqliteStorage' as const, admit: 0.5 };
    expect(armRecordFromDriver(raw({ memoryLayer: cortex })).memoryLayer).toEqual(cortex);
    expect(armRecordFromDriver(raw()).memoryLayer).toBeUndefined();
  });
});

describe('samplingOf and the sampling field', () => {
  it('reads the phase summary sampling block, including null for the provider default', () => {
    expect(samplingOf({ sampling: { temperature: 0, seed: 300 } })).toEqual({ temperature: 0, seed: 300 });
    expect(samplingOf({ sampling: { temperature: null, seed: 300 } })).toEqual({ temperature: null, seed: 300 });
  });

  it('returns undefined for a summary that predates the block, and for no summary', () => {
    expect(samplingOf({ phase: 'eval' })).toBeUndefined();
    expect(samplingOf(undefined)).toBeUndefined();
  });

  it('refuses a malformed sampling block rather than dropping it', () => {
    expect(() => samplingOf({ sampling: null })).toThrow('sampling must be an object');
    expect(() => samplingOf({ sampling: [] })).toThrow('sampling must be an object');
    expect(() => samplingOf({ sampling: { temperature: '0', seed: 300 } })).toThrow('sampling.temperature');
    expect(() => samplingOf({ sampling: { temperature: -0.1, seed: 300 } })).toThrow('sampling.temperature');
    expect(() => samplingOf({ sampling: { temperature: 2.1, seed: 300 } })).toThrow('sampling.temperature');
    expect(() => samplingOf({ sampling: { temperature: 0.5, seed: 1.5 } })).toThrow('sampling.seed');
    expect(() => samplingOf({ sampling: { temperature: 0.5, seed: -1 } })).toThrow('sampling.seed');
    expect(() => samplingOf({ sampling: { temperature: 0.5 } })).toThrow('sampling.seed');
  });

  it('carries the sampling block through the projection and omits it when absent', () => {
    const withSampling = armRecordFromDriver(raw({ sampling: { temperature: 0, seed: 300 } }));
    expect(withSampling.sampling).toEqual({ temperature: 0, seed: 300 });
    expect(armRecordFromDriver(raw()).sampling).toBeUndefined();
  });

  it('gives sampling a carried decision in the projection table', () => {
    expect(PROJECTION.sampling).toBe('carried');
  });
});

describe('armRecordFromDriver', () => {
  it('records what the four gate families read, on a clean run', () => {
    const record = armRecordFromDriver(raw());
    expect(record.arm).toBe('memory');
    expect(record.tasks).toBe(2);
    expect(record.trials).toBe(4);
    expect(record.unscored).toBe(0);
    expect(record.meanPackIds).toBeCloseTo(1.5, 12);
    expect(record.turns).toEqual({ total: 40, failures: 0, scope: 'run' });
    expect(record.learning).toEqual({
      rows: 2,
      unanswered: 0,
      edited: 2,
      distilled: 2,
      distillFailed: 0,
    });
    expect(record.domainOrigin).toEqual({
      storedWithDomain: 2,
      storedWithoutDomain: 0,
      unscopedIn: 0,
      widenedIn: 0,
    });
  });

  it('carries the three scenario names a cross-domain arm has', () => {
    // Without this the record cannot say whether a transfer happened: a store learned in `retail`
    // and recalled under `retail` while answering `airline` is a foreign pack by construction, and
    // the difference between that and a `retail` run is one field.
    const record = armRecordFromDriver(
      raw({ scenario: { learn: 'retail', test: 'airline', recall: 'retail' } }),
    );
    expect(record.scenario).toEqual({
      learn: 'retail',
      test: 'airline',
      recall: 'retail',
    });
  });

  it('carries the scenario sizes when the driver listed them, and says nothing when it did not', () => {
    // The arm is scored on a split, and a split of fifty says nothing about whether the scenario had
    // fifty tasks or a thousand. The pair reads this to state the ceiling a dispatch cannot lift.
    expect(
      armRecordFromDriver(raw({ scenarioTasks: { learn: 115, test: 115 } })).scenarioTasks,
    ).toEqual({
      learn: 115,
      test: 115,
    });
    // Absent on every artefact written before the field existed: the pair then reports no ceiling
    // rather than one built from a guess about the scenario's size.
    expect(armRecordFromDriver(raw()).scenarioTasks).toBeUndefined();
  });

  it("carries the store's own text, the form and the note — the three fields R56 lost", () => {
    // The driver wrote all three and the arm record dropped all three, so R56's artefact came back
    // with no item text, no `distillForm` and no note: two of its four predictions could not be
    // graded and the third could not be explained. A projection that silently drops a field is worse
    // than one that refuses, because the artefact still looks complete.
    const sample = {
      items: [
        {
          id: 'a',
          kind: 'procedure',
          status: 'active',
          when: 'when the customer asks to cancel an order',
          statement: 'confirm which order the customer means',
          trust: 0.9,
          scope: { domain: 'retail' },
          supportTasks: 2,
          evidence: 2,
        },
      ],
      limit: 64,
      maxChars: 240,
      omitted: 0,
      truncated: 0,
    };
    const record = armRecordFromDriver(
      raw({
        storeItems: sample,
        distillForm: {
          form: 'procedure',
          toolInventory: ['find_user'],
          refused: 3,
        },
        injectionNote: { mode: 'standard', declared: false },
      }),
    );
    expect(record.storeItems?.items[0]?.supportTasks).toBe(2);
    expect(record.distillForm).toEqual({
      form: 'procedure',
      toolInventory: ['find_user'],
      refused: 3,
    });
    expect(record.injectionNote).toEqual({ mode: 'standard', declared: false });
  });

  it('omits all three when an older driver wrote none of them', () => {
    const record = armRecordFromDriver(raw());
    expect(record.storeItems).toBeUndefined();
    expect(record.distillForm).toBeUndefined();
    expect(record.injectionNote).toBeUndefined();
  });

  it('carries the store census and the recall tally, so a zero rate has a population', () => {
    const record = armRecordFromDriver(
      raw({
        store: {
          stored: 14,
          active: 14,
          servable: 14,
          statuses: {
            active: 14,
            candidate: 0,
            quarantined: 0,
            retired: 0,
            other: 0,
          },
        },
        recall: { requests: 200, served: 0, empty: 200 },
      }),
    );
    expect(record.store).toMatchObject({ stored: 14, servable: 14 });
    expect(record.recall).toEqual({ requests: 200, served: 0, empty: 200 });
  });

  it('omits both when the driver did not count them, rather than reporting zeros', () => {
    const record = armRecordFromDriver(raw());
    expect(record.store).toBeUndefined();
    expect(record.recall).toBeUndefined();
  });

  it('builds the use census from the facade observations, beside V1', () => {
    // Real kernel values: 'cancel my reservation' vs 'cancel reservation' is full
    // coverage, 'refund order' vs it is zero, and a content-free query is reported
    // as unmeasurable by the profile. The census counts zero-coverage pairs.
    const record = armRecordFromDriver(
      raw({
        useObservations: [
          {
            query: 'cancel my reservation',
            statements: ['cancel reservation'],
          },
          { query: 'refund order', statements: ['cancel reservation'] },
        ],
        widenedItems: 3,
      }),
    );
    expect(record.use).toEqual({
      arm: 'as-is',
      recallRequests: 2,
      recallServed: 2,
      meanPackIds: 1,
      injectedPairs: 2,
      zeroCoveragePairs: 1,
      widenedItems: 3,
    });
  });

  it('names a non-default use arm when the driver collected under one', () => {
    const record = armRecordFromDriver(
      raw({
        useObservations: [{ query: 'cancel', statements: [] }],
        useArm: 'coverage-floored',
      }),
    );
    expect(record.use?.arm).toBe('coverage-floored');
    expect(record.use?.recallServed).toBe(0);
    expect(record.use?.widenedItems).toBe(0); // absent widenedItems defaults to 0
  });

  it('commits a coverage histogram beside the census from the same observations', () => {
    // The seven-field census is a scalar U3 cannot compute a floor from. The
    // histogram is reduced here, in-process, from the very observations that
    // produced the census, so the two readings cannot describe two populations.
    const record = armRecordFromDriver(
      raw({
        useObservations: [
          {
            query: 'cancel my reservation',
            statements: ['cancel reservation'],
          },
          { query: 'refund order', statements: ['cancel reservation'] },
        ],
      }),
    );
    expect(record.use?.injectedPairs).toBe(2);
    expect(record.coverage?.measuredPairs).toBe(2);
    expect(record.coverage?.floors).toHaveLength(COVERAGE_FLOORS.length);
    // floor 0 keeps every measurable pair; the first nonzero point empties the
    // one pack whose rule shares none of its question's content terms.
    expect(record.coverage?.floors[0]?.retainedPairs).toBe(2);
    const first = COVERAGE_FLOORS.find((f) => f > 0) as number;
    const row = record.coverage?.floors.find((r) => r.minCoverage === first);
    expect(row?.emptiedPacks).toBe(1);
    expect(row?.retainedPacks).toBe(1);
  });

  it('reports neither census nor histogram when the driver did not instrument it', () => {
    // Every artefact before R46 has none. An older run is "not measured", never a
    // run that served a perfectly relevant empty pack, and never a histogram
    // full of zeros standing in for a population that was never observed.
    expect(armRecordFromDriver(raw()).use).toBeUndefined();
    expect(armRecordFromDriver(raw()).coverage).toBeUndefined();
    expect(armRecordFromDriver(raw({ store: undefined })).use).toBeUndefined();
    expect(armRecordFromDriver(raw({ store: undefined })).coverage).toBeUndefined();
  });

  it('counts distinct held-out tasks in the denominator and keeps repeats in the split', () => {
    // V2 asks whether every question was evaluated exactly once. A record that de-duplicated the list
    // before the gate saw it would answer its own question, and answer it yes.
    const record = armRecordFromDriver(raw({ test: ['e1', 'e2', 'e2'] }));
    expect(record.tasks).toBe(2);
    expect(record.split?.test).toEqual(['e1', 'e2', 'e2']);
    expect(record.split?.train).toEqual(['t1', 't2']);
  });

  it('reports an empty pack set as zero items rather than as absent', () => {
    // The lane ran and served nothing: that is V1's failure case, and reporting `undefined` would turn
    // "the memory injected nothing" into "the gate was not applicable".
    expect(armRecordFromDriver(raw({ servedPackSizes: [] })).meanPackIds).toBe(0);
  });

  it('omits the reliability record when the run made no call', () => {
    // Zero calls is not perfect reliability, and a default of zero would say it was.
    const record = armRecordFromDriver(raw({ turns: { total: 0, failed: 0 } }));
    expect(record.turns).toBeUndefined();
    expect(Object.hasOwn(record, 'turns')).toBe(false);
  });

  it('reports the learning record even when it says nothing was learned', () => {
    // The first version omitted the record whenever the distiller's failure count was unavailable,
    // on the argument that a zero would hand V32 a perfect score for a quantity nobody measured. The
    // count was measurable all along — `host.distill` returns it — so omission became the worse lie:
    // the run whose store was empty reported no learning record at all, and `V32` was absent on the
    // one dispatch where it would have fired.
    const record = armRecordFromDriver(
      raw({
        learning: {
          rows: 32,
          unanswered: 0,
          edited: 32,
          distilled: 0,
          distillFailed: 32,
        },
      }),
    );
    expect(record.learning).toEqual({
      rows: 32,
      unanswered: 0,
      edited: 32,
      distilled: 0,
      distillFailed: 32,
    });
  });

  it('carries the distiller\u2019s own detail, and each count only when it was observed', () => {
    const record = armRecordFromDriver(
      raw({
        learning: {
          rows: 32,
          unanswered: 0,
          edited: 32,
          distilled: 30,
          distillFailed: 2,
          candidates: 41,
          events: 32,
          llmFailed: 12,
        },
      }),
    );
    expect(record.learning).toMatchObject({
      candidates: 41,
      events: 32,
      llmFailed: 12,
    });
    // The count without the reasons is one number for three different failures: a provider that
    // refused, a reply that did not parse, and a timeout have three different fixes. R58 recorded
    // `llmFailed: 11` of 15 and the artefact could not say which one it was, so the store looked
    // like a thin store rather than like a failing one.
    expect(record.learning?.llmFailedReasons).toBeUndefined();
  });

  it('carries why the fallback answered, by code, so the count has a cause', () => {
    const record = armRecordFromDriver(
      raw({
        learning: {
          rows: 15,
          unanswered: 0,
          edited: 15,
          distilled: 6,
          distillFailed: 0,
          candidates: 6,
          events: 15,
          llmFailed: 11,
          llmFailedReasons: { MG_E_INVALID_SIGNAL: 9, MG_E_PROVIDER: 2 },
        },
      }),
    );
    expect(record.learning?.llmFailedReasons).toEqual({ MG_E_INVALID_SIGNAL: 9, MG_E_PROVIDER: 2 });
  });

  it('carries one specimen per fault code, because a code names a category and not a reply', () => {
    const record = armRecordFromDriver(
      raw({
        learning: {
          rows: 15,
          unanswered: 0,
          edited: 15,
          distilled: 6,
          distillFailed: 0,
          events: 15,
          llmFailed: 11,
          llmFailedReasons: { MG_E_INVALID_SIGNAL: 11 },
          llmFailedSamples: { MG_E_INVALID_SIGNAL: 'MG_E_INVALID_SIGNAL: LLM response is not JSON <- {"cand' },
        },
      }),
    );
    expect(record.learning?.llmFailedSamples).toEqual({
      MG_E_INVALID_SIGNAL: 'MG_E_INVALID_SIGNAL: LLM response is not JSON <- {"cand',
    });
  });

  it('names the population a call tally covers, because a subset is not a rate over everything', () => {
    // The episodes' calls belong to the agent process; the distillation calls are the driver's own.
    // Supplying the second as if it were the first is the mistake; supplying nothing was the mistake
    // that let a run whose every distillation prompt was refused reach a reader as a quiet store.
    const record = armRecordFromDriver(
      raw({ turns: { total: 32, failed: 32, scope: 'distillation' } }),
    );
    expect(record.turns).toEqual({
      total: 32,
      failures: 32,
      scope: 'distillation',
    });
  });

  it('leaves the scope unnamed when the arm did not name one', () => {
    // Every artefact written before this field existed. Inventing a scope for them would be a claim
    // about which calls the tally covered, and nobody made it.
    const record = armRecordFromDriver(raw({ turns: { total: 40, failed: 1 } }));
    expect(record.turns).toEqual({ total: 40, failures: 1 });
    expect(record.turns === undefined ? true : Object.hasOwn(record.turns, 'scope')).toBe(false);
  });

  it('splits the store into the two domain buckets the ledger compares', () => {
    // V44's inequality is `storedWithoutDomain <= unscopedIn + widenedIn`, so the two sides have to be
    // counted from the same population: an item is either carrying a domain or it is not.
    const record = armRecordFromDriver(
      raw({
        domains: { stored: 5, withoutDomain: 2, unscopedIn: 1, widenedIn: 1 },
      }),
    );
    expect(record.domainOrigin).toEqual({
      storedWithDomain: 3,
      storedWithoutDomain: 2,
      unscopedIn: 1,
      widenedIn: 1,
    });
  });

  it('never reports a negative count when the buckets disagree with the total', () => {
    // A store that reports more domain-free items than items is broken, and a negative "with domain"
    // would make V44's sum true for the wrong reason instead of exposing the disagreement.
    const record = armRecordFromDriver(
      raw({
        domains: { stored: 1, withoutDomain: 3, unscopedIn: 0, widenedIn: 0 },
      }),
    );
    expect(record.domainOrigin?.storedWithDomain).toBe(0);
    expect(record.domainOrigin?.storedWithoutDomain).toBe(3);
  });

  it('names the arm it was asked for, so one function serves both arms', () => {
    expect(armRecordFromDriver(raw(), 'reference').arm).toBe('reference');
  });
});

describe('the projection has a decision for every field, and keeps it', () => {
  // R56 lost three fields here and nothing failed. `PROJECTION` is typed with `-?` over
  // `keyof Tau2Raw`, so a field added to the driver's record does not compile until it is given a
  // decision -- verified by adding one and watching `tsc` refuse. These two tests hold the runtime
  // side: the table says what the mapping does, and the mapping does what the table says.
  const full = (over: Partial<Tau2Raw> = {}): Tau2Raw =>
    raw({
      ...over,
      scenarioTasks: { learn: 115, test: 115 },
      // R120: the redundancy census travels beside the sample it was computed from, and a table entry
      // marked `carried` whose fixture never states the field is a decision nothing exercises.
      redundancy: { statements: 2, pairs: 1, joined: 1, groups: 1, redundancy: 0.5, largest: 2, floor: 0.6, truncated: 0 },
      // The provider's own account, so `PROJECTION.usage` has something to carry: a table entry marked
      // `carried` whose fixture never states the field is a decision nothing exercises.
      usage: {
        calls: 2_667,
        prompt_tokens: 17_313_848,
        cached_tokens: 13_226_076,
        uncached_tokens: 4_087_772,
        cache_hit_rate: 0.7639,
        cache: { measured: true, prefix_tokens: 4_120, prefix_coverage: 0.96 },
        cost: { usd: 0.8276, band: 'off_peak' },
      },
      store: {
        stored: 14,
        active: 14,
        servable: 14,
        statuses: {
          active: 14,
          candidate: 0,
          quarantined: 0,
          retired: 0,
          other: 0,
        },
      },
      recall: { requests: 200, served: 200, empty: 0 },
      // R204's body and store counts, stated for the reason every other carried field in this fixture is:
      // the projection is only checked against the fields the fixture defines, so a fixture without them
      // would let the table drop two fields the transient arm's whole reading depends on.
      serveBody: 'guidance',
      storeGrowth: { before: 14, after: 14, grew: false },
      // R307: the held treatment's own record. Stated here for the table's reason — a field marked
      // `carried` that the fixture never names is a decision nothing exercises, and the number that matters
      // is `asked = 1`: a held arm that asked seventy-five times is a live arm with a label.
      held: { asked: 1, replayed: 74, renderedChars: 812 },
      sampling: { temperature: 0, seed: 300 },
      // R313: the journal the arm served from, stated here for the table's reason — a carried decision
      // that the fixture never names is a decision nothing exercises.
      memoryLayer: { kind: 'cortex', storage: 'SqliteStorage', admit: 0.5 },
      // R152's travel budget: the field that reached a paid dispatch without a decision, because it
      // entered the record through a spread and `Tau2Raw` never declared it. The fixture states it so
      // the `carried` decision is exercised rather than merely written down.
      serveRotation: {
        mode: 'fair-share',
        cap: 3,
        requests: 40,
        servable: 14,
        distinct: 13,
        renders: 40,
        exhausted: ['retail/12', 'retail/29'],
        starved: 0,
        maxRenders: 3,
      },
      // R93: the rows behind `unscored`. The fixture holds one for the same reason it holds every
      // other carried field — a decision is only checked against the fields the fixture defines, so
      // a fixture without it would let the projection drop it silently.
      failures: [
        {
          task: 'retail/36',
          trial: 0,
          termination: 'INFRASTRUCTURE_ERROR',
          errorType: 'BadRequestError',
          error: 'tools: function.parameters is not an object',
          tracebackTail: 'File "tau2/runner/progress.py", line 100, in run_with_retry',
          attempts: 4,
        },
      ],
      // R123's sidecar census and R125's turn census: two blocks the phase computed, printed and dropped,
      // because the driver added them through a spread and `PROJECTION` never heard of them. A table entry
      // marked `carried` whose fixture never states the field is a decision nothing exercises -- which is
      // exactly how the drop survived a green gate.
      memory: {
        recall_url: 'http://127.0.0.1:34341',
        recalls: 162,
        recall_failures: 0,
        recall_empty: 0,
        silent_because: {},
        rivaled: 162,
        census: 162,
        episodeStarts: [0, 1, 2],
        recallRepeats: 0,
        margin_p50: 0.0928,
        margin_ladder: { '0.05': 53 },
      },
      turnCensus: { episodes: 160, measurable: 160, toolErrors: 24, rows: [] },
      // R132: the replay, with all three counts and the four cells. Stated here rather than left to a
      // `carried` entry the fixture omits: a decision nothing exercises is how R123's drop survived a green
      // gate, and this field is the one that says whether the store repairs its own cases.
      rehearsal: {
        tasks: 74,
        requests: 74,
        served: 71,
        reading: { paired: 74, repaired: 12, broke: 16, kept: 38, inert: 8, repairRate: 0.6, harmShare: 0.5714 },
      },
      // R89: what the pack served and what it refused. Carried rather than reduced, because the two
      // numbers it separates -- nothing relevant, and relevant but too long -- are the difference
      // between a retrieval fix and a budget fix.
      pack: {
        budget: 2400,
        capacity: 2010,
        requests: 200,
        filled: 198,
        empty: 2,
        emptiedBySize: 1,
        droppedForSize: 3,
        summary: { meanIds: 2, meanChars: 1720 },
      },
      storeItems: {
        items: [
          {
            id: 'a',
            kind: 'lesson',
            status: 'active',
            when: 'when the customer asks to cancel an order',
            statement: 'confirm which order the customer means',
            trust: 0.9,
            scope: { domain: 'retail' },
            supportTasks: 1,
            evidence: 1,
          },
        ],
        limit: 64,
        maxChars: 240,
        omitted: 0,
        truncated: 0,
      },
      distillForm: { form: 'lesson', toolInventory: ['find_user'], refused: 0 },
      // R85: the raw unit's census, carried for the same reason as every other field here — the
      // guard is only as good as the fixture, and a fixture without it would let the projection drop
      // it silently.
      rawlog: { records: 14, clipped: 0, toolBan: false },
      faithfulness: { corrections: 14, withoutEntities: 0, entities: 40, kept: 31, whole: 9 },
      // R58: the carried fixture holds the unit, because a `carried` decision is only checked
      // against the fields the fixture defines — and the guard that catches a dropped field would
      // otherwise be silent about the one this iteration added.
      distillUnit: {
        unit: 'trace',
        traces: 3,
        traced: 3,
        claims: 7,
        consolidation: {
          considered: 3,
          groups: 1,
          merged: 1,
          retained: 2,
          threshold: 0.6,
          conditionMinShared: 3,
          refusedCondition: 0,
          refusedPayload: 0,
          refusedDuplicateEvidence: 0,
          // R61: the four readings the linkage and condition changes added. The census fixture has
          // to carry them for the same reason every other carried field does.
          refusedLinkage: 0,
          supportBefore: { 1: 3 },
          supportAfter: { 1: 1, 2: 1 },
          maxSupportBefore: 1,
          maxSupportAfter: 2,
          groupDetail: [
            {
              ids: ['k1', 'k2'],
              supportTasks: 2,
              weakestPair: 0.64,
              conditionShared: 2,
              crossTask: true,
            },
          ],
          weakestPair: 0.64,
          largestGroup: 2,
          crossTaskGroups: 1,
        },
      },
      // R61: the floor sweep, carried because it is the instrument that separates "the floor was
      // too high" from "the population does not corroborate".
      consolidationSweep: {
        points: [
          {
            threshold: 0.6,
            conditionMinShared: 0,
            groups: 1,
            merged: 1,
            maxSupport: 2,
            support: { 1: 1, 2: 1 },
            crossTaskGroups: 1,
            largestGroup: 2,
            weakestPair: 0.64,
          },
        ],
        operating: {
          threshold: 0.6,
          conditionMinShared: 0,
          groups: 1,
          merged: 1,
          maxSupport: 2,
          support: { 1: 1, 2: 1 },
          crossTaskGroups: 1,
          largestGroup: 2,
          weakestPair: 0.64,
        },
        groups: [
          {
            ids: ['k1', 'k2'],
            supportTasks: 2,
            weakestPair: 0.64,
            conditionShared: 2,
            crossTask: true,
          },
        ],
      },
      // R141: the floor the recall path served at. Carried because the pack census cannot say whether a
      // short serve was the floor working or the store having nothing to serve.
      supportFloor: { total: 2, retired: 1, retained: 1, floor: 2, items: [] },
      // R60: the ceiling the dispatch ran under, carried beside the yield it explains.
      traceClaims: { ceiling: 3, declared: true },
      // R62: the population switch and the store split by it. Both are carried rather than reduced,
      // because the round's only reading is a comparison between two populations and a reader that
      // had to infer one from the other would be comparing a store with itself.
      distillScope: 'all' as const,
      // R111: what the distiller's replies contained, and whether a pre-flight preceded them. Both
      // are carried rather than reduced: the reply census is the only counter that can see a model
      // choosing silence, and a pre-flight's absence is not a failure.
      distillReplies: { calls: 15, answered: 15, empty: 0, blank: 0, unparsed: 0, chars: 2400, clientCalls: 15 },
      // R114: which writer produced the store. Carried because `stored` cannot say whose claims
      // they are — the resilient pair answers a faulting event with the rule interpreter.
      distillClient: {
        calls: 15,
        prompts: 15,
        failures: 0,
        retries: 0,
        tokens: 3000,
        promptTokens: 2400,
        cachedTokens: 0,
        completionTokens: 600,
        reasoningTokens: 0,
        timeouts: 0,
      },
      distillFaults: {
        events: 0,
        answered: 0,
        primaryClaims: 15,
        fallbackClaims: 0,
        reasons: [],
        samples: {},
      },
      distillWriter: {
        state: 'model' as const,
        asked: 15,
        faults: 0,
        primaryClaims: 15,
        fallbackClaims: 0,
        modelCoverage: 1,
        sentence: 'the model wrote 15 claim(s) from 15 of 15 event(s) (1.0000) and no event fell back',
      },
      distillModel: 'deepseek-chat',
      distillPreflight: {
        state: 'answered' as const,
        reason: 'the distiller wrote 1 claim(s) from one correction',
        candidates: 1,
        chars: 220,
      },
      provenance: {
        edited: 2,
        passed: 5,
        tasksEdited: 2,
        tasksPassed: 5,
        itemsEditedOnly: 3,
        itemsPassedOnly: 4,
        itemsMixed: 1,
        itemsUnattributed: 0,
        evidenceUnattributed: 0,
      },
      // R60: the yield rides beside the unit, and the guard forces this fixture to say so — a carried
      // field no fixture mentions is a field the projection could drop in silence.
      yieldCensus: {
        corrections: 2,
        assertions: 3,
        claims: 4,
        maxClaims: 3,
        medianClaims: 2,
        perCorrection: [
          { taskId: 'retail/0', assertions: 2, claims: 3 },
          { taskId: 'retail/1', assertions: 1, claims: 1 },
        ],
      },
      // R99: what merging by action shape would produce, priced before it was bought. Carried
      // because the store's recurrence axis cannot be populated today (§34.122), and the census is
      // the only place the number of routines the learn half contains is written down.
      merge: {
        corrections: 15,
        shapes: 9,
        mergeable: 6,
        wouldStore: 9,
        support: { max: 4, atLeastTwo: 5, atLeastThree: 3 },
        groups: [{ shape: 'get_order_details > cancel_pending_order', corrections: 4, tasks: ['retail/2', 'retail/4', 'retail/20', 'retail/35'] }],
        omitted: 0,
      },
      // R57: the planted arm's census, carried because a `carried` decision is checked against the
      // fields the fixture defines — a fixture that omitted it would let the projection drop it in
      // silence, which is the defect this guard was written for.
      plant: {
        arm: 'near',
        declared: true,
        planted: 200,
        inBand: 152,
        createdBlock: 12,
        terms: [1, 2, 5],
        coverages: [0.02, 0.05, 0.13],
        byRule: { 'near-address': 120, 'near-refund': 80 },
        digest: 'abc123abc123abcd',
      },
      // R92: the questions the packs were ranked on. Carried because a pack is a function of the store
      // *and* the query, and R91's artefact held the first while the second moved.
      queries: {
        requests: 200,
        distinct: 187,
        meanChars: 214.5,
        p50Chars: 203,
        digest: 'abcd1234abcd1234',
        askedDigest: 'abcd1234abcd1234',
        replaced: 0,
        pin: null,
        texts: [{ index: 0, text: 'cancel my reservation' }],
      },
      // R92: which benchmark generation this is. Carried because a number is comparable only to one
      // from the same release, and the release moved every retail task body between v0.2.0 and v1.0.1.
      benchmark: { version: 'v1.0.1', commit: 'f2c1ab3d4e5f60718293a4b5c6d7e8f901234567' },
      // R92: what the score was bought for. The competitor publishes this beside its own number.
      cost: { usd: 13.4857, band: 'off_peak', conversations: 160, perConversation: 0.0843 },
      injectionNote: { mode: 'standard', declared: false },
      funnel: {
        corrections: 2,
        candidates: 4,
        admitted: 2,
        stored: 2,
        servable: 2,
        refused: 0,
        failed: 0,
      },
      declaredEmptyStore: true,
      writeAdmission: { mode: 'off', rephrased: 0, suppressed: 0 },
      useObservations: [{ query: 'cancel my reservation', statements: ['cancel reservation'] }],
      useArm: 'as-is',
      widenedItems: 0,
      coverageObservations: [
        { query: 'cancel my reservation', statements: ['cancel reservation'] },
      ],
      inaction: {
        state: 'OBSERVED',
        tasks: [{ id: 'retail/5', trials: 4, inactive: 1 }],
        inactiveTrials: 1,
        totalTrials: 4,
      },
    });

  const carried = Object.entries(PROJECTION)
    .filter(([, decision]) => decision === 'carried')
    .map(([field]) => field);
  const reduced = Object.entries(PROJECTION)
    .filter(([, decision]) => decision === 'reduced')
    .map(([field]) => field);

  it('carries the abstention census, which the single-facade path computed and threw away', () => {
    // R53's fourth prediction is "a licence to disregard a rule must not become a licence to stop
    // acting", and the census is its subject. `evaluateFacade` built one per facade and the
    // single-facade path -- every dispatch since R49 unless the paired facade is switched on --
    // dropped it on the floor, so the prediction had nothing to read. R49's paired path kept its
    // copy, which is how the loss went unnoticed: one of the two callers used the field.
    const inaction = {
      state: 'OBSERVED' as const,
      tasks: [{ id: 'retail/5', trials: 4, inactive: 1 }],
      inactiveTrials: 1,
      totalTrials: 4,
    };
    const record = armRecordFromDriver(full({ inaction }));
    expect(record.inaction).toEqual(inaction);
  });

  it('carries the pack census, which is the only place a dropped record is not read as no memory', () => {
    // `recall.empty` counts both "nothing relevant" and "the relevant record did not fit the budget" as
    // one number. R88 wrote 2,000-character records into a 1,200-character pack, where the capacity is
    // 810 characters of statement, so the second state was live on that run and unreadable in its
    // artefact.
    const pack = {
      budget: 1200,
      capacity: 810,
      requests: 228,
      filled: 216,
      empty: 12,
      emptiedBySize: 12,
      droppedForSize: 47,
      summary: { meanIds: 1, meanChars: 1086 },
    };
    // Spread after `full()` rather than through it: the fixture states its own `pack`, and an override
    // passed through its argument is overwritten by the fixture's copy — the same trap that once made
    // three tests assert the fixture's value instead of the case's.
    expect(armRecordFromDriver({ ...full(), pack }).pack).toEqual(pack);
  });

  it('carries the travel budget, which reached a paid dispatch with no decision at all', () => {
    // R152 emitted `serveRotation` through a spread, `Tau2Raw` did not declare it, and `PROJECTION` — exhaustive
    // over a type that no longer described the record — stayed silent. The pair refused the arm after the run
    // (`FAIL l4-projection-complete: memory: serveRotation`), which is the guard working one dispatch too late.
    // The test holds both halves: the field the fixture states reaches the artefact, and the two fields of the
    // block survive together, because a `cap` without a `mode` cannot say which policy produced it.
    const serveRotation = {
      mode: 'fair-share' as const,
      cap: 4,
      requests: 40,
      servable: 11,
      distinct: 11,
      renders: 40,
      exhausted: ['retail/3'],
      starved: 0,
      maxRenders: 4,
    };
    const record = armRecordFromDriver({ ...full(), serveRotation });
    expect(record.serveRotation).toEqual(serveRotation);
    expect(record.serveRotation?.mode).toBe('fair-share');
    expect(record.serveRotation?.maxRenders).toBe(4);
  });

  it('writes no travel budget on an arm that declared none, because absence is the identity', () => {
    // The switch's default is "the driver excludes nothing", and every committed artefact before R152 ran with
    // it unset. A `mode: 'off'` written on every arm would be a measured statement about runs that never
    // declared a policy, and it would also be indistinguishable from a rotation arm that bound nothing -- the
    // distinction `rotationModeOf` exists to keep (`none` against `off`).
    const { serveRotation: _dropped, ...rest } = full();
    expect(armRecordFromDriver(rest as Tau2Raw)).not.toHaveProperty('serveRotation');
  });

  it('carries every field it says it carries', () => {
    const record = armRecordFromDriver(full()) as Record<string, unknown>;
    const missing = carried.filter((field) => record[field] === undefined);
    expect(missing).toEqual([]);
    // And the list is not trivially everything: the decision has two values and both are used.
    expect(reduced.length).toBeGreaterThan(0);
    expect(carried.length + reduced.length).toBe(Object.keys(full()).length);
  });

  it('names any key the table has no decision for, instead of dropping it', () => {
    // The exhaustiveness of `Tau2Raw` covers plain properties only: every conditional field enters the
    // driver's record through a spread, and TypeScript exempts spread members from the excess-property check.
    // R123's phase emitted `memory` and `turnCensus` that way, the projection dropped both, and the artefact
    // looked complete -- so the record now says which keys nobody decided about.
    const record = armRecordFromDriver({ ...full(), undeclaredCensus: { n: 1 } } as Tau2Raw);
    expect(record.unprojected).toEqual(['undeclaredCensus']);
    // Absent, not empty, when the table covers everything: a run with nothing to report must not carry a
    // field that reads as a defect.
    expect(armRecordFromDriver(full()).unprojected).toBeUndefined();
  });

  it('carries every learning field, including the two the block used to drop', () => {
    // The table above is exhaustive over the top level and the `learning` block was still hand-written
    // inside the projection, so two fields were dropped in silence: `dropped` (written since R56, which
    // is why a refused claim had no explanation in any file) and `pin` (R91's, whose absence made the
    // first replayed store read as a drawn one). `LEARNING_FIELDS` makes the next one a compile error;
    // this test holds the runtime half.
    const learning: Tau2Raw['learning'] = {
      rows: 57,
      unanswered: 0,
      edited: 15,
      distilled: 15,
      distillFailed: 0,
      candidates: 15,
      events: 15,
      dropped: { 'schema-refused': 2 },
      llmFailed: 0,
      llmFailedReasons: { MG_E_TIMEOUT: 1 },
      llmFailedSamples: { MG_E_TIMEOUT: 'read timed out' },
      pin: {
        source: 'R90 (run 43273198959)',
        failures: 15,
        tasks: 57,
        corpus: '/work/.tau2-bench/data/tau2/domains/retail/tasks.json',
      },
      // R309: the two halves of "one store, served twice" — the file a restored arm read and the
      // digest a writing arm produced. Both entered the record through spreads and were dropped by the
      // hand-written `learning` projection until these fields were declared.
      restored: {
        file: 'eval/stores/r309-retail.json',
        count: 1,
        digest: '3fbd570f55b3d6e9',
        source: { domain: 'retail', pin: 'R92', arm: 'held' },
      },
      storeDigest: '3fbd570f55b3d6e9',
      storeCount: 1,
    };
    const record = armRecordFromDriver({ ...full(), learning });
    const out = record.learning as unknown as Record<string, unknown>;
    expect(out).toEqual(learning);
    const missing = Object.keys(LEARNING_FIELDS).filter((field) => out[field] === undefined);
    expect(missing).toEqual([]);
  });

  it('omits a learning field the driver did not report, rather than inventing a value', () => {
    // Absent is not zero: an artefact written before the pin existed must not claim a store was drawn.
    const record = armRecordFromDriver({
      ...full(),
      learning: { rows: 57, unanswered: 0, edited: 15, distilled: 15, distillFailed: 0 },
    });
    const out = record.learning as unknown as Record<string, unknown>;
    expect(out['pin']).toBeUndefined();
    expect(out['dropped']).toBeUndefined();
  });

  it('carries the query census beside the store it was ranked against', () => {
    // R92. R91's artefact carried the store and not the question, so a pack that moved under a pinned
    // store had no explanation in any file and read as a nondeterministic renderer.
    const queries = {
      requests: 228,
      distinct: 228,
      meanChars: 214.5,
      p50Chars: 203,
      digest: 'abcd1234abcd1234',
      askedDigest: 'abcd1234abcd1234',
      replaced: 0,
      pin: null,
      texts: [{ index: 0, text: 'cancel my reservation' }],
    };
    expect(armRecordFromDriver({ ...full(), queries }).queries).toEqual(queries);
  });

  it('carries the benchmark release beside the number, because the number is about that release', () => {
    // R92's first dispatch died on a file that does not exist before v1.0.0, and the same release
    // boundary rewrote every retail task body. An artefact quoting `pass^4` without this cannot be
    // ranked against a published figure, and the omission reads as a compatible run.
    const benchmark = { version: 'v1.0.1', commit: 'f2c1ab3d4e5f60718293a4b5c6d7e8f901234567' };
    expect(armRecordFromDriver({ ...full(), benchmark }).benchmark).toEqual(benchmark);
  });

  it('carries the bill and the cost of one conversation, which is the number beside the score', () => {
    // T.4 of the competitive record: the competitor reports USD per conversation on the same run that
    // produced its pass^4, and this lane printed a token census and left the arithmetic to a reader.
    const cost = { usd: 13.4857, band: 'off_peak', conversations: 160, perConversation: 0.0843 };
    expect(armRecordFromDriver({ ...full(), cost }).cost).toEqual(cost);
  });

  it('omits the cost when the phase could not price itself, rather than writing a zero', () => {
    // A zero would read as "the run was free" — the same defect as an unscored attempt counted as a
    // failure, one field over. Absent reads as "not priced".
    const record = armRecordFromDriver({ ...full(), cost: undefined } as Tau2Raw);
    expect(record.cost).toBeUndefined();
  });

  it('omits the release when the checkout could not say, rather than guessing one', () => {
    const record = armRecordFromDriver({ ...full(), benchmark: undefined } as Tau2Raw);
    expect(record.benchmark).toBeUndefined();
  });

  it('omits the query census when the arm did not record one, rather than implying it was pinned', () => {
    // An artefact written before R92 cannot say whether two arms asked the same questions. The absence
    // has to read as "not recorded", because a `replaced: 0` would read as "the same queries ran".
    const record = armRecordFromDriver({
      ...full(),
      queries: undefined,
    } as Tau2Raw);
    expect(record.queries).toBeUndefined();
  });

  it('folds every field it says it folds, and does not pass it through under its own name', () => {
    // A `reduced` decision flipped without the mapping moving would leave a field both folded and
    // copied, which is how a projection starts carrying two copies of one fact. `coverage` and
    // `use` are the reduced names, and they are different keys, so the raw names must be absent.
    const record = armRecordFromDriver(full()) as Record<string, unknown>;
    const leaked = reduced.filter((field) => field in record);
    expect(leaked).toEqual([]);
  });
});

describe('the write path is recorded beside its result', () => {
  it('carries the mode and the census when the driver reported them', () => {
    const record = armRecordFromDriver(
      raw({
        writeAdmission: { mode: 'neighbours', rephrased: 3, suppressed: 5 },
      }),
    );
    // Without this field an arm that switched admission on and an arm that never
    // asked produce indistinguishable artefacts, and the delta between them is the
    // whole experiment.
    expect(record.writeAdmission).toEqual({
      mode: 'neighbours',
      rephrased: 3,
      suppressed: 5,
    });
  });

  it('reports nothing on an artefact written before the switch existed', () => {
    // Absent is not `off`: every artefact before the switch ran a store that accepted
    // every claim, but none of them measured what that accepted, and a default here
    // would publish a census for a run that never took one.
    expect(armRecordFromDriver(raw()).writeAdmission).toBeUndefined();
  });
});

describe('the coverage curve is not computed from a filtered population', () => {
  const observed = [
    { query: 'q1', statements: ['a'] },
    { query: 'q2', statements: [] },
  ];
  const ungated = [
    { query: 'q1', statements: ['a'] },
    { query: 'q2', statements: ['b'] },
    { query: 'q3', statements: [] },
  ];

  it('prices the floor against the observations it was applied to', () => {
    // The graded facade of a paired run has already passed the floor, so a curve
    // over its own observations reports the floor as free. The `use` census keeps
    // describing the graded facade; only the curve moves to the ungated one.
    const record = armRecordFromDriver(
      raw({ useObservations: observed, coverageObservations: ungated }),
    );
    expect(record.coverage?.measuredPairs).toBe(2);
    expect(record.use?.recallRequests).toBe(2);
    expect(record.use?.injectedPairs).toBe(1);
  });

  it('falls back to the graded facade when no ungated population was recorded', () => {
    const record = armRecordFromDriver(raw({ useObservations: observed }));
    expect(record.coverage?.measuredPairs).toBe(1);
    expect(record.use?.recallRequests).toBe(2);
  });
});

describe('the served census reaches the arm record', () => {
  it('carries the ids the facade rendered, so a record can be named', () => {
    // R93: `use` says how many items a pack carried and `coverage` says how much of the question
    // they reached. Neither names the record, so a store experiment could not tell a record that
    // is load-bearing from one that has never been rendered.
    const record = armRecordFromDriver(
      raw({
        useObservations: [
          { query: 'exchange a delivered item', statements: ['rule a'], ids: ['k_a'] },
          { query: 'cancel a pending order', statements: ['rule b'], ids: ['k_b'] },
          { query: 'cancel a pending order', statements: ['rule b'], ids: ['k_b'] },
        ],
      }),
    );
    expect(record.served?.requests).toBe(3);
    expect(record.served?.identified).toBe(3);
    expect(record.served?.distinct).toBe(2);
    expect(record.served?.meanPerRequest).toBe(1);
    expect(record.served?.byItem).toEqual([
      { id: 'k_a', requests: 1 },
      { id: 'k_b', requests: 2 },
    ]);
  });

  it('records an uninstrumented facade as unmeasured rather than as empty packs', () => {
    const record = armRecordFromDriver(
      raw({ useObservations: [{ query: 'q', statements: ['rule'] }] }),
    );
    expect(record.served?.requests).toBe(1);
    // The observation carries a statement and no ids: the pack was not empty, this run simply did
    // not record what was in it.
    expect(record.served?.identified).toBe(0);
    expect(record.served?.meanPerRequest).toBeNull();
  });
});

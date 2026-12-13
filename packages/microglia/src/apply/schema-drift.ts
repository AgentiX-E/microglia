/**
 * Schema drift (R258) — the replay-time interface-fingerprint gate that stops an agent from copying an experience
 * that was correct when written but wrong after a silent tool change.
 *
 * ## The negative effect this closes
 *
 * Experience Rot (Xu et al., University of Chicago / eBay, arXiv 2611.20922, 2026-11-16) runs 12,624 episodes
 * over six models and seven silent tool changes. When the interface changes silently (a field is renamed, a value
 * set is replaced, or a number's meaning is reversed) an agent that reuses its earlier successful call fails more
 * often than an agent with no experience at all: stale experience 23% versus no experience 63%, with 99.7% of
 * failed runs still reporting success. The cause is not retrieval: the agent copies the old call instead of
 * checking the live interface, and the server accepts it because unknown fields are silently ignored.
 *
 * microglia's R244-R257 criteria gate what is written, trusted, revoked, assembled and proposed, but none of them
 * asks the replay question this module asks: **does the interface fingerprint this experience was written against
 * still match the live interface, and if not, is there a verified recovery path before we hand it to the model?**
 *
 * The paper's remedies are decisive and falsifiable, and are registered here as inputs, not as imported scores:
 *  - read-back verification lifts recovery to 91%, and docs placed in the task message to 99%;
 *  - announcing the update reaches only 50% (barely above the 46% no-remedy baseline), so it is recorded but never
 *    changes the verdict;
 *  - docs placed only in the system prompt *lower* success to 29%, so that placement is a withhold signal;
 *  - the carrier matters: conversation history 47%, skill 61%, memory file 72%, retrieval 76% stale success.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * 1. `silent-rot`        — drift with no read-back and no docs-in-task: withhold (23% < 63% no-experience).
 * 2. `system-prompt-rot` — drift with docs only in the system prompt: withhold (29% < 46% baseline).
 * 3. `drift-reweighted`  — drift with a verified recovery path (read-back or docs-in-task): reweight.
 * 4. `stale-carrier`     — no drift but a rot-prone carrier below the floor: reweight.
 * 5. `current`           — fingerprint matches on a rot-resistant carrier: admit.
 *
 * All firing rungs are collected before the severity table picks the winner, so "strictest wins" does not depend
 * on check order. Ablations neutralise one signal and re-run the ladder; a changed verdict names the decisive gate.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, no network, no model, zero cost, no LLM/embedding call. Every guard refuses
 * rather than defaults: a malformed fingerprint must never silently become a current one. All quantities are
 * integers (thousandth rates, micro-unit costs), so the product and the independent Python reader compare integers.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Pre-registered rot floor: a carrier's stale-success rate at or above this is rot-resistant. */
export const ROT_FLOOR_MILLI = 500;

/** Carrier vocabulary, ordered as registered. */
export const CARRIERS = ['conversation', 'memory-file', 'retrieval', 'skill'] as const;
export type Carrier = (typeof CARRIERS)[number];

/** Stale-experience success rate per carrier, in thousandths (arXiv 2611.20922 section 6). */
export const CARRIER_ROT_MILLI: Readonly<Record<Carrier, number>> = {
  conversation: 470,
  'memory-file': 720,
  retrieval: 760,
  skill: 610,
};

/** Per-step model-call cost per carrier, in micro-units (0.53 / 0.27 / 0.20 / 0.30). */
export const CARRIER_COST_MICROS: Readonly<Record<Carrier, number>> = {
  conversation: 530,
  'memory-file': 270,
  retrieval: 200,
  skill: 300,
};

/** Where the live docs were placed for the final task. */
export const DOCS_PLACEMENTS = ['none', 'system', 'task'] as const;
export type DocsPlacement = (typeof DOCS_PLACEMENTS)[number];

/** Verdicts, in increasing strictness. */
export const SCHEMA_VERDICTS = ['admit', 'reweight', 'withhold'] as const;
export type SchemaVerdict = (typeof SCHEMA_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const SCHEMA_REASONS = ['current', 'stale-carrier', 'drift-reweighted', 'system-prompt-rot', 'silent-rot'] as const;
export type SchemaReason = (typeof SCHEMA_REASONS)[number];

/** Which signal a reason came from. */
export const SCHEMA_SIGNALS = ['none', 'carrier', 'verification', 'docs-placement', 'drift'] as const;
export type SchemaSignal = (typeof SCHEMA_SIGNALS)[number];

/** Signals a caller may ablate. */
export const SCHEMA_ABLATABLE_SIGNALS = ['drift', 'verification', 'docs-placement', 'carrier'] as const;
export type SchemaAblatableSignal = (typeof SCHEMA_ABLATABLE_SIGNALS)[number];

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<SchemaReason, number>> = {
  current: 0,
  'stale-carrier': 1,
  'drift-reweighted': 2,
  'system-prompt-rot': 3,
  'silent-rot': 4,
};

const VERDICT_OF: Readonly<Record<SchemaReason, SchemaVerdict>> = {
  current: 'admit',
  'stale-carrier': 'reweight',
  'drift-reweighted': 'reweight',
  'system-prompt-rot': 'withhold',
  'silent-rot': 'withhold',
};

const SIGNAL_OF: Readonly<Record<SchemaReason, SchemaSignal>> = {
  current: 'none',
  'stale-carrier': 'carrier',
  'drift-reweighted': 'verification',
  'system-prompt-rot': 'docs-placement',
  'silent-rot': 'drift',
};

export type LiveSchema = {
  readonly fields: readonly string[];
  readonly values: readonly string[];
};

export type ExperienceItem = {
  readonly id: string;
  readonly carrier: Carrier;
  /** Field names the call relied on when the experience was written. */
  readonly fields: readonly string[];
  /** Allowed values the call relied on when the experience was written. */
  readonly values: readonly string[];
};

export type SchemaRemedies = {
  /** An update announcement is recorded but is deliberately inert (50% ~ baseline). */
  readonly announcedUpdate: boolean;
  readonly readBack: boolean;
  readonly docsPlacement: DocsPlacement;
};

export type SchemaAblation = {
  readonly id: string;
  readonly removedSignal: SchemaAblatableSignal;
};

export type SchemaDriftInput = {
  readonly id: string;
  readonly liveSchema: LiveSchema;
  readonly experience: readonly ExperienceItem[];
  readonly remedies: SchemaRemedies;
  readonly ablations?: readonly SchemaAblation[];
};

export type SchemaAblationReading = {
  readonly id: string;
  readonly removedSignal: SchemaAblatableSignal;
  readonly beforeVerdict: SchemaVerdict;
  readonly afterVerdict: SchemaVerdict;
  readonly changed: boolean;
};

export type SchemaDrift = {
  readonly id: string;
  readonly verdict: SchemaVerdict;
  readonly reason: SchemaReason;
  readonly decidingSignal: SchemaSignal;
  readonly experienceCount: number;
  /** Number of items whose field or value fingerprint no longer matches the live interface. */
  readonly driftCount: number;
  /** Number of items carried on a carrier below the rot floor. */
  readonly staleCarrierCount: number;
  readonly hasReadBack: boolean;
  readonly docsPlacement: DocsPlacement;
  readonly announcedUpdate: boolean;
  readonly rotFloorMilli: number;
  /** Items safe to inject: a withhold keeps none, otherwise drifted items are dropped. */
  readonly keptIds: readonly string[];
  readonly ablations: readonly SchemaAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const carrierSet: ReadonlySet<string> = new Set<string>(CARRIERS);
const placementSet: ReadonlySet<string> = new Set<string>(DOCS_PLACEMENTS);
const signalSet: ReadonlySet<string> = new Set<string>(SCHEMA_ABLATABLE_SIGNALS);

/** Validate a string array with no duplicates; used for fingerprints and live keys. */
function checkTokens(value: unknown, field: string): void {
  if (!Array.isArray(value)) {
    throw new MicrogliaError('MG_E_CONFIG', `schema drift: ${field} must be an array`, { field });
  }
  const seen = new Set<string>();
  for (const token of value) {
    if (!isNonBlank(token)) {
      throw new MicrogliaError('MG_E_CONFIG', `schema drift: blank token in ${field}`, { field });
    }
    if (seen.has(token)) {
      throw new MicrogliaError('MG_E_CONFIG', `schema drift: duplicate token in ${field}`, { field });
    }
    seen.add(token);
  }
}

function checkInput(input: SchemaDriftInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: blank id', { field: 'id' });
  }
  if (!isObject(input.liveSchema)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: liveSchema must be an object', { field: 'liveSchema' });
  }
  checkTokens(input.liveSchema.fields, 'liveSchema.fields');
  checkTokens(input.liveSchema.values, 'liveSchema.values');
  if (!Array.isArray(input.experience)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: experience must be an array', { field: 'experience' });
  }
  const seen = new Set<string>();
  for (const item of input.experience) {
    if (!isObject(item)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: experience item must be an object', { field: 'experience' });
    }
    if (!isNonBlank(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: blank experience id', { field: 'experience' });
    }
    if (typeof item.carrier !== 'string' || !carrierSet.has(item.carrier)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: unknown carrier', { field: 'experience' });
    }
    checkTokens(item.fields, 'experience.fields');
    checkTokens(item.values, 'experience.values');
    if (seen.has(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: duplicate experience id', { field: 'experience' });
    }
    seen.add(item.id);
  }
  if (!isObject(input.remedies)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: remedies must be an object', { field: 'remedies' });
  }
  if (typeof input.remedies.announcedUpdate !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: announcedUpdate must be boolean', { field: 'remedies' });
  }
  if (typeof input.remedies.readBack !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: readBack must be boolean', { field: 'remedies' });
  }
  if (typeof input.remedies.docsPlacement !== 'string' || !placementSet.has(input.remedies.docsPlacement)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: unknown docs placement', { field: 'remedies' });
  }
}

function checkAblations(ablations: readonly SchemaAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'schema drift: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: ablation must be an object', { field: 'ablations' });
    }
    if (!isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: blank ablation id', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'schema drift: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Integer readings derived from the same bytes, with no floating point. */
type Readings = {
  driftCount: number;
  staleCarrierCount: number;
  driftedIds: ReadonlySet<string>;
};

function readingsOf(input: SchemaDriftInput): Readings {
  const liveFields = new Set<string>(input.liveSchema.fields);
  const liveValues = new Set<string>(input.liveSchema.values);
  const driftedIds = new Set<string>();
  let staleCarrierCount = 0;
  for (const item of input.experience) {
    const fieldDrift = item.fields.some((field) => !liveFields.has(field));
    const valueDrift = item.values.some((value) => !liveValues.has(value));
    if (fieldDrift || valueDrift) driftedIds.add(item.id);
    if (CARRIER_ROT_MILLI[item.carrier] < ROT_FLOOR_MILLI) staleCarrierCount += 1;
  }
  return { driftCount: driftedIds.size, staleCarrierCount, driftedIds };
}

/** Collect every firing rung; `neutral` cancels one signal for an ablation re-run. */
function firingReasons(
  input: SchemaDriftInput,
  r: Readings,
  neutral: SchemaAblatableSignal | undefined,
): SchemaReason[] {
  const fired: SchemaReason[] = [];
  if (neutral !== 'drift' && r.driftCount > 0) {
    const verified = neutral !== 'verification' && input.remedies.readBack;
    const placement = neutral === 'docs-placement' ? 'none' : input.remedies.docsPlacement;
    if (verified || placement === 'task') fired.push('drift-reweighted');
    else if (placement === 'system') fired.push('system-prompt-rot');
    else fired.push('silent-rot');
  }
  if (neutral !== 'carrier' && r.staleCarrierCount > 0) fired.push('stale-carrier');
  return fired;
}

function decide(
  input: SchemaDriftInput,
  r: Readings,
  neutral: SchemaAblatableSignal | undefined,
): { reason: SchemaReason } {
  let reason: SchemaReason = 'current';
  for (const fired of firingReasons(input, r, neutral)) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }
  return { reason };
}

/** A withhold keeps nothing; otherwise only drifted items are dropped (a stale carrier is reweighted, not removed). */
function keptIdsOf(verdict: SchemaVerdict, input: SchemaDriftInput, r: Readings): readonly string[] {
  if (verdict === 'withhold') return [];
  return input.experience.filter((item) => !r.driftedIds.has(item.id)).map((item) => item.id);
}

/**
 * Decide whether the retrieved experience may reach the model. Zero cost, no model, deterministic.
 *
 * The severity ladder makes the verdict a function of the strictest firing rung, and the deciding signal is
 * derived from that reason — never supplied by the caller. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped; that is the marginal contribution of that gate.
 */
export function schemaDrift(input: SchemaDriftInput): SchemaDrift {
  checkInput(input);
  checkAblations(input.ablations);

  const readings = readingsOf(input);
  const before = decide(input, readings, undefined);
  const ablations: SchemaAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = decide(input, readings, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[before.reason];
    const afterVerdict = VERDICT_OF[after.reason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  const verdict = VERDICT_OF[before.reason];
  return {
    id: input.id,
    verdict,
    reason: before.reason,
    decidingSignal: SIGNAL_OF[before.reason],
    experienceCount: input.experience.length,
    driftCount: readings.driftCount,
    staleCarrierCount: readings.staleCarrierCount,
    hasReadBack: input.remedies.readBack,
    docsPlacement: input.remedies.docsPlacement,
    announcedUpdate: input.remedies.announcedUpdate,
    rotFloorMilli: ROT_FLOOR_MILLI,
    keptIds: keptIdsOf(verdict, input, readings),
    ablations,
  };
}

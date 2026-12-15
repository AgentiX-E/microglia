/**
 * Can a usage-side gate recover the negative effect? An audit of every observable the lane holds.
 *
 * R319's full-dev cell ends at −0.20pp [−1.83, +1.43] over 1,534 questions (81 gained, 84 lost) and
 * R320 shows why the aggregate sits there: memory rewrites 58.80% of answers and a rewrite ends
 * correct 49.09% of the time, a coin flip. The operational question this module answers is whether
 * any quantity available *before* the memory-conditioned call separates a helpful rewrite from a
 * harmful one — because if one does, a gate can be built, and if none does, no threshold on what
 * the lane already observes can recover the loss.
 *
 * It reads only the committed R319 record, dispatches nothing and calls no model. Every reading is
 * arithmetic over its rows:
 *
 *  - the **oracle ceiling**: the best any per-row switch between the memory answer and the
 *    no-memory answer can add over `none` is gained / n, because the no-memory answer is already
 *    right on every lost row;
 *  - **separation**: over the flipped rows (gained labelled 1, lost labelled 0), each of eight
 *    features gets a Mann–Whitney AUC, standardised by its distribution-free null standard error,
 *    with a two-sided p-value and a Holm adjustment across the family;
 *  - **realised policy**: for each feature and orientation, a threshold is fitted on four of the
 *    five cross-fit folds to maximise `gained − lost` over the kept rows and applied to the held-out
 *    fold, where the realised delta is measured against `none` in percentage points;
 *  - **actionability**: a gate family is `actionable` only when a feature clears the Holm gate and
 *    its cross-fitted policy's realised delta clears the record's own minimum detectable effect.
 *
 * Item ids are reused across folds for different rules (5,055 item rows, 2,141 distinct ids), so
 * served rules are joined by `(fold, id)` by the command and cross-fold rule credit is keyed by the
 * rule's exact statement text. The module imports nothing from `node:` and runs identically in a
 * browser and in the command that writes the record.
 */
import { pairedWidths } from './power.js';
import { holmAdjust, normalUpper } from './signal-gate.js';

export const GATE_HEADROOM_SCHEMA = 'microglia.gate-headroom/1';

/** The features, in the order the registration fixes them. */
export const GATE_FEATURES = [
  'coverage',
  'pack-chars',
  'rule-count',
  'when-overlap',
  'statement-overlap',
  'domain-match',
  'rule-credit',
  'difficulty',
] as const;

export type GateFeature = (typeof GATE_FEATURES)[number];

/** What a rule row carries into the audit: its scope, its claim and its applicability condition. */
export type GateHeadroomRule = {
  readonly domain: string | null;
  readonly statement: string;
  readonly when: string | null;
};

/** One paired case: the pre-call state and the two outcome flags, and nothing else. */
export type GateHeadroomCase = {
  readonly id: string;
  readonly dbId: string;
  readonly fold: number;
  readonly difficulty: string;
  readonly question: string;
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
  readonly coverage: number;
  readonly packChars: number;
  readonly servedRules: readonly GateHeadroomRule[];
};

export type GateFeatureReading = {
  readonly name: GateFeature;
  readonly auc: number | null;
  readonly z: number | null;
  readonly p: number | null;
  readonly holm: number | null;
  readonly clears: boolean;
};

export type GateHeadroomThreshold = {
  readonly fold: number;
  readonly direction: 'ge' | 'le';
  readonly threshold: number;
};

export type GatePolicyReading = {
  readonly feature: GateFeature;
  readonly thresholds: readonly GateHeadroomThreshold[];
  readonly kept: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaPp: number;
  readonly shareOfCeiling: number;
};

export type GateHeadroomReport = {
  readonly schema: typeof GATE_HEADROOM_SCHEMA;
  readonly n: number;
  readonly classes: {
    readonly stableCorrect: number;
    readonly stableWrong: number;
    readonly gained: number;
    readonly lost: number;
  };
  readonly accuracy: {
    readonly none: number;
    readonly memory: number;
    readonly deltaPp: number;
  };
  readonly ceiling: {
    readonly gained: number;
    readonly oracleAccuracy: number;
    readonly oracleDeltaPp: number;
  };
  readonly flipped: {
    readonly n: number;
    readonly gained: number;
    readonly lost: number;
  };
  readonly mdePp: number;
  readonly nullSe: number | null;
  readonly features: readonly GateFeatureReading[];
  readonly policies: readonly GatePolicyReading[];
  readonly verdict: 'actionable' | 'no-gate';
  readonly actionable: readonly GateFeature[];
};

const DIFFICULTY: Readonly<Record<string, number>> = { simple: 0, moderate: 1, challenging: 2 };

function round4(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? 0 : rounded;
}

function round6(value: number): number {
  const rounded = Math.round(value * 1000000) / 1000000;
  return rounded === 0 ? 0 : rounded;
}

function tokens(text: string): ReadonlySet<string> {
  const matches = text.toLowerCase().match(/[a-z0-9_]+/g);
  return new Set(matches ?? []);
}

function ratio(words: ReadonlySet<string>, target: ReadonlySet<string>): number {
  if (target.size === 0) return 0;
  let shared = 0;
  for (const word of target) if (words.has(word)) shared += 1;
  return shared / target.size;
}

function classOf(row: GateHeadroomCase): 'stableCorrect' | 'stableWrong' | 'gained' | 'lost' {
  if (row.correct && row.withoutMemoryCorrect) return 'stableCorrect';
  if (row.correct) return 'gained';
  if (row.withoutMemoryCorrect) return 'lost';
  return 'stableWrong';
}

function deltaOf(row: GateHeadroomCase): number {
  const outcome = classOf(row);
  if (outcome === 'gained') return 1;
  if (outcome === 'lost') return -1;
  return 0;
}

/**
 * Mann–Whitney AUC over two score lists with ties counted as half. Returns null when either side
 * is empty: an AUC over nothing is absent, not one half.
 */
export function aucOf(positive: readonly number[], negative: readonly number[]): number | null {
  if (positive.length === 0 || negative.length === 0) return null;
  const combined = [...positive.map((value) => ({ value, label: 1 })), ...negative.map((value) => ({ value, label: 0 }))].sort(
    (left, right) => left.value - right.value,
  );
  let rankSum = 0;
  let at = 0;
  while (at < combined.length) {
    const first = combined[at] as { value: number; label: number };
    let end = at;
    while (end < combined.length && (combined[end] as { value: number }).value === first.value) end += 1;
    const averageRank = (at + end + 1) / 2;
    for (let k = at; k < end; k += 1) {
      if ((combined[k] as { value: number; label: number }).label === 1) rankSum += averageRank;
    }
    at = end;
  }
  const n1 = positive.length;
  const n0 = negative.length;
  return (rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

/** The distribution-free null standard error of an AUC with n1 positives and n0 negatives. */
export function nullAucSe(n1: number, n0: number): number | null {
  if (n1 === 0 || n0 === 0) return null;
  return Math.sqrt((n1 + n0 + 1) / (12 * n1 * n0));
}

/** One fitted threshold and the training-fold score that selected it. */
export type ThresholdCandidate = { readonly direction: 'ge' | 'le'; readonly threshold: number; readonly score: number };

function better(candidate: ThresholdCandidate, incumbent: ThresholdCandidate): boolean {
  if (candidate.score !== incumbent.score) return candidate.score > incumbent.score;
  if (candidate.direction !== incumbent.direction) return candidate.direction === 'ge';
  return candidate.threshold < incumbent.threshold;
}

/** Fit one feature's threshold on the training rows: maximise kept gained minus kept lost. */
export function fitThreshold(train: readonly { readonly value: number; readonly delta: number }[]): ThresholdCandidate {
  if (train.length === 0) throw new Error('a policy cannot be fitted on an empty training set');
  const groups = new Map<number, number>();
  for (const row of train) groups.set(row.value, (groups.get(row.value) ?? 0) + row.delta);
  const values = [...groups.keys()].sort((left, right) => left - right);
  const geScores = new Map<number, number>();
  const leScores = new Map<number, number>();
  let running = 0;
  for (const value of [...values].reverse()) {
    running += groups.get(value) as number;
    geScores.set(value, running);
  }
  running = 0;
  for (const value of values) {
    running += groups.get(value) as number;
    leScores.set(value, running);
  }
  let best: ThresholdCandidate | null = null;
  for (const direction of ['ge', 'le'] as const) {
    const scores = direction === 'ge' ? geScores : leScores;
    for (const value of values) {
      const candidate: ThresholdCandidate = { direction, threshold: value, score: scores.get(value) as number };
      if (best === null || better(candidate, best)) best = candidate;
    }
  }
  return best as ThresholdCandidate;
}

function featureValues(cases: readonly GateHeadroomCase[]): readonly Record<GateFeature, number>[] {
  // Cross-fold rule credit: per rule statement and fold, count served, helped and hurt rows.
  const stats = new Map<string, Map<number, { helped: number; hurt: number; served: number }>>();
  for (const row of cases) {
    const outcome = classOf(row);
    for (const rule of row.servedRules) {
      const statement = rule.statement.trim();
      let byFold = stats.get(statement);
      if (byFold === undefined) {
        byFold = new Map();
        stats.set(statement, byFold);
      }
      let cell = byFold.get(row.fold);
      if (cell === undefined) {
        cell = { helped: 0, hurt: 0, served: 0 };
        byFold.set(row.fold, cell);
      }
      cell.served += 1;
      if (outcome === 'gained') cell.helped += 1;
      else if (outcome === 'lost') cell.hurt += 1;
    }
  }
  const credit = (statement: string, fold: number): number => {
    const byFold = stats.get(statement) as Map<number, { helped: number; hurt: number; served: number }>;
    let helped = 0;
    let hurt = 0;
    let served = 0;
    for (const [other, cell] of byFold) {
      if (other === fold) continue;
      helped += cell.helped;
      hurt += cell.hurt;
      served += cell.served;
    }
    return (helped - hurt) / (served + 1);
  };

  return cases.map((row) => {
    const question = tokens(row.question);
    let whenOverlap = 0;
    let statementOverlap = 0;
    let domainMatch = 0;
    let bestCredit: number | null = null;
    for (const rule of row.servedRules) {
      if (rule.when !== null) whenOverlap = Math.max(whenOverlap, ratio(question, tokens(rule.when)));
      statementOverlap = Math.max(statementOverlap, ratio(question, tokens(rule.statement)));
      if (rule.domain === row.dbId) domainMatch = 1;
      const value = credit(rule.statement.trim(), row.fold);
      bestCredit = bestCredit === null ? value : Math.max(bestCredit, value);
    }
    const difficulty = DIFFICULTY[row.difficulty];
    if (difficulty === undefined) throw new Error(`case '${row.id}' carries unknown difficulty '${row.difficulty}'`);
    return {
      coverage: row.coverage,
      'pack-chars': row.packChars,
      'rule-count': row.servedRules.length,
      'when-overlap': whenOverlap,
      'statement-overlap': statementOverlap,
      'domain-match': domainMatch,
      'rule-credit': bestCredit === null ? 0 : bestCredit,
      difficulty,
    };
  });
}

/**
 * Recompute the audit. Refuses an empty record, a coverage or pack length outside its range, a
 * non-integer fold and an unknown difficulty label: each would let the arithmetic describe a
 * sample that cannot exist.
 */
export function gateHeadroomOf(cases: readonly GateHeadroomCase[]): GateHeadroomReport {
  if (cases.length === 0) throw new Error('gate headroom needs at least one case');
  const classes = { stableCorrect: 0, stableWrong: 0, gained: 0, lost: 0 };
  for (const [index, row] of cases.entries()) {
    if (!Number.isFinite(row.coverage) || row.coverage < 0 || row.coverage > 1) {
      throw new Error(`case ${String(index)} carries a coverage outside [0, 1]`);
    }
    if (!Number.isFinite(row.packChars) || row.packChars < 0) {
      throw new Error(`case ${String(index)} carries a negative pack length`);
    }
    if (!Number.isInteger(row.fold)) throw new Error(`case ${String(index)} carries a non-integer fold`);
    classes[classOf(row)] += 1;
  }
  const n = cases.length;
  const values = featureValues(cases);
  const gainedRows = cases.filter((row) => classOf(row) === 'gained');
  const lostRows = cases.filter((row) => classOf(row) === 'lost');
  const flipped = { n: gainedRows.length + lostRows.length, gained: gainedRows.length, lost: lostRows.length };

  const none = cases.filter((row) => row.withoutMemoryCorrect).length / n;
  const memory = cases.filter((row) => row.correct).length / n;
  const oracleAccuracy = cases.filter((row) => row.correct || row.withoutMemoryCorrect).length / n;
  const oracleDeltaPp = round4((oracleAccuracy - none) * 100);
  const widths = pairedWidths(classes.gained, classes.lost, n) as NonNullable<ReturnType<typeof pairedWidths>>;
  const mdePp = round4(widths.minDetectablePp);

  const se = nullAucSe(flipped.gained, flipped.lost);
  const gainedIndex = cases.map((row, at) => ({ row, at })).filter((entry) => classOf(entry.row) === 'gained');
  const lostIndex = cases.map((row, at) => ({ row, at })).filter((entry) => classOf(entry.row) === 'lost');
  const raw = GATE_FEATURES.map((name) => {
    const auc = aucOf(
      gainedIndex.map((entry) => values[entry.at]?.[name] as number),
      lostIndex.map((entry) => values[entry.at]?.[name] as number),
    );
    if (auc === null || se === null) return { name, auc: null, z: null, p: null };
    const z = (auc - 0.5) / se;
    const p = Math.min(1, 2 * normalUpper(Math.abs(z)));
    return { name, auc: round6(auc), z: round6(z), p: round6(p) };
  });
  const adjusted = holmAdjust(raw.map((entry) => entry.p ?? 1));
  const features: GateFeatureReading[] = raw.map((entry, at) => {
    const holm = adjusted[at] as number;
    return {
      name: entry.name,
      auc: entry.auc,
      z: entry.z,
      p: entry.p,
      holm: entry.p === null ? null : round6(holm),
      clears: entry.p !== null && holm < 0.05,
    };
  });

  const folds = [...new Set(cases.map((row) => row.fold))].sort((left, right) => left - right);
  const policies: GatePolicyReading[] = GATE_FEATURES.map((name) => {
    const thresholds: GateHeadroomThreshold[] = [];
    let kept = 0;
    let gained = 0;
    let lost = 0;
    let delta = 0;
    for (const heldOut of folds) {
      const train = cases
        .map((row, at) => ({ row, at }))
        .filter((entry) => entry.row.fold !== heldOut)
        .map((entry) => ({ value: values[entry.at]?.[name] as number, delta: deltaOf(entry.row) }));
      const fitted = fitThreshold(train);
      thresholds.push({ fold: heldOut, direction: fitted.direction, threshold: round6(fitted.threshold) });
      for (const [at, row] of cases.entries()) {
        if (row.fold !== heldOut) continue;
        const value = values[at]?.[name] as number;
        const keep = fitted.direction === 'ge' ? value >= fitted.threshold : value <= fitted.threshold;
        if (!keep) continue;
        kept += 1;
        const outcome = classOf(row);
        if (outcome === 'gained') {
          gained += 1;
          delta += 1;
        } else if (outcome === 'lost') {
          lost += 1;
          delta -= 1;
        }
      }
    }
    const deltaPp = round4((delta / n) * 100);
    const shareOfCeiling = oracleDeltaPp === 0 ? 0 : round4(deltaPp / oracleDeltaPp);
    return { feature: name, thresholds, kept, gained, lost, deltaPp, shareOfCeiling };
  });

  const actionable = features
    .filter((feature) => {
      if (!feature.clears) return false;
      const policy = policies.find((entry) => entry.feature === feature.name);
      return policy !== undefined && policy.deltaPp >= mdePp;
    })
    .map((feature) => feature.name);

  return {
    schema: GATE_HEADROOM_SCHEMA,
    n,
    classes,
    accuracy: {
      none: round4(none),
      memory: round4(memory),
      deltaPp: round4((memory - none) * 100),
    },
    ceiling: {
      gained: classes.gained,
      oracleAccuracy: round4(oracleAccuracy),
      oracleDeltaPp,
    },
    flipped,
    mdePp,
    nullSe: se === null ? null : round6(se),
    features,
    policies,
    verdict: actionable.length === 0 ? 'no-gate' : 'actionable',
    actionable,
  };
}

function signed(value: number, digits: number): string {
  const fixed = Math.abs(value).toFixed(digits);
  return `${value < 0 ? '-' : '+'}${fixed}`;
}

/** The lines the command prints: overall, one per feature, one per policy, and the verdict. */
export function gateHeadroomLines(report: GateHeadroomReport): readonly string[] {
  const lines: string[] = [
    `[gate-headroom] n=${String(report.n)} ceiling=${signed(report.ceiling.oracleDeltaPp, 2)}pp ` +
      `none=${report.accuracy.none.toFixed(4)} memory=${report.accuracy.memory.toFixed(4)} ` +
      `delta=${signed(report.accuracy.deltaPp, 2)}pp mde=${report.mdePp.toFixed(2)}pp`,
  ];
  for (const feature of report.features) {
    if (feature.auc === null) {
      lines.push(`[gate-headroom] feature ${feature.name} auc=n/a clears=false`);
      continue;
    }
    lines.push(
      `[gate-headroom] feature ${feature.name} auc=${feature.auc.toFixed(4)} z=${signed(feature.z as number, 2)} ` +
        `p=${(feature.p as number).toFixed(4)} holm=${(feature.holm as number).toFixed(4)} ` +
        `clears=${String(feature.clears)}`,
    );
  }
  for (const policy of report.policies) {
    lines.push(
      `[gate-headroom] policy ${policy.feature} kept=${String(policy.kept)} gained=${String(policy.gained)} ` +
        `lost=${String(policy.lost)} delta=${signed(policy.deltaPp, 2)}pp share=${policy.shareOfCeiling.toFixed(4)}`,
    );
  }
  lines.push(
    `[gate-headroom] verdict ${report.verdict} actionable=${String(report.actionable.length)}` +
      (report.actionable.length === 0 ? '' : ` features=${report.actionable.join(',')}`),
  );
  return lines;
}

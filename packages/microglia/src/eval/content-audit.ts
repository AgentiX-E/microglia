/**
 * Does the memory's content name the schema the question needs? A content-grounding audit.
 *
 * R320 left the harm at semantic rewriting with coin-flip precision; R321 showed that no
 * usage-side observable separates a rewrite that ends correct from one that ends wrong. The
 * operator's remaining hypothesis is about **what is stored**: the served rules are about the
 * wrong schema objects. This module answers that directly on the committed R319 record, with no
 * model call and no dispatch.
 *
 * Two families are computed for every paired case:
 *
 *  - **eight deployable features** read only the served rules and text the lane has before the
 *    call (whether a rule names a database table, whether it names a table the question names,
 *    whether it names an off-question table, the share of rules naming a question table, whether
 *    it is prescriptive, whether it carries a SQL term, its mean statement length, and the
 *    share of rules carrying a `when`). They get the same separation test and the same
 *    cross-fitted threshold policies as R321, and only they can make a gate `actionable`;
 *  - **four oracle diagnostics** read the gold query's tables, columns and literals. They say
 *    whether the content is about the right schema objects but cannot be computed before an
 *    answer exists, so they are reported as diagnostics and never as a gate.
 *
 * Names are compared token-wise: both prose and schema identifiers are lower-cased and split on
 * `[a-z0-9_]+`, and a schema name is mentioned when its token sequence appears contiguously in
 * the rule text. The database table vocabulary is the set of names in `FROM`/`JOIN` position
 * across the gold SQL of the cases on that database — schema knowledge, not an outcome field.
 * The module imports nothing from `node:` and runs identically in a browser and in the command
 * that writes the record.
 */
import { sqlShapeOf } from '@agentix-e/microglia/sql';
import { signTestP } from './ceiling.js';
import { aucOf, fitThreshold, nullAucSe, type ThresholdCandidate } from './gate-headroom.js';
import { pairedVerdict, type PairedVerdictState } from './paired-verdict.js';
import { pairedWidths } from './power.js';
import { holmAdjust, normalUpper } from './signal-gate.js';

export const CONTENT_AUDIT_SCHEMA = 'microglia.content-audit/1';

/** The deployable content features, in the order the registration fixes them. */
export const CONTENT_FEATURES = [
  'named-db-table',
  'named-question-table',
  'named-off-question-table',
  'asked-table-share',
  'prescriptive',
  'sql-term',
  'rule-chars',
  'when-present',
] as const;

export type ContentFeature = (typeof CONTENT_FEATURES)[number];

/** The oracle diagnostics: they read the gold query and are never gate-eligible. */
export const ORACLE_FEATURES = [
  'gold-table-hit',
  'gold-column-hit',
  'gold-literal-hit',
  'grounded-share',
] as const;

export type OracleFeature = (typeof ORACLE_FEATURES)[number];

/** One served rule's text, which is the memory content this audit reads. */
export type ContentAuditRule = {
  readonly statement: string;
  readonly when: string | null;
};

/** One paired case: the question side, the memory side and the two outcome flags. */
export type ContentAuditCase = {
  readonly id: string;
  readonly dbId: string;
  readonly fold: number;
  readonly question: string;
  readonly evidence: string;
  readonly goldSql: string;
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
  readonly rules: readonly ContentAuditRule[];
};

export type ContentFeatureReading = {
  readonly name: ContentFeature;
  readonly auc: number | null;
  readonly z: number | null;
  readonly p: number | null;
  readonly holm: number | null;
  readonly clears: boolean;
};

export type ContentOracleReading = {
  readonly name: OracleFeature;
  readonly auc: number | null;
  readonly z: number | null;
  readonly p: number | null;
  readonly holm: number | null;
};

export type ContentThreshold = {
  readonly fold: number;
  readonly direction: 'ge' | 'le';
  readonly threshold: number;
};

export type ContentPolicyReading = {
  readonly feature: ContentFeature;
  readonly thresholds: readonly ContentThreshold[];
  readonly kept: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaPp: number;
  readonly shareOfCeiling: number;
};

export type ContentCellReading = {
  readonly n: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaPp: number | null;
  readonly ciLowPp: number | null;
  readonly ciHighPp: number | null;
  readonly mdePp: number | null;
  readonly p: number | null;
  readonly verdict: PairedVerdictState | null;
};

export type ContentStratumName = 'gold-table-hit' | 'named-db-table' | 'prescriptive';

export type ContentStratumReading = {
  readonly name: ContentStratumName;
  readonly value: 'yes' | 'no';
  readonly cell: ContentCellReading;
};

export type ContentAuditReport = {
  readonly schema: typeof CONTENT_AUDIT_SCHEMA;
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
  readonly features: readonly ContentFeatureReading[];
  readonly oracle: readonly ContentOracleReading[];
  readonly policies: readonly ContentPolicyReading[];
  readonly strata: readonly ContentStratumReading[];
  readonly verdict: 'actionable' | 'no-gate';
  readonly actionable: readonly ContentFeature[];
};

const PRESCRIPTIVE = /\b(?:must|always|never|avoid|should|ensure|make sure|do not|don't|only)\b/;
const SQL_TERM = /\b(?:join|group|order|limit|distinct|having|union|case|subquery|aggregate|count|sum|avg)\b/;

type ContentClass = 'stableCorrect' | 'stableWrong' | 'gained' | 'lost';

function round4(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? 0 : rounded;
}

function round6(value: number): number {
  const rounded = Math.round(value * 1000000) / 1000000;
  return rounded === 0 ? 0 : rounded;
}

/** Lower-cased tokens of prose or of a schema identifier, split the same way on both sides. */
export function wordTokens(text: string): readonly string[] {
  return text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
}

/** Whether a name's token sequence appears contiguously in a token sequence. */
export function mentionsPhrase(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  const first = needle[0] as string;
  for (let at = 0; at + needle.length <= haystack.length; at += 1) {
    if (haystack[at] !== first) continue;
    let matched = true;
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[at + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

function classOf(row: ContentAuditCase): ContentClass {
  if (row.correct && row.withoutMemoryCorrect) return 'stableCorrect';
  if (row.correct) return 'gained';
  if (row.withoutMemoryCorrect) return 'lost';
  return 'stableWrong';
}

function deltaOf(row: ContentAuditCase): number {
  const outcome = classOf(row);
  if (outcome === 'gained') return 1;
  if (outcome === 'lost') return -1;
  return 0;
}

function verdictOf(deltaPp: number, p: number, n: number, mdePp: number, ciHighPp: number): PairedVerdictState {
  return pairedVerdict({ deltaPp, p, paired: n, servedPacks: n, detectablePp: mdePp, ciHighPp }).state;
}

function cellOf(rows: readonly ContentAuditCase[]): ContentCellReading {
  const n = rows.length;
  let gained = 0;
  let lost = 0;
  for (const row of rows) {
    const outcome = classOf(row);
    if (outcome === 'gained') gained += 1;
    else if (outcome === 'lost') lost += 1;
  }
  if (n === 0) {
    return { n: 0, gained: 0, lost: 0, deltaPp: null, ciLowPp: null, ciHighPp: null, mdePp: null, p: null, verdict: null };
  }
  const widths = pairedWidths(gained, lost, n) as NonNullable<ReturnType<typeof pairedWidths>>;
  const p = signTestP(gained, gained + lost);
  const ciHighPp = widths.deltaPp + widths.halfWidthPp;
  return {
    n,
    gained,
    lost,
    deltaPp: round4(widths.deltaPp),
    ciLowPp: round4(widths.deltaPp - widths.halfWidthPp),
    ciHighPp: round4(ciHighPp),
    mdePp: round4(widths.minDetectablePp),
    p: round6(p),
    verdict: verdictOf(widths.deltaPp, p, n, widths.minDetectablePp, ciHighPp),
  };
}

type NamedTokens = { readonly tokens: readonly string[] };

function namesOf(values: readonly string[]): readonly NamedTokens[] {
  const names: NamedTokens[] = [];
  for (const value of values) {
    const tokens = wordTokens(value);
    if (tokens.length > 0) names.push({ tokens });
  }
  return names;
}

function anyMentioned(textTokens: readonly string[], names: readonly NamedTokens[]): boolean {
  for (const name of names) if (mentionsPhrase(textTokens, name.tokens)) return true;
  return false;
}

function databaseVocabulary(cases: readonly ContentAuditCase[]): Map<string, readonly NamedTokens[]> {
  const names = new Map<string, Set<string>>();
  for (const row of cases) {
    const shape = sqlShapeOf(row.goldSql);
    let tables = names.get(row.dbId);
    if (tables === undefined) {
      tables = new Set();
      names.set(row.dbId, tables);
    }
    for (const table of shape.tables) tables.add(table);
  }
  const vocabulary = new Map<string, readonly NamedTokens[]>();
  for (const [dbId, tables] of names) vocabulary.set(dbId, namesOf([...tables]));
  return vocabulary;
}

type FeatureValues = {
  readonly content: Record<ContentFeature, number>;
  readonly oracle: Record<OracleFeature, number>;
};

function valuesOf(row: ContentAuditCase, vocabulary: ReadonlyMap<string, readonly NamedTokens[]>): FeatureValues {
  const ruleTokens = row.rules.map((rule) => wordTokens(`${rule.statement}\n${rule.when ?? ''}`));
  const questionTokens = wordTokens(`${row.question}\n${row.evidence}`);
  // Every case contributed its database to the vocabulary, so the lookup cannot be absent.
  const dbTables = vocabulary.get(row.dbId) as readonly NamedTokens[];
  const questionTables = dbTables.filter((table) => mentionsPhrase(questionTokens, table.tokens));
  const offQuestionTables = dbTables.filter((table) => !mentionsPhrase(questionTokens, table.tokens));

  const shape = sqlShapeOf(row.goldSql);
  const goldTables = namesOf(shape.tables);
  const goldColumns = namesOf(shape.columns);
  const goldLiterals = namesOf(shape.literals);

  let namedDb = 0;
  let namedQuestion = 0;
  let namedOffQuestion = 0;
  let askedShareSum = 0;
  let prescriptive = 0;
  let sqlTerm = 0;
  let statementChars = 0;
  let whenPresent = 0;
  let goldTableHit = 0;
  let goldColumnHit = 0;
  let goldLiteralHit = 0;
  let grounded = 0;

  row.rules.forEach((rule, at) => {
    const tokens = ruleTokens[at] as readonly string[];
    const text = `${rule.statement}\n${rule.when ?? ''}`;
    const namesDb = anyMentioned(tokens, dbTables);
    const namesQuestion = anyMentioned(tokens, questionTables);
    const namesOffQuestion = anyMentioned(tokens, offQuestionTables);
    const mentionsGoldTable = anyMentioned(tokens, goldTables);
    const mentionsGoldColumn = anyMentioned(tokens, goldColumns);
    const mentionsGoldLiteral = anyMentioned(tokens, goldLiterals);
    if (namesDb) namedDb = 1;
    if (namesQuestion) {
      namedQuestion = 1;
      askedShareSum += 1;
    }
    if (namesOffQuestion) namedOffQuestion = 1;
    if (PRESCRIPTIVE.test(text)) prescriptive = 1;
    if (SQL_TERM.test(text)) sqlTerm = 1;
    statementChars += rule.statement.length;
    if ((rule.when ?? '').trim() !== '') whenPresent += 1;
    if (mentionsGoldTable) goldTableHit = 1;
    if (mentionsGoldColumn) goldColumnHit = 1;
    if (mentionsGoldLiteral) goldLiteralHit = 1;
    if (mentionsGoldTable || mentionsGoldColumn || mentionsGoldLiteral) grounded += 1;
  });

  const count = row.rules.length;
  return {
    content: {
      'named-db-table': namedDb,
      'named-question-table': namedQuestion,
      'named-off-question-table': namedOffQuestion,
      'asked-table-share': count === 0 ? 0 : askedShareSum / count,
      prescriptive,
      'sql-term': sqlTerm,
      'rule-chars': count === 0 ? 0 : statementChars / count,
      'when-present': count === 0 ? 0 : whenPresent / count,
    },
    oracle: {
      'gold-table-hit': goldTableHit,
      'gold-column-hit': goldColumnHit,
      'gold-literal-hit': goldLiteralHit,
      'grounded-share': count === 0 ? 0 : grounded / count,
    },
  };
}

type RawReading<Name extends string> = {
  readonly name: Name;
  readonly auc: number | null;
  readonly z: number | null;
  readonly p: number | null;
};

function readingsOf<Name extends string>(
  names: readonly Name[],
  values: readonly Record<Name, number>[],
  gainedAt: readonly number[],
  lostAt: readonly number[],
  se: number | null,
): readonly RawReading<Name>[] {
  return names.map((name) => {
    const auc = aucOf(
      gainedAt.map((at) => values[at]?.[name] as number),
      lostAt.map((at) => values[at]?.[name] as number),
    );
    if (auc === null || se === null) return { name, auc: null, z: null, p: null };
    const z = (auc - 0.5) / se;
    const p = Math.min(1, 2 * normalUpper(Math.abs(z)));
    return { name, auc: round6(auc), z: round6(z), p: round6(p) };
  });
}

/**
 * Recompute the audit. Refuses an empty record, a non-integer fold, an empty database id, an
 * empty gold statement and a duplicate case id: each would let the arithmetic describe a sample
 * that cannot exist.
 */
export function contentAuditOf(cases: readonly ContentAuditCase[]): ContentAuditReport {
  if (cases.length === 0) throw new Error('content audit needs at least one case');
  const classes = { stableCorrect: 0, stableWrong: 0, gained: 0, lost: 0 };
  const seen = new Set<string>();
  for (const [index, row] of cases.entries()) {
    if (!Number.isInteger(row.fold)) throw new Error(`case ${String(index)} carries a non-integer fold`);
    if (row.id.trim() === '') throw new Error(`case ${String(index)} carries an empty id`);
    if (seen.has(row.id)) throw new Error(`case '${row.id}' appears twice`);
    seen.add(row.id);
    if (row.dbId.trim() === '') throw new Error(`case '${row.id}' carries no database id`);
    if (row.goldSql.trim() === '') throw new Error(`case '${row.id}' carries no gold SQL`);
    classes[classOf(row)] += 1;
  }
  const n = cases.length;
  const vocabulary = databaseVocabulary(cases);
  const values = cases.map((row) => valuesOf(row, vocabulary));
  const contentValues = values.map((entry) => entry.content);
  const oracleValues = values.map((entry) => entry.oracle);
  const gainedAt = [...cases.keys()].filter((at) => classOf(cases[at] as ContentAuditCase) === 'gained');
  const lostAt = [...cases.keys()].filter((at) => classOf(cases[at] as ContentAuditCase) === 'lost');
  const flipped = { n: gainedAt.length + lostAt.length, gained: gainedAt.length, lost: lostAt.length };

  const none = cases.filter((row) => row.withoutMemoryCorrect).length / n;
  const memory = cases.filter((row) => row.correct).length / n;
  const oracleAccuracy = cases.filter((row) => row.correct || row.withoutMemoryCorrect).length / n;
  const oracleDeltaPp = round4((oracleAccuracy - none) * 100);
  const widths = pairedWidths(classes.gained, classes.lost, n) as NonNullable<ReturnType<typeof pairedWidths>>;
  const mdePp = round4(widths.minDetectablePp);
  const se = nullAucSe(flipped.gained, flipped.lost);

  const rawContent = readingsOf(CONTENT_FEATURES, contentValues, gainedAt, lostAt, se);
  const adjustedContent = holmAdjust(rawContent.map((entry) => entry.p ?? 1));
  const features: ContentFeatureReading[] = rawContent.map((entry, at) => {
    const holm = adjustedContent[at] as number;
    return {
      name: entry.name,
      auc: entry.auc,
      z: entry.z,
      p: entry.p,
      holm: entry.p === null ? null : round6(holm),
      clears: entry.p !== null && holm < 0.05,
    };
  });

  const rawOracle = readingsOf(ORACLE_FEATURES, oracleValues, gainedAt, lostAt, se);
  const adjustedOracle = holmAdjust(rawOracle.map((entry) => entry.p ?? 1));
  const oracle: ContentOracleReading[] = rawOracle.map((entry, at) => ({
    name: entry.name,
    auc: entry.auc,
    z: entry.z,
    p: entry.p,
    holm: entry.p === null ? null : round6(adjustedOracle[at] as number),
  }));

  const folds = [...new Set(cases.map((row) => row.fold))].sort((left, right) => left - right);
  const policies: ContentPolicyReading[] = CONTENT_FEATURES.map((name) => {
    const thresholds: ContentThreshold[] = [];
    let kept = 0;
    let gained = 0;
    let lost = 0;
    let delta = 0;
    for (const heldOut of folds) {
      const train = cases
        .map((row, at) => ({ row, at }))
        .filter((entry) => entry.row.fold !== heldOut)
        .map((entry) => ({ value: contentValues[entry.at]?.[name] as number, delta: deltaOf(entry.row) }));
      const fitted: ThresholdCandidate = fitThreshold(train);
      thresholds.push({ fold: heldOut, direction: fitted.direction, threshold: round6(fitted.threshold) });
      for (const [at, row] of cases.entries()) {
        if (row.fold !== heldOut) continue;
        const value = contentValues[at]?.[name] as number;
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

  const strata = (
    [
      ['gold-table-hit', oracleValues.map((entry) => entry['gold-table-hit'])],
      ['named-db-table', contentValues.map((entry) => entry['named-db-table'])],
      ['prescriptive', contentValues.map((entry) => entry['prescriptive'])],
    ] as const
  ).flatMap(([name, flags]) =>
    (['yes', 'no'] as const).map((value) => ({
      name,
      value,
      cell: cellOf(
        cases.filter((_row, at) => ((flags[at] as number) >= 1) === (value === 'yes')),
      ),
    })),
  );

  return {
    schema: CONTENT_AUDIT_SCHEMA,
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
    oracle,
    policies,
    strata,
    verdict: actionable.length === 0 ? 'no-gate' : 'actionable',
    actionable,
  };
}

function signed(value: number, digits: number): string {
  const fixed = Math.abs(value).toFixed(digits);
  return `${value < 0 ? '-' : '+'}${fixed}`;
}

/** The lines the command prints: overall, deployable features, oracle diagnostics, policies, strata, verdict. */
export function contentAuditLines(report: ContentAuditReport): readonly string[] {
  const lines: string[] = [
    `[content-audit] n=${String(report.n)} ceiling=${signed(report.ceiling.oracleDeltaPp, 2)}pp ` +
      `none=${report.accuracy.none.toFixed(4)} memory=${report.accuracy.memory.toFixed(4)} ` +
      `delta=${signed(report.accuracy.deltaPp, 2)}pp mde=${report.mdePp.toFixed(2)}pp`,
  ];
  for (const feature of report.features) {
    if (feature.auc === null) {
      lines.push(`[content-audit] feature ${feature.name} auc=n/a clears=false`);
      continue;
    }
    lines.push(
      `[content-audit] feature ${feature.name} auc=${feature.auc.toFixed(4)} z=${signed(feature.z as number, 2)} ` +
        `p=${(feature.p as number).toFixed(4)} holm=${(feature.holm as number).toFixed(4)} ` +
        `clears=${String(feature.clears)}`,
    );
  }
  for (const reading of report.oracle) {
    if (reading.auc === null) {
      lines.push(`[content-audit] oracle ${reading.name} auc=n/a`);
      continue;
    }
    lines.push(
      `[content-audit] oracle ${reading.name} auc=${reading.auc.toFixed(4)} z=${signed(reading.z as number, 2)} ` +
        `p=${(reading.p as number).toFixed(4)} holm=${(reading.holm as number).toFixed(4)}`,
    );
  }
  for (const policy of report.policies) {
    lines.push(
      `[content-audit] policy ${policy.feature} kept=${String(policy.kept)} gained=${String(policy.gained)} ` +
        `lost=${String(policy.lost)} delta=${signed(policy.deltaPp, 2)}pp share=${policy.shareOfCeiling.toFixed(4)}`,
    );
  }
  for (const stratum of report.strata) {
    const cell = stratum.cell;
    const delta = cell.deltaPp === null ? 'n/a' : `${signed(cell.deltaPp, 2)}pp`;
    lines.push(
      `[content-audit] stratum ${stratum.name}=${stratum.value} n=${String(cell.n)} gained=${String(cell.gained)} ` +
        `lost=${String(cell.lost)} delta=${delta}`,
    );
  }
  lines.push(
    `[content-audit] verdict ${report.verdict} actionable=${String(report.actionable.length)}` +
      (report.actionable.length === 0 ? '' : ` features=${report.actionable.join(',')}`),
  );
  return lines;
}

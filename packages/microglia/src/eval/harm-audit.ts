/**
 * Where the harm is: a mutation audit over one paired record.
 *
 * The R319 full-dev cell ends at −0.20pp [−1.83, +1.43] over 1,534 questions — 81 gained, 84 lost.
 * That aggregate cannot distinguish a store whose content is wrong from a store whose content is
 * applied when it should not be, because it averages four outcomes into one number. Each row of
 * the record carries both SQL texts (`predictedSql`, `baselineSql`), the served rule ids, the
 * retrieval coverage and the execution flags, so the distinction is measurable without a single
 * new call:
 *
 *  - a row is **mutated** when its two SQL texts differ after whitespace normalisation; an
 *    unchanged row cannot flip correctness, and this module refuses a source where one does;
 *  - **change precision** is the share of flipped mutated rows that end correct — if memory is a
 *    coin flip on the rows it changes, the aggregate sits at zero however often it fires;
 *  - stratifying by served-rule count and by coverage tests whether harm concentrates where the
 *    memory applies more of itself or where retrieval overlap is weakest;
 *  - the per-rule ledger tests whether a few bad rules carry the loss or whether the harm is
 *    diffuse across the store.
 *
 * Every number is arithmetic over committed rows. The module imports nothing from `node:` and
 * runs identically in a browser and in the command that writes the record.
 */
import { signTestP } from './ceiling.js';
import { pairedVerdict, type PairedVerdictState } from './paired-verdict.js';
import { pairedWidths } from './power.js';
import { wilsonInterval } from './reproduction.js';

export const HARM_AUDIT_SCHEMA = 'microglia.harm-audit/1';

/** The coverage bands, registered before the recount in `prereg/R320-harm-audit.md`. */
export const COVERAGE_BANDS: readonly { readonly low: number; readonly high: number | null }[] = [
  { low: 0, high: 0.2 },
  { low: 0.2, high: 0.33 },
  { low: 0.33, high: 0.5 },
  { low: 0.5, high: null },
];

/** One paired case: the fields the audit reads, and nothing else. */
export type HarmAuditCase = {
  readonly id: string;
  readonly dbId: string;
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
  readonly predictedSql: string;
  readonly baselineSql: string;
  readonly parseOk: boolean;
  readonly execOk: boolean;
  readonly coverage: number;
  readonly servedRules: readonly string[];
};

export type HarmClass = 'stable-correct' | 'stable-wrong' | 'gained' | 'lost';

/** One stratum's paired reading, or an empty stratum whose numbers are absent rather than zero. */
export type HarmCell = {
  readonly n: number;
  readonly mutated: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaPp: number | null;
  readonly ciLowPp: number | null;
  readonly ciHighPp: number | null;
  readonly mdePp: number | null;
  readonly p: number | null;
  readonly verdict: PairedVerdictState | null;
};

export type HarmBand = { readonly low: number; readonly high: number | null; readonly cell: HarmCell };
export type HarmRuleCount = { readonly rules: number; readonly cell: HarmCell };
export type HarmDatabase = { readonly dbId: string; readonly cell: HarmCell };

export type HarmAuditReport = {
  readonly schema: typeof HARM_AUDIT_SCHEMA;
  readonly n: number;
  readonly classes: Readonly<Record<HarmClass, number>>;
  readonly mutation: {
    readonly mutated: number;
    readonly unchanged: number;
    readonly rate: number;
    readonly flipped: number;
    readonly precision: number | null;
    readonly precisionLow: number | null;
    readonly precisionHigh: number | null;
  };
  readonly byServedRules: readonly HarmRuleCount[];
  readonly byCoverage: readonly HarmBand[];
  readonly execution: {
    readonly lost: number;
    readonly parseFailures: number;
    readonly execFailures: number;
    readonly breakages: number;
    readonly share: number | null;
    readonly shareLow: number | null;
    readonly shareHigh: number | null;
  };
  readonly byDatabase: readonly HarmDatabase[];
  readonly rules: {
    readonly served: number;
    readonly hurt: number;
    readonly helped: number;
    readonly hurtOnly: number;
    readonly hurtAndHelped: number;
    readonly lossLinks: number;
    readonly topTenShare: number | null;
  };
};

function round4(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? 0 : rounded;
}

function round6(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}

/** Whitespace runs collapsed to one space and ends trimmed; case is not touched. */
export function normalizedSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function mutated(caseRow: HarmAuditCase): boolean {
  return normalizedSql(caseRow.predictedSql) !== normalizedSql(caseRow.baselineSql);
}

function classOf(caseRow: HarmAuditCase): HarmClass {
  if (caseRow.correct && caseRow.withoutMemoryCorrect) return 'stable-correct';
  if (caseRow.correct) return 'gained';
  if (caseRow.withoutMemoryCorrect) return 'lost';
  return 'stable-wrong';
}

function verdictOf(deltaPp: number, p: number, n: number, mdePp: number, ciHighPp: number): PairedVerdictState {
  return pairedVerdict({ deltaPp, p, paired: n, servedPacks: n, detectablePp: mdePp, ciHighPp }).state;
}

function cellOf(rows: readonly HarmAuditCase[]): HarmCell {
  const n = rows.length;
  let changed = 0;
  let gained = 0;
  let lost = 0;
  for (const row of rows) {
    if (mutated(row)) changed += 1;
    const outcome = classOf(row);
    if (outcome === 'gained') gained += 1;
    else if (outcome === 'lost') lost += 1;
  }
  if (n === 0) {
    return { n: 0, mutated: 0, gained: 0, lost: 0, deltaPp: null, ciLowPp: null, ciHighPp: null, mdePp: null, p: null, verdict: null };
  }
  const widths = pairedWidths(gained, lost, n) as NonNullable<ReturnType<typeof pairedWidths>>;
  const p = signTestP(gained, gained + lost);
  const ciHighPp = widths.deltaPp + widths.halfWidthPp;
  return {
    n,
    mutated: changed,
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

function intervalOf(estimate: { readonly accuracy: number; readonly n: number }): { low: number; high: number } {
  const interval = wilsonInterval(estimate);
  return { low: round4(interval.low), high: round4(interval.high) };
}

/**
 * Recompute the audit from the paired cases.
 *
 * Refuses an empty record and a record whose unchanged rows flip correctness: both make the
 * arithmetic describe a sample that cannot exist rather than one that was mis-measured.
 */
export function harmAuditOf(cases: readonly HarmAuditCase[]): HarmAuditReport {
  if (cases.length === 0) throw new Error('harm audit needs at least one case');
  const classes: Record<HarmClass, number> = {
    'stable-correct': 0,
    'stable-wrong': 0,
    gained: 0,
    lost: 0,
  };
  for (const [index, row] of cases.entries()) {
    if (!Number.isFinite(row.coverage) || row.coverage < 0 || row.coverage > 1) {
      throw new Error(`case ${String(index)} carries a coverage outside [0, 1]`);
    }
    if (!mutated(row) && row.correct !== row.withoutMemoryCorrect) {
      throw new Error(`case '${row.id}' keeps its SQL but flips correctness, so the source is inconsistent`);
    }
    classes[classOf(row)] += 1;
  }

  const mutatedRows = cases.filter(mutated);
  const flipped = mutatedRows.filter((row) => classOf(row) === 'gained' || classOf(row) === 'lost');
  const gainedMutated = flipped.filter((row) => classOf(row) === 'gained').length;
  const lossLinks = mutatedRows.reduce((sum, row) => sum + (classOf(row) === 'lost' ? row.servedRules.length : 0), 0);
  const precision = flipped.length === 0 ? null : gainedMutated / flipped.length;
  const precisionWilson = precision === null ? null : intervalOf({ accuracy: precision, n: flipped.length });

  const ruleCounts = new Map<number, HarmAuditCase[]>();
  for (const row of cases) {
    const count = row.servedRules.length;
    const bucket = ruleCounts.get(count);
    if (bucket === undefined) ruleCounts.set(count, [row]);
    else bucket.push(row);
  }
  const byServedRules = [...ruleCounts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([rules, rows]) => ({ rules, cell: cellOf(rows) }));

  const byCoverage = COVERAGE_BANDS.map((band) => ({
    low: band.low,
    high: band.high,
    cell: cellOf(
      cases.filter(
        (row) => row.coverage >= band.low && (band.high === null || row.coverage < band.high),
      ),
    ),
  }));

  const lostRows = cases.filter((row) => classOf(row) === 'lost');
  const parseFailures = lostRows.filter((row) => !row.parseOk).length;
  const execFailures = lostRows.filter((row) => !row.execOk).length;
  const breakages = lostRows.filter((row) => !row.parseOk || !row.execOk).length;
  const breakShare = lostRows.length === 0 ? null : breakages / lostRows.length;
  const breakWilson = breakShare === null ? null : intervalOf({ accuracy: breakShare, n: lostRows.length });

  const databases = new Map<string, HarmAuditCase[]>();
  for (const row of cases) {
    const bucket = databases.get(row.dbId);
    if (bucket === undefined) databases.set(row.dbId, [row]);
    else bucket.push(row);
  }
  const byDatabase = [...databases.keys()]
    .sort()
    .map((dbId) => ({ dbId, cell: cellOf(databases.get(dbId) as HarmAuditCase[]) }));

  const served = new Map<string, { hurt: number; helped: number }>();
  for (const row of cases) {
    const outcome = classOf(row);
    for (const rule of row.servedRules) {
      const entry = served.get(rule) ?? { hurt: 0, helped: 0 };
      if (outcome === 'lost') entry.hurt += 1;
      else if (outcome === 'gained') entry.helped += 1;
      served.set(rule, entry);
    }
  }
  const entries = [...served.values()];
  const hurtCounts = entries.map((entry) => entry.hurt).filter((count) => count > 0).sort((a, b) => b - a);
  const topTen = hurtCounts.slice(0, 10).reduce((sum, count) => sum + count, 0);
  const hurtOnly = entries.filter((entry) => entry.hurt > 0 && entry.helped === 0).length;
  const hurtAndHelped = entries.filter((entry) => entry.hurt > 0 && entry.helped > 0).length;

  return {
    schema: HARM_AUDIT_SCHEMA,
    n: cases.length,
    classes,
    mutation: {
      mutated: mutatedRows.length,
      unchanged: cases.length - mutatedRows.length,
      rate: round4(mutatedRows.length / cases.length),
      flipped: flipped.length,
      precision: precision === null ? null : round4(precision),
      precisionLow: precisionWilson === null ? null : precisionWilson.low,
      precisionHigh: precisionWilson === null ? null : precisionWilson.high,
    },
    byServedRules,
    byCoverage,
    execution: {
      lost: lostRows.length,
      parseFailures,
      execFailures,
      breakages,
      share: breakShare === null ? null : round4(breakShare),
      shareLow: breakWilson === null ? null : breakWilson.low,
      shareHigh: breakWilson === null ? null : breakWilson.high,
    },
    byDatabase,
    rules: {
      served: served.size,
      hurt: entries.filter((entry) => entry.hurt > 0).length,
      helped: entries.filter((entry) => entry.helped > 0).length,
      hurtOnly,
      hurtAndHelped,
      lossLinks,
      topTenShare: lossLinks === 0 ? null : round4(topTen / lossLinks),
    },
  };
}

function signed(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;
}

function cellText(name: string, cell: HarmCell): string {
  if (cell.n === 0) return `[harm-audit] ${name} n=0`;
  return (
    `[harm-audit] ${name} n=${String(cell.n)} mutated=${String(cell.mutated)} ` +
    `delta=${signed(cell.deltaPp as number)}pp [${(cell.ciLowPp as number).toFixed(2)}, ${(cell.ciHighPp as number).toFixed(2)}] ` +
    `mde=${(cell.mdePp as number).toFixed(2)}pp p=${(cell.p as number).toFixed(4)} ${String(cell.verdict)}`
  );
}

/** The lines the command prints: one per reading, in the order the record stores them. */
export function harmAuditLines(report: HarmAuditReport): readonly string[] {
  const { mutation, execution, rules } = report;
  const precision =
    mutation.precision === null
      ? 'n/a'
      : `${mutation.precision.toFixed(4)} [${(mutation.precisionLow as number).toFixed(4)}, ${(mutation.precisionHigh as number).toFixed(4)}]`;
  const breakage =
    execution.share === null
      ? 'n/a'
      : `${execution.share.toFixed(4)} [${(execution.shareLow as number).toFixed(4)}, ${(execution.shareHigh as number).toFixed(4)}]`;
  const topTen = rules.topTenShare === null ? 'n/a' : rules.topTenShare.toFixed(4);
  const lines: string[] = [
    `[harm-audit] n=${String(report.n)} mutated=${String(mutation.mutated)} rate=${mutation.rate.toFixed(4)} precision=${precision}`,
    `[harm-audit] classes stable-correct=${String(report.classes['stable-correct'])} stable-wrong=${String(report.classes['stable-wrong'])} gained=${String(report.classes.gained)} lost=${String(report.classes.lost)}`,
    ...report.byServedRules.map((entry) => cellText(`rules=${String(entry.rules)}`, entry.cell)),
    ...report.byCoverage.map((entry) =>
      cellText(`coverage [${String(entry.low)}, ${entry.high === null ? '1' : String(entry.high)})`, entry.cell),
    ),
    `[harm-audit] execution lost=${String(execution.lost)} breakages=${String(execution.breakages)} share=${breakage} parseFailures=${String(execution.parseFailures)} execFailures=${String(execution.execFailures)}`,
    `[harm-audit] rules served=${String(rules.served)} hurt=${String(rules.hurt)} helped=${String(rules.helped)} hurtOnly=${String(rules.hurtOnly)} hurtAndHelped=${String(rules.hurtAndHelped)} lossLinks=${String(rules.lossLinks)} topTenShare=${topTen}`,
  ];
  return lines;
}

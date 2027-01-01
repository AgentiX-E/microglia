/**
 * R507: can a free read-side signal on the claimed 48k arm's rendered pack tell the 9 abstention
 * misses from the 440 answers — and so retire the last candidate of the R502 ledger at zero spend?
 *
 * ## The candidate
 *
 * R502's ledger named three mechanisms on the claimed 48k arm: read rehearsal (retired by R503),
 * write-side fact index (priced by R505 and piloted by R506) and `abstention-policy` — a read-side
 * rule that makes the arm decline when the pack does not support an answer. Its ceiling is the 9
 * misses whose ledger reason is `abstention` (6) or `preference` (3): questions whose gold answer is
 * that the information was never stated, which the arm answered confidently.
 *
 * ## What a free rule can see
 *
 * A call-free policy can only read the question and the rendered pack. This ledger measures five
 * such features on every one of the 500 tasks: content-token coverage of the question in the pack,
 * the best single-line coverage, coverage restricted to capitalised or numeric key tokens, the most
 * tokens any one line shares with the question, and the pack length. For each feature it sweeps
 * every cutoff the 500 rows induce and reports the cutoff with the best net (abstention gains minus
 * baseline-correct tasks fired), where a fired baseline-correct task is a loss because the policy
 * replaces a right answer with a refusal.
 *
 * ## Why the numbers are what they are
 *
 * Retrieval is BM25 over the same transcript, so the pack of an abstention question is full of notes
 * that share the question's topic: the missing fact is absent, not the words. A feature made of
 * shared words therefore cannot see the absence. That is the prediction this round tests, and the
 * record says whether any feature clears the gate before a paid check is bought.
 */
export const LME_ABSTENTION_SCHEMA = 'microglia.longmemeval-abstention-signals/1';
export const LME_ABSTENTION_METRIC = 'longmemeval-abstention-signals@free-read-signal@zero-call/1';
export const LME_ABSTENTION_FIXTURE_SCHEMA = 'microglia.longmemeval-abstention-signals-fixture/1';
export const LME_ABSTENTION_FIXTURE_REL = 'eval/fixtures/longmemeval-abstention-signals-r507.json';
/** Recoveries of net that clear the +1.5 pp gate on the 500-task split: 8 x 0.2 pp = +1.6 pp. */
export const LME_ABSTENTION_GATE = 8;
export const LME_ABSTENTION_SAMPLE = 500;
/** The ledger reasons whose misses an abstention policy can recover. */
export const LME_ABSTENTION_REASONS = ['abstention', 'preference'] as const;
/** The five free features the ledger sweeps, in registration order. */
export const ABSTENTION_SIGNALS = ['coverage', 'maxLine', 'keyCoverage', 'support', 'packChars'] as const;
export type AbstentionSignalName = (typeof ABSTENTION_SIGNALS)[number];

const STOPWORDS = new Set(
  'the and a an of to in is it my you your with for on at that this was were be are as by from have has had i we they he she them his her their not no but or if then than so do does did can could would should will just also very'.split(
    ' ',
  ),
);
const SUFFIXES = ['ing', 'ers', 'ies', 'ed', 'es', 's'] as const;

export type AbstentionRow = {
  readonly id: string;
  readonly reason: string;
  readonly correct: boolean;
  readonly tokens: number;
  readonly coverageBp: number;
  readonly maxLineBp: number;
  readonly keyCoverageBp: number;
  readonly support: number;
  readonly packChars: number;
};

export type AbstentionSignalsFixture = {
  readonly schema: typeof LME_ABSTENTION_FIXTURE_SCHEMA;
  readonly source: {
    readonly record: string;
    readonly recordSha256: string;
    readonly ledger: string;
    readonly ledgerSha256: string;
  };
  readonly tasks: number;
  readonly rows: readonly AbstentionRow[];
};

export type AbstentionProvenance = AbstentionSignalsFixture['source'];

export type AbstentionSignalBest = {
  readonly name: AbstentionSignalName;
  readonly cutoff: number;
  readonly fired: number;
  readonly gains: number;
  readonly losses: number;
  readonly net: number;
  readonly projectedDeltaPp: number;
};

export type AbstentionSignalRecord = {
  readonly schema: typeof LME_ABSTENTION_SCHEMA;
  readonly metric: typeof LME_ABSTENTION_METRIC;
  readonly source: AbstentionSignalsFixture['source'];
  readonly dataset: {
    readonly tasks: number;
    readonly correct: number;
    readonly targets: number;
    readonly byReason: Readonly<Record<string, number>>;
  };
  readonly signals: readonly AbstentionSignalBest[];
  readonly verdict: {
    readonly bestSignal: AbstentionSignalName;
    readonly bestNet: number;
    readonly gate: number;
    readonly cleared: boolean;
    readonly dispatchRecommended: boolean;
    readonly reason: string;
  };
  readonly limitations: readonly string[];
};

export const LME_ABSTENTION_LIMITATIONS: readonly string[] = [
  'the features read only the question and the rendered 48k pack of the claimed record; no model and no semantics are involved',
  'a fired abstention miss is counted as a gain on the registered assumption that declining is correct for an abstention or preference question whose gold answer is that the information was not stated',
  'a fired baseline-correct task is counted as a loss because the policy replaces a right answer with a refusal',
  'the cutoff is chosen in-sample over the same 500 rows it is scored on, so the best net is optimistic; an out-of-sample deployment would score no higher',
  'a paid model self-check that asks the reader whether the notes support an answer is a different read-side mechanism with an extra call per task and is not priced or measured here',
  'the ledger measures the claimed 48k arm only and never authorises a purchase: dispatchRecommended is always false',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function ratioBp(hits: number, total: number): number {
  return total === 0 ? 0 : Math.round((hits / total) * 10000);
}

function stem(word: string): string {
  for (const suffix of SUFFIXES) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) return word.slice(0, -suffix.length);
  }
  return word;
}

/** Content words of a text: lowercase, diacritics stripped, stopwords dropped, light suffix stem. */
export function signalTokens(text: string): readonly string[] {
  const normalized = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const words = normalized.replace(/[^a-z0-9]+/g, ' ').trim();
  if (words === '') return [];
  return words
    .split(' ')
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
    .map(stem);
}

/** The five free features of one question against its rendered pack. */
export function packSignalFeatures(
  question: string,
  pack: string,
): {
  readonly tokens: number;
  readonly coverageBp: number;
  readonly maxLineBp: number;
  readonly keyCoverageBp: number;
  readonly support: number;
} {
  const questionTokens = new Set(signalTokens(question));
  const packTokens = new Set(signalTokens(pack));
  const lines = pack
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => new Set(signalTokens(line)));
  let coverage = 0;
  for (const token of questionTokens) if (packTokens.has(token)) coverage += 1;
  let bestLine = 0;
  let support = 0;
  for (const line of lines) {
    let shared = 0;
    for (const token of questionTokens) if (line.has(token)) shared += 1;
    if (shared > support) support = shared;
    const ratio = ratioBp(shared, questionTokens.size);
    if (ratio > bestLine) bestLine = ratio;
  }
  const keyWords = question
    .match(/[A-Za-z0-9][A-Za-z0-9'-]*/g)
    ?.filter((word) => /[A-Z]/.test(word) || /\d/.test(word));
  const keyTokens = new Set(signalTokens((keyWords ?? []).join(' ')));
  let keyCoverage = 10000;
  if (keyTokens.size > 0) {
    let covered = 0;
    for (const token of keyTokens) if (packTokens.has(token)) covered += 1;
    keyCoverage = ratioBp(covered, keyTokens.size);
  }
  return {
    tokens: questionTokens.size,
    coverageBp: ratioBp(coverage, questionTokens.size),
    maxLineBp: bestLine,
    keyCoverageBp: keyCoverage,
    support,
  };
}

/** The ledger rows of the claimed arm from its record, the R502 ledger and the released fixture. */
export function deriveAbstentionSignals(
  record: unknown,
  ledger: unknown,
  fullFixture: unknown,
  provenance: AbstentionProvenance,
): AbstentionSignalsFixture {
  if (!isRecord(record) || !Array.isArray(record['items'])) {
    throw new RangeError('claimed arm record must carry an items array');
  }
  if (!isRecord(ledger) || !Array.isArray(ledger['rows'])) {
    throw new RangeError('residual ledger must carry a rows array');
  }
  if (!Array.isArray(fullFixture)) {
    throw new RangeError('LongMemEval-S fixture must be an array of questions');
  }
  const reasons = new Map<string, string>();
  for (const row of ledger['rows']) {
    if (!isRecord(row) || typeof row['id'] !== 'string' || typeof row['reason'] !== 'string') {
      throw new RangeError('residual ledger row must carry an id and a reason');
    }
    reasons.set(row['id'], row['reason']);
  }
  const questions = new Map<string, string>();
  for (const entry of fullFixture) {
    if (
      !isRecord(entry) ||
      typeof entry['question_id'] !== 'string' ||
      typeof entry['question'] !== 'string'
    ) {
      throw new RangeError('fixture entry must carry a question_id and a question');
    }
    questions.set(entry['question_id'], entry['question']);
  }
  const rows: AbstentionRow[] = [];
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['correct'] !== 'boolean') {
      throw new RangeError('claimed arm item must carry an id and a correct flag');
    }
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') {
      throw new RangeError(`claimed arm item ${item['id']} carries no rendered pack`);
    }
    const reason = reasons.get(item['id']);
    if (reason === undefined) {
      throw new RangeError(`claimed arm item ${item['id']} has no residual ledger reason`);
    }
    const question = questions.get(item['id']);
    if (question === undefined) {
      throw new RangeError(`claimed arm item ${item['id']} has no question in the fixture`);
    }
    rows.push({
      id: item['id'],
      reason,
      correct: item['correct'],
      ...packSignalFeatures(question, pack['rendered']),
      packChars: pack['rendered'].length,
    });
  }
  return { schema: LME_ABSTENTION_FIXTURE_SCHEMA, source: { ...provenance }, tasks: rows.length, rows };
}

/** Structural validation of a signals fixture. */
export function checkAbstentionSignals(value: unknown): AbstentionSignalsFixture {
  if (!isRecord(value)) throw new RangeError('abstention signals fixture must be an object');
  if (value['schema'] !== LME_ABSTENTION_FIXTURE_SCHEMA) {
    throw new RangeError(`abstention signals fixture schema must be ${LME_ABSTENTION_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (
    !isRecord(source) ||
    typeof source['record'] !== 'string' ||
    typeof source['recordSha256'] !== 'string' ||
    typeof source['ledger'] !== 'string' ||
    typeof source['ledgerSha256'] !== 'string'
  ) {
    throw new RangeError('abstention signals fixture source must name record, ledger and their hashes');
  }
  const rows = value['rows'];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RangeError('abstention signals fixture rows must be a non-empty array');
  }
  const checked: AbstentionRow[] = [];
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      typeof row['reason'] !== 'string' ||
      typeof row['correct'] !== 'boolean' ||
      !isInteger(row['tokens']) ||
      !isInteger(row['coverageBp']) ||
      !isInteger(row['maxLineBp']) ||
      !isInteger(row['keyCoverageBp']) ||
      !isInteger(row['support']) ||
      !isInteger(row['packChars'])
    ) {
      throw new RangeError('abstention signals fixture row carries a missing or mistyped field');
    }
    if (
      row['coverageBp'] < 0 ||
      row['coverageBp'] > 10000 ||
      row['maxLineBp'] < 0 ||
      row['maxLineBp'] > 10000 ||
      row['keyCoverageBp'] < 0 ||
      row['keyCoverageBp'] > 10000 ||
      row['tokens'] < 0 ||
      row['support'] < 0 ||
      row['packChars'] < 0
    ) {
      throw new RangeError(`abstention signals fixture row ${row['id']} carries an out-of-range value`);
    }
    checked.push({
      id: row['id'],
      reason: row['reason'],
      correct: row['correct'],
      tokens: row['tokens'],
      coverageBp: row['coverageBp'],
      maxLineBp: row['maxLineBp'],
      keyCoverageBp: row['keyCoverageBp'],
      support: row['support'],
      packChars: row['packChars'],
    });
  }
  if (value['tasks'] !== checked.length) {
    throw new RangeError('abstention signals fixture tasks must equal its row count');
  }
  return {
    schema: LME_ABSTENTION_FIXTURE_SCHEMA,
    source: {
      record: source['record'],
      recordSha256: source['recordSha256'],
      ledger: source['ledger'],
      ledgerSha256: source['ledgerSha256'],
    },
    tasks: checked.length,
    rows: checked,
  };
}

function signalValue(row: AbstentionRow, name: AbstentionSignalName): number {
  if (name === 'coverage') return row.coverageBp;
  if (name === 'maxLine') return row.maxLineBp;
  if (name === 'keyCoverage') return row.keyCoverageBp;
  if (name === 'support') return row.support;
  return row.packChars;
}

function isTargetMiss(row: AbstentionRow): boolean {
  return (
    !row.correct &&
    (LME_ABSTENTION_REASONS as readonly string[]).includes(row.reason)
  );
}

/** The best cutoff of one signal: highest net, earliest (smallest) cutoff on a tie. */
function bestCutoff(rows: readonly AbstentionRow[], name: AbstentionSignalName): AbstentionSignalBest {
  const cutoffs = [...new Set(rows.map((row) => signalValue(row, name)))].sort((left, right) => left - right);
  let best: AbstentionSignalBest | undefined;
  for (const cutoff of cutoffs) {
    let fired = 0;
    let gains = 0;
    let losses = 0;
    for (const row of rows) {
      if (signalValue(row, name) > cutoff) continue;
      fired += 1;
      if (isTargetMiss(row)) gains += 1;
      else if (row.correct) losses += 1;
    }
    const net = gains - losses;
    if (best === undefined) {
      best = { name, cutoff, fired, gains, losses, net, projectedDeltaPp: projectedPp(net) };
    } else if (net > best.net) {
      best = { name, cutoff, fired, gains, losses, net, projectedDeltaPp: projectedPp(net) };
    }
  }
  return best!;
}

function projectedPp(net: number): number {
  return Math.round(((net / LME_ABSTENTION_SAMPLE) * 100) * 100) / 100;
}

/**
 * Build the ledger record from the fixture. Every field is a function of the rows, so `--check`
 * rebuilds it byte for byte without reading the 24 MB record it was derived from.
 */
export function buildAbstentionSignalRecord(
  fixture: AbstentionSignalsFixture,
  source: AbstentionProvenance,
): AbstentionSignalRecord {
  if (fixture.schema !== LME_ABSTENTION_FIXTURE_SCHEMA) {
    throw new RangeError(`abstention signals fixture schema mismatch: ${String(fixture.schema)}`);
  }
  const rows = fixture.rows;
  const byReason: Record<string, number> = {};
  let correct = 0;
  let targets = 0;
  for (const row of rows) {
    byReason[row.reason] = (byReason[row.reason] ?? 0) + 1;
    if (row.correct) correct += 1;
    if (isTargetMiss(row)) targets += 1;
  }
  const ordered: Record<string, number> = {};
  for (const reason of Object.keys(byReason).sort()) ordered[reason] = byReason[reason]!;
  const signals = ABSTENTION_SIGNALS.map((name) => bestCutoff(rows, name));
  let bestSignal = signals[0]!;
  for (const signal of signals) if (signal.net > bestSignal.net) bestSignal = signal;
  const cleared = bestSignal.net >= LME_ABSTENTION_GATE;
  const reason = cleared
    ? `${bestSignal.name} fires on ${String(bestSignal.fired)} tasks for ${String(bestSignal.gains)} gains and ${String(bestSignal.losses)} losses (net ${String(bestSignal.net)}), clearing the ${String(LME_ABSTENTION_GATE)}-recovery gate at +${bestSignal.projectedDeltaPp.toFixed(2)} pp projected; a paid paired test needs its own registration`
    : `no free pack-overlap signal clears the ${String(LME_ABSTENTION_GATE)}-recovery gate: best ${bestSignal.name} nets ${String(bestSignal.net)} (${String(bestSignal.gains)} gains, ${String(bestSignal.losses)} losses) at cutoff ${String(bestSignal.cutoff)}`;
  return {
    schema: LME_ABSTENTION_SCHEMA,
    metric: LME_ABSTENTION_METRIC,
    source: { ...source },
    dataset: { tasks: rows.length, correct, targets, byReason: ordered },
    signals,
    verdict: {
      bestSignal: bestSignal.name,
      bestNet: bestSignal.net,
      gate: LME_ABSTENTION_GATE,
      cleared,
      dispatchRecommended: false,
      reason,
    },
    limitations: LME_ABSTENTION_LIMITATIONS,
  };
}

/** Replay a stored ledger record from its fixture and compare it with the stored copy. */
export function replayAbstentionSignals(
  record: AbstentionSignalRecord,
  fixture: AbstentionSignalsFixture,
): AbstentionSignalRecord {
  if (record.schema !== LME_ABSTENTION_SCHEMA) {
    throw new RangeError(`abstention signals record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_ABSTENTION_METRIC) {
    throw new RangeError(`abstention signals record metric mismatch: ${String(record.metric)}`);
  }
  if (record.source.recordSha256 !== fixture.source.recordSha256) {
    throw new RangeError('abstention signals record was derived from a different record');
  }
  return buildAbstentionSignalRecord(fixture, record.source);
}

/** Deterministic readback lines for the ledger. */
export function abstentionSignalLines(record: AbstentionSignalRecord): string[] {
  const { dataset, verdict } = record;
  return [
    `[longmemeval-abstention-signals] record=claimed-48k ledger=${record.source.ledger}`,
    `[longmemeval-abstention-signals] dataset tasks=${String(dataset.tasks)} correct=${String(dataset.correct)} targets=${String(dataset.targets)} byReason=${Object.entries(dataset.byReason)
      .map(([key, value]) => `${key}:${String(value)}`)
      .join(',')}`,
    ...record.signals.map(
      (signal) =>
        `[longmemeval-abstention-signals] signal ${signal.name} cutoff=${String(signal.cutoff)} fired=${String(signal.fired)} gains=${String(signal.gains)} losses=${String(signal.losses)} net=${String(signal.net)} projectedPp=${signal.projectedDeltaPp.toFixed(2)}`,
    ),
    `[longmemeval-abstention-signals] verdict best=${verdict.bestSignal} net=${String(verdict.bestNet)} gate=${String(verdict.gate)} cleared=${String(verdict.cleared)} dispatchRecommended=${String(verdict.dispatchRecommended)}`,
    `[longmemeval-abstention-signals] reason ${verdict.reason}`,
  ];
}

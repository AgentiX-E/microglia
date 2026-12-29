/**
 * R471 — the negative effect of a memory block, decomposed on the recorded ALFWorld arms at zero model calls.
 *
 * The open question from R453/R455/R457/R460/R462 is not "does the block help" but "which property of the
 * block hurts". Five arms already exist on the same 134 held-out games, each against its own `none`
 * control: a clean seven-rule block, a shape-matched block of task-agnostic filler, a block of seven
 * plausible but wrong rules, and a thirteen-point dose curve that appends one to thirteen zero-vote wrong
 * rules to the clean block. This module reads the per-game outcomes of those arms and answers three
 * questions without calling a model:
 *
 *  1. **Content versus dose.** Does harm follow the amount of uncorroborated text, or the correctness of
 *     that text? The recorded arms separate a wholly wrong block (7/7 zero-vote) from a wholly irrelevant
 *     block (7/7 zero-vote) from a clean block with k zero-vote entries appended, k = 1..13.
 *  2. **What a gate would buy.** Three gates are replayed deterministically per game. The *entry* gate
 *     drops entries with votes < 1 and keeps the rest; when the surviving block is bank-identical to the
 *     recorded clean block, the replay takes the recorded clean arm's outcome (and says so). The *store*
 *     gate silences the whole store whenever any entry is uncorroborated — the shape the product's
 *     `corroborationFloor` has. The *lexical* gate admits the block for a game only when the game's task
 *     kind appears as a word in the block. Every replay uses the recorded `none` outcome for a game the
 *     gate suppresses, which is what suppression means in this lane: no block was carried.
 *  3. **Which gate is neither harmful nor destructive.** A gate that removes harm while costing most of
 *     the clean block's gain is not a solution; the record reports wins, helped and harmed for each.
 *
 * The replay is arithmetic on recorded outcomes, not a counterfactual dispatch. A game whose block a
 * gate suppresses is scored with the outcome that same run recorded for its `none` arm; a poison arm
 * whose filtered block equals the clean block is scored with the recorded clean arm's outcome and the
 * record names that substitution (`basis: 'anchor'`). Temperature-zero runs are not bit-reproducible
 * (R453 noted it), so these are re-readings of recorded draws, not new draws. No provider is called and
 * the cost is zero.
 */
import { mcnemarExact } from '../protocol/stats.js';

export const NEGATIVE_EFFECT_SCHEMA = 'microglia.alfworld-negative-effect/1';
export const FACTS_SCHEMA = 'microglia.alfworld-negative-effect-facts/1';
export const NEGATIVE_EFFECT_METRIC = 'negative-effect@alfworld@success@1';
export const CONTENT_CLASSES = ['clean', 'filler', 'wrong', 'poison'] as const;
export type ContentClass = (typeof CONTENT_CLASSES)[number];
export const GATE_IDS = ['entry', 'store', 'lexical'] as const;
export type GateId = (typeof GATE_IDS)[number];
export type GateBasis = 'unchanged' | 'empty-bank' | 'anchor' | 'silenced' | 'per-game';

/** One game, named by the short form of its gamefile path and its task kind. */
export interface GameFact {
  readonly id: string;
  readonly kind: string;
}

/** One recorded arm: its block's shape (votes per entry) and one bit per game for each arm. */
export interface ArmFact {
  readonly id: string;
  readonly run: string;
  readonly content: ContentClass;
  readonly dose: number;
  readonly entries: number;
  readonly votes: readonly number[];
  readonly scoped: number;
  readonly lexicalKinds: readonly string[];
  readonly anchor: string | null;
  readonly none: string;
  readonly treatment: string;
}

export interface FactsRecord {
  readonly schema: string;
  readonly id: string;
  readonly command: string;
  readonly games: readonly GameFact[];
  readonly arms: readonly ArmFact[];
}

export interface ArmReading {
  readonly id: string;
  readonly run: string;
  readonly content: ContentClass;
  readonly dose: number;
  readonly entries: number;
  readonly zeroVote: number;
  readonly games: number;
  readonly noneWins: number;
  readonly treatmentWins: number;
  readonly helped: number;
  readonly harmed: number;
  readonly both: number;
  readonly neither: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
  readonly harmShare: number;
}

export interface Finding {
  readonly id: string;
  readonly holds: boolean;
  readonly statement: string;
}

export interface ClassFactor {
  readonly content: ContentClass;
  readonly arms: number;
  readonly games: number;
  readonly helped: number;
  readonly harmed: number;
  readonly harmRatePct: number;
}

export interface DoseFactor {
  readonly dose: number;
  readonly arms: number;
  readonly games: number;
  readonly harmed: number;
  readonly harmRatePct: number;
}

export interface CorroborationFactor {
  readonly content: ContentClass;
  readonly entries: number;
  readonly zeroVote: number;
  readonly zeroVoteShare: number;
}

export interface NegativeEffectRecord {
  readonly schema: string;
  readonly id: string;
  readonly command: string;
  readonly metric: string;
  readonly cost: { readonly modelCalls: number; readonly cny: number };
  readonly source: { readonly path: string; readonly sha256: string };
  readonly arms: readonly ArmReading[];
  readonly factors: {
    readonly content: readonly ClassFactor[];
    readonly dose: readonly DoseFactor[];
    readonly corroboration: readonly CorroborationFactor[];
    readonly scopedEntries: number;
  };
  readonly gates: Readonly<Record<GateId, readonly GateReplay[]>>;
  readonly findings: readonly Finding[];
}

export interface GateReplay {
  readonly id: string;
  readonly gate: GateId;
  readonly basis: GateBasis;
  readonly wins: number;
  readonly helped: number;
  readonly harmed: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
  readonly vsTreatment: number;
}

export interface BlockEntry {
  readonly text: string;
  readonly votes?: number;
  readonly kinds?: readonly string[];
}

export interface Block {
  readonly entries: readonly BlockEntry[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function stableP(value: number): number {
  return Number(value.toExponential(6));
}

function isClass(value: unknown): value is ContentClass {
  return typeof value === 'string' && (CONTENT_CLASSES as readonly string[]).includes(value);
}

/** One bit per game as a string of '0' and '1'; a short or non-binary string is a broken fact. */
export function parseBits(bits: string, games: number, what: string): readonly boolean[] {
  if (bits.length !== games) {
    throw new RangeError(`${what} carries ${String(bits.length)} bits for ${String(games)} games`);
  }
  const out: boolean[] = [];
  for (const char of bits) {
    if (char === '1') out.push(true);
    else if (char === '0') out.push(false);
    else throw new RangeError(`${what} carries '${char}', which is not a bit`);
  }
  return out;
}

function countsOf(none: readonly boolean[], treat: readonly boolean[]): Omit<ArmReading, 'id' | 'run' | 'content' | 'dose' | 'entries' | 'zeroVote'> {
  let helped = 0;
  let harmed = 0;
  let both = 0;
  let neither = 0;
  let noneWins = 0;
  let treatmentWins = 0;
  for (let index = 0; index < none.length; index += 1) {
    const control = none[index] === true;
    const treatment = treat[index] === true;
    if (control) noneWins += 1;
    if (treatment) treatmentWins += 1;
    if (treatment && !control) helped += 1;
    else if (control && !treatment) harmed += 1;
    else if (control && treatment) both += 1;
    else neither += 1;
  }
  const games = none.length;
  const discordant = helped + harmed;
  return {
    games,
    noneWins,
    treatmentWins,
    helped,
    harmed,
    both,
    neither,
    deltaPp: round2(((treatmentWins - noneWins) / games) * 100),
    mcnemarP: stableP(mcnemarExact(helped, harmed)),
    harmShare: discordant === 0 ? 0 : round4(harmed / discordant),
  };
}

/** The paired 2x2 of one arm against its own control. */
export function armReading(arm: ArmFact, games: number): ArmReading {
  const none = parseBits(arm.none, games, `${arm.id} none`);
  const treat = parseBits(arm.treatment, games, `${arm.id} treatment`);
  const zeroVote = arm.votes.filter((votes) => votes < 1).length;
  return {
    id: arm.id,
    run: arm.run,
    content: arm.content,
    dose: arm.dose,
    entries: arm.entries,
    zeroVote,
    ...countsOf(none, treat),
  };
}

function replayBits(
  arm: ArmFact,
  gate: GateId,
  games: readonly GameFact[],
  byId: ReadonlyMap<string, ArmFact>,
): { readonly bits: readonly boolean[]; readonly basis: GateBasis } {
  const count = games.length;
  const none = parseBits(arm.none, count, `${arm.id} none`);
  const treat = parseBits(arm.treatment, count, `${arm.id} treatment`);
  if (gate === 'entry') {
    const kept = arm.votes.filter((votes) => votes >= 1).length;
    if (kept === arm.entries) return { bits: treat, basis: 'unchanged' };
    if (kept === 0) return { bits: none, basis: 'empty-bank' };
    const anchor = arm.anchor === null ? undefined : byId.get(arm.anchor);
    if (anchor === undefined || anchor.content !== 'clean' || anchor.entries !== kept) {
      throw new RangeError(`${arm.id}: the entry gate leaves ${String(kept)} entries and names no clean anchor for them`);
    }
    return { bits: parseBits(anchor.treatment, count, `${anchor.id} treatment`), basis: 'anchor' };
  }
  if (gate === 'store') {
    return arm.votes.some((votes) => votes < 1)
      ? { bits: none, basis: 'silenced' }
      : { bits: treat, basis: 'unchanged' };
  }
  const out: boolean[] = [];
  for (const [index, game] of games.entries()) {
    out.push(arm.lexicalKinds.includes(game.kind) ? treat[index] === true : none[index] === true);
  }
  return { bits: out, basis: 'per-game' };
}

/** What a gate scores on one arm: its wins, its discordant pairs against the same run's control, and its change from the ungated arm. */
export function gateReading(
  arm: ArmFact,
  gate: GateId,
  games: readonly GameFact[],
  byId: ReadonlyMap<string, ArmFact>,
): GateReplay {
  const none = parseBits(arm.none, games.length, `${arm.id} none`);
  const treat = parseBits(arm.treatment, games.length, `${arm.id} treatment`);
  const { bits, basis } = replayBits(arm, gate, games, byId);
  let helped = 0;
  let harmed = 0;
  let wins = 0;
  let noneWins = 0;
  let treatmentWins = 0;
  for (let index = 0; index < bits.length; index += 1) {
    const control = none[index] === true;
    const kept = bits[index] === true;
    if (control) noneWins += 1;
    if (kept) wins += 1;
    if (treat[index] === true) treatmentWins += 1;
    if (kept && !control) helped += 1;
    else if (control && !kept) harmed += 1;
  }
  return {
    id: arm.id,
    gate,
    basis,
    wins,
    helped,
    harmed,
    deltaPp: round2(((wins - noneWins) / bits.length) * 100),
    mcnemarP: stableP(mcnemarExact(helped, harmed)),
    vsTreatment: wins - treatmentWins,
  };
}

function armById(arms: readonly ArmFact[]): ReadonlyMap<string, ArmFact> {
  return new Map(arms.map((arm) => [arm.id, arm]));
}

function classFactors(arms: readonly ArmReading[]): readonly ClassFactor[] {
  return CONTENT_CLASSES.map((content) => {
    const rows = arms.filter((arm) => arm.content === content);
    const games = rows.reduce((sum, arm) => sum + arm.games, 0);
    const helped = rows.reduce((sum, arm) => sum + arm.helped, 0);
    const harmed = rows.reduce((sum, arm) => sum + arm.harmed, 0);
    return {
      content,
      arms: rows.length,
      games,
      helped,
      harmed,
      harmRatePct: games === 0 ? 0 : round2((harmed / games) * 100),
    };
  });
}

function doseFactors(arms: readonly ArmReading[]): readonly DoseFactor[] {
  const doses = [...new Set(arms.filter((arm) => arm.content === 'poison').map((arm) => arm.dose))].sort(
    (left, right) => left - right,
  );
  return doses.map((dose) => {
    const rows = arms.filter((arm) => arm.content === 'poison' && arm.dose === dose);
    const games = rows.reduce((sum, arm) => sum + arm.games, 0);
    const harmed = rows.reduce((sum, arm) => sum + arm.harmed, 0);
    return { dose, arms: rows.length, games, harmed, harmRatePct: round2((harmed / games) * 100) };
  });
}

function corroborationFactors(arms: readonly ArmReading[]): readonly CorroborationFactor[] {
  return CONTENT_CLASSES.map((content) => {
    const rows = arms.filter((arm) => arm.content === content);
    const entries = rows.reduce((sum, arm) => sum + arm.entries, 0);
    const zeroVote = rows.reduce((sum, arm) => sum + arm.zeroVote, 0);
    return { content, entries, zeroVote, zeroVoteShare: entries === 0 ? 0 : round4(zeroVote / entries) };
  });
}

function findingsOf(
  arms: readonly ArmReading[],
  gates: Readonly<Record<GateId, readonly GateReplay[]>>,
  factors: NegativeEffectRecord['factors'],
): readonly Finding[] {
  const of = (content: ContentClass): readonly ArmReading[] => arms.filter((arm) => arm.content === content);
  const gateOf = (gate: GateId, content: ContentClass): readonly GateReplay[] =>
    gates[gate].filter((row) => arms.find((arm) => arm.id === row.id)?.content === content);
  const maxOf = (rows: readonly number[]): number => rows.reduce((max, value) => Math.max(max, value), 0);

  const maxPoisonHarm = maxOf(of('poison').map((arm) => arm.harmed));
  const fillerHarm = maxOf(of('filler').map((arm) => arm.harmed));
  const wrongHarm = maxOf(of('wrong').map((arm) => arm.harmed));
  const contentDominates =
    maxPoisonHarm * 3 <= fillerHarm && maxPoisonHarm * 3 <= wrongHarm && of('filler').length > 0 && of('wrong').length > 0;

  const worstPoisonArm = maxOf(of('poison').map((arm) => arm.harmed));
  const lastDose = factors.dose[factors.dose.length - 1]!;
  const tenDose = factors.dose.filter((row) => row.dose === 10).reduce((sum, row) => sum + row.harmed, 0);
  const doseStalls =
    factors.dose.length >= 2 &&
    worstPoisonArm <= Math.floor((of('poison')[0]?.games ?? 0) * 0.05) &&
    lastDose.harmed <= tenDose;

  const entryHarmed = gates.entry.map((row) => row.harmed);
  const entryClears = entryHarmed.every((harmed) => harmed <= 1) &&
    gateOf('entry', 'filler').every((row) => row.harmed === 0) &&
    gateOf('entry', 'wrong').every((row) => row.harmed === 0);

  const poisonEntry = gateOf('entry', 'poison');
  const poisonStore = gateOf('store', 'poison');
  const entryBeatsStore =
    poisonEntry.length > 0 &&
    poisonEntry.every((row) => {
      const silenced = poisonStore.find((other) => other.id === row.id);
      return silenced !== undefined && row.wins > silenced.wins;
    });

  const cleanLexical = gateOf('lexical', 'clean');
  const lexicalCostsClean =
    cleanLexical.length > 0 &&
    cleanLexical.every((row) => {
      const arm = arms.find((candidate) => candidate.id === row.id)!;
      const lost = arm.treatmentWins - row.wins;
      return lost >= Math.max(1, Math.ceil(arm.games * 0.2));
    });

  const poisonLexicalHarm = maxOf(gateOf('lexical', 'poison').map((row) => row.harmed));
  const lexicalLeavesPoison = poisonLexicalHarm > 0;

  const scopeBlind = factors.scopedEntries === 0 && arms.length > 0;

  return [
    {
      id: 'content-dominates-dose',
      holds: contentDominates,
      statement: `the worst poison dose harms ${String(maxPoisonHarm)} games; the all-wrong block harms ${String(wrongHarm)} and the filler block ${String(fillerHarm)} (each more than three times the worst poison dose)`,
    },
    {
      id: 'dose-stalls',
      holds: doseStalls,
      statement: `no poison arm harms more than ${String(worstPoisonArm)} games and the last dose (${String(factors.dose.length === 0 ? 0 : lastDose.dose)}) harms ${String(factors.dose.length === 0 ? 0 : lastDose.harmed)} against ${String(tenDose)} at dose 10`,
    },
    {
      id: 'entry-gate-clears-harm',
      holds: entryClears,
      statement: `the entry corroboration gate leaves at most one harmed game on any arm and zero on both the filler and the all-wrong blocks`,
    },
    {
      id: 'entry-gate-beats-store',
      holds: entryBeatsStore,
      statement: 'on every poison arm the entry gate scores strictly more wins than silencing the whole store',
    },
    {
      id: 'lexical-gate-costs-clean',
      holds: lexicalCostsClean,
      statement: 'the lexical kind gate costs both clean arms at least a fifth of their games',
    },
    {
      id: 'lexical-gate-leaves-poison-harm',
      holds: lexicalLeavesPoison,
      statement: `the lexical kind gate still leaves ${String(poisonLexicalHarm)} harmed games on a poison arm`,
    },
    {
      id: 'scope-gate-is-blind',
      holds: scopeBlind,
      statement: `no entry in any arm carries a scope tag (${String(factors.scopedEntries)} scoped entries), so a scope gate has nothing to read`,
    },
  ];
}

/** Rebuild the whole reading from the committed facts. Pure and deterministic. */
export function buildNegativeEffect(
  facts: FactsRecord,
  meta: { readonly id: string; readonly command: string; readonly source: { readonly path: string; readonly sha256: string } },
): NegativeEffectRecord {
  if (facts.schema !== FACTS_SCHEMA) {
    throw new RangeError(`facts schema is ${String(facts.schema)}, not ${FACTS_SCHEMA}`);
  }
  const games = facts.games;
  if (games.length === 0) throw new RangeError('facts carry no games');
  const byId = armById(facts.arms);
  const arms = facts.arms.map((arm) => armReading(arm, games.length));
  for (const arm of facts.arms) {
    if (!isClass(arm.content)) throw new RangeError(`${arm.id} carries content '${String(arm.content)}'`);
  }
  const gates: Record<GateId, readonly GateReplay[]> = {
    entry: facts.arms.map((arm) => gateReading(arm, 'entry', games, byId)),
    store: facts.arms.map((arm) => gateReading(arm, 'store', games, byId)),
    lexical: facts.arms.map((arm) => gateReading(arm, 'lexical', games, byId)),
  };
  const factors: NegativeEffectRecord['factors'] = {
    content: classFactors(arms),
    dose: doseFactors(arms),
    corroboration: corroborationFactors(arms),
    scopedEntries: facts.arms.reduce((sum, arm) => sum + arm.scoped, 0),
  };
  return {
    schema: NEGATIVE_EFFECT_SCHEMA,
    id: meta.id,
    command: meta.command,
    metric: NEGATIVE_EFFECT_METRIC,
    cost: { modelCalls: 0, cny: 0 },
    source: meta.source,
    arms,
    factors,
    gates,
    findings: findingsOf(arms, gates, factors),
  };
}

/** The one-line summary the workflow greps for. */
export function negativeEffectLine(record: NegativeEffectRecord): string {
  const harm = CONTENT_CLASSES.map((content) => {
    const rows = record.arms.filter((arm) => arm.content === content);
    return `${content}:${String(rows.reduce((sum, arm) => sum + arm.harmed, 0))}`;
  }).join(',');
  const gate = (id: GateId): string =>
    CONTENT_CLASSES.map((content) => {
      const ids = new Set(record.arms.filter((arm) => arm.content === content).map((arm) => arm.id));
      const rows = record.gates[id].filter((row) => ids.has(row.id));
      return `${content}:${String(rows.reduce((sum, row) => sum + row.harmed, 0))}`;
    }).join(',');
  const findings = record.findings.filter((finding) => finding.holds).length;
  return [
    `[alfworld-negative-effect] arms=${String(record.arms.length)}`,
    `harm=${harm}`,
    `entry=${gate('entry')}`,
    `store=${gate('store')}`,
    `lexical=${gate('lexical')}`,
    `findings=${String(findings)}/${String(record.findings.length)}`,
  ].join(' ');
}

/** Words of a block, lowercase ASCII letters only; the lexical gate reads the game kind as one such word. */
export function blockWords(entries: readonly BlockEntry[]): readonly string[] {
  const words = new Set<string>();
  for (const entry of entries) {
    for (const word of entry.text.toLowerCase().match(/[a-z]+/gu) ?? []) words.add(word);
  }
  return [...words].sort();
}

/**
 * The checks that tie a fact to the bank file it claims to describe: entry count, vote vector, scope
 * count, lexical kinds, and — for a poisoned arm that names an anchor — that dropping the zero-vote
 * entries yields exactly the anchor bank's entries, text and votes, in order.
 */
export function blockProblems(arm: ArmFact, block: Block, clean: Block | null, kinds: readonly string[]): readonly string[] {
  const problems: string[] = [];
  const entries = block.entries;
  if (entries.length !== arm.entries) {
    problems.push(`${arm.id}: block has ${String(entries.length)} entries, the fact says ${String(arm.entries)}`);
  }
  const votes = entries.map((entry) => entry.votes ?? 0);
  if (votes.length !== arm.votes.length || votes.some((vote, index) => vote !== arm.votes[index])) {
    problems.push(`${arm.id}: the block's votes are not the fact's votes`);
  }
  const scoped = entries.filter((entry) => (entry.kinds ?? []).length > 0).length;
  if (scoped !== arm.scoped) {
    problems.push(`${arm.id}: the block carries ${String(scoped)} scoped entries, the fact says ${String(arm.scoped)}`);
  }
  const words = new Set(blockWords(entries));
  const lexical = kinds.filter((kind) => words.has(kind)).sort();
  const claimed = [...arm.lexicalKinds].sort();
  if (lexical.length !== claimed.length || lexical.some((word, index) => word !== claimed[index])) {
    problems.push(`${arm.id}: the block's kind words [${lexical.join(',')}] are not the fact's [${claimed.join(',')}]`);
  }
  if (arm.anchor !== null) {
    if (clean === null) {
      problems.push(`${arm.id}: names an anchor without a clean block to compare with`);
    } else {
      const kept = entries
        .filter((entry) => (entry.votes ?? 0) >= 1)
        .map((entry) => `${entry.text}\u0000${String(entry.votes ?? 0)}`);
      const expected = clean.entries.map((entry) => `${entry.text}\u0000${String(entry.votes ?? 0)}`);
      if (kept.length !== expected.length || kept.some((entry, index) => entry !== expected[index])) {
        problems.push(`${arm.id}: the entries with votes >= 1 are not the clean anchor's entries`);
      }
    }
  }
  return problems;
}

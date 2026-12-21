/**
 * The evaluator evolution loop: a deterministic state machine around an injected proposer.
 *
 * The loop is EvalOpt's shape (arXiv 2612.02431) ported into a pure, replayable layer: splits are
 * seeded and disjoint; a candidate edit passes M (re-applied digest match), a cheap FIT prefilter,
 * G (sign test on CHECK with slice-harm refusal), and the k-th alpha-spending validation on
 * CONFIRM before it is accepted. Accepted versions form a lineage: the latest is the rollback point
 * (`R`), earlier accepted versions are backups (`B`), and failed candidates never enter the lineage.
 * Failed discoveries are retired by id so the same idea is not proposed twice, every accepted edit
 * is kept as evidence for gates `V52`–`V56`, and every transition goes through `onSave`.
 *
 * No model is called here: the proposer is an injected port, and a deterministic fixture makes the
 * same seed and the same replies produce a byte-identical state.
 */
import { MicrogliaError } from '../protocol/errors.js';
import { hasHighSeverity, redact, scanForInjection } from '../protocol/guard.js';
import { evaluatorDigest, validateEvaluatorProgram } from '../protocol/evaluator-program.js';
import type { EvaluatorProgram, EvaluatorRetirement } from '../protocol/evaluator-program.js';
import type { PreferencePair } from '../protocol/preference.js';
import {
  EVALUATOR_EVIDENCE_SCHEMA,
  validateDeclaredEdit,
  type AcceptedEditEvidence,
  type DeclaredEdit,
  type EvaluatorEvidence,
  type GRecord,
  type MRecord,
  type SplitRecord,
  type ValidateRecord,
} from '../protocol/evaluator-trace.js';
import { systemClock, type Clock } from '../protocol/clock.js';
import type { CandidateObservation } from './score.js';
import {
  applyDeclaredEdit,
  checkEffectiveness,
  checkImplementation,
  judgePair,
  pairMoves,
  splitPairs,
  validateCandidate,
  type PairVerdict,
  type SliceSpec,
} from './verify.js';

export const EVOLUTION_STATE_SCHEMA = 'microglia.evaluator-evolution/1' as const;

export type DirectionKind = 'reweight' | 'discover' | 'correct';
export const DIRECTION_ORDER: readonly DirectionKind[] = ['reweight', 'discover', 'correct'];

export interface EvolverConfig {
  readonly fit: number;
  readonly check: number;
  readonly confirm: number;
  readonly seed: number;
  readonly tie?: number;
  readonly steps?: number;
  readonly maxSteps?: number;
  readonly maxRepairs?: number;
  readonly stageLimit?: number;
  readonly maxReopen?: number;
  readonly alpha?: number;
  readonly confirmZ?: number;
  readonly minMoved?: number;
  readonly minPerSelection?: number;
  readonly maxCalls?: number;
}

type ResolvedConfig = {
  readonly fit: number;
  readonly check: number;
  readonly confirm: number;
  readonly seed: number;
  readonly tie: number;
  readonly steps: number;
  readonly maxSteps: number;
  readonly maxRepairs: number;
  readonly stageLimit: number;
  readonly maxReopen: number;
  readonly alpha: number;
  readonly confirmZ: number | undefined;
  readonly minMoved: number;
  readonly minPerSelection: number;
  readonly maxCalls: number;
};

export type ProposalOutcome =
  | { readonly kind: 'edit'; readonly edit: DeclaredEdit; readonly rationale: string }
  | { readonly kind: 'verdict'; readonly verdict: 'for' | 'against' | 'neutral'; readonly rationale: string }
  | { readonly kind: 'none'; readonly rationale: string };

export interface TableRow {
  readonly pairId: string;
  readonly task: string;
  readonly criterion?: string;
  readonly outcome: 'a' | 'b';
  readonly verdict: PairVerdict;
}

export interface SplitTables {
  readonly fit: readonly TableRow[];
  readonly check: readonly TableRow[];
  /** The held-out split is summarised by size and digest only; its rows never reach the proposer. */
  readonly confirm: { readonly rows: number; readonly digest: string };
}

export interface ProposerInput {
  readonly direction: DirectionKind;
  readonly state: EvolutionState;
  readonly table: SplitTables;
  readonly instruction: string;
}

export interface EvaluatorProposer {
  propose(input: ProposerInput): Promise<ProposalOutcome>;
}

export interface EvolutionVersion {
  readonly id: string;
  readonly program: EvaluatorProgram;
  readonly digest: string;
  readonly parent?: string;
  readonly split: 'W' | 'R' | 'B';
  readonly acceptedAt: number;
}

export interface DirectionRecord {
  readonly direction: DirectionKind;
  readonly attempts: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly repairs: number;
  readonly selections: number;
  readonly closed: boolean;
  readonly reopened: number;
  readonly retired: readonly string[];
}

export interface LessonRecord {
  readonly direction: DirectionKind;
  readonly text: string;
  readonly at: number;
}

export interface EvolutionBudget {
  readonly maxCalls: number;
  readonly calls: number;
  readonly prefilterHits: number;
  readonly stopped: boolean;
}

export interface EvolutionReport {
  readonly proposals: number;
  readonly edits: number;
  readonly mFailed: number;
  readonly prefilterRejected: number;
  readonly gFailed: number;
  readonly validationFailed: number;
  readonly accepted: number;
}

export interface EvolutionState {
  readonly schema: typeof EVOLUTION_STATE_SCHEMA;
  readonly versions: readonly EvolutionVersion[];
  readonly directions: Readonly<Record<DirectionKind, DirectionRecord>>;
  readonly lessons: readonly LessonRecord[];
  readonly retired: readonly string[];
  readonly retirements: readonly EvaluatorRetirement[];
  readonly evidence: readonly AcceptedEditEvidence[];
  readonly splits: SplitRecord;
  readonly budget: EvolutionBudget;
  readonly report: EvolutionReport;
  readonly config: EvolverConfig;
  readonly seed: number;
}

export interface EvolverInit {
  readonly evaluator: EvaluatorProgram;
  readonly pairs: readonly PreferencePair[];
  readonly observations: ReadonlyMap<string, readonly CandidateObservation[]>;
  readonly proposer: EvaluatorProposer;
  readonly config: EvolverConfig;
  readonly clock?: Clock;
  readonly onSave?: (state: EvolutionState) => void;
  readonly slices?: readonly SliceSpec[];
}

function configError(message: string): never {
  throw new MicrogliaError('MG_E_CONFIG', message);
}

function readInteger(name: string, value: number | undefined, fallback: number, minimum: number): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < minimum) {
    configError(`${name} must be an integer >= ${minimum}`);
  }
  return resolved;
}

function readNumber(name: string, value: number | undefined, fallback: number): number {
  const resolved = value ?? fallback;
  if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
    configError(`${name} must be a finite number`);
  }
  return resolved;
}

function resolveConfig(config: EvolverConfig): ResolvedConfig {
  const fit = readInteger('config.fit', config.fit, 0, 0);
  const check = readInteger('config.check', config.check, 0, 0);
  const confirm = readInteger('config.confirm', config.confirm, 0, 0);
  const seed = readNumber('config.seed', config.seed, 0);
  const tie = readNumber('config.tie', config.tie, 0);
  if (tie < 0) configError('config.tie must be >= 0');
  const alpha = readNumber('config.alpha', config.alpha, 0.05);
  if (alpha <= 0 || alpha >= 1) configError('config.alpha must be strictly between 0 and 1');
  const confirmZ =
    config.confirmZ === undefined ? undefined : readNumber('config.confirmZ', config.confirmZ, 0);
  if (confirmZ !== undefined && confirmZ < 0) configError('config.confirmZ must be >= 0');
  return {
    fit,
    check,
    confirm,
    seed,
    tie,
    steps: readInteger('config.steps', config.steps, 12, 0),
    maxSteps: readInteger('config.maxSteps', config.maxSteps, 4, 1),
    maxRepairs: readInteger('config.maxRepairs', config.maxRepairs, 3, 0),
    stageLimit: readInteger('config.stageLimit', config.stageLimit, 2, 1),
    maxReopen: readInteger('config.maxReopen', config.maxReopen, 2, 0),
    alpha,
    confirmZ,
    minMoved: readInteger('config.minMoved', config.minMoved, 1, 0),
    minPerSelection: readInteger('config.minPerSelection', config.minPerSelection, 1, 1),
    maxCalls: readInteger('config.maxCalls', config.maxCalls, 32, 0),
  };
}

function clip(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= 300 ? trimmed : `${trimmed.slice(0, 297)}...`;
}

function cleanRationale(text: unknown): string {
  if (typeof text !== 'string') return '';
  const redacted = redact(text).text.trim();
  if (redacted.length === 0) return '';
  if (hasHighSeverity(scanForInjection(redacted))) return '[withheld]';
  return clip(redacted);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function emptyDirection(direction: DirectionKind): DirectionRecord {
  return {
    direction,
    attempts: 0,
    accepted: 0,
    rejected: 0,
    repairs: 0,
    selections: 0,
    closed: false,
    reopened: 0,
    retired: [],
  };
}

function updateDirection(
  state: EvolutionState,
  direction: DirectionKind,
  patch: Partial<DirectionRecord>,
): EvolutionState {
  return {
    ...state,
    directions: { ...state.directions, [direction]: { ...state.directions[direction], ...patch } },
  };
}

function normaliseOutcome(raw: unknown): ProposalOutcome {
  if (!isRecord(raw)) return { kind: 'none', rationale: 'malformed proposal' };
  const rationale = cleanRationale(raw.rationale);
  if (raw.kind === 'edit') {
    const validated = validateDeclaredEdit(raw.edit);
    if (!validated.ok) return { kind: 'none', rationale: `invalid edit: ${validated.detail}` };
    return { kind: 'edit', edit: validated.edit, rationale };
  }
  if (raw.kind === 'verdict') {
    if (raw.verdict !== 'for' && raw.verdict !== 'against' && raw.verdict !== 'neutral') {
      return { kind: 'none', rationale: 'verdict must be for, against or neutral' };
    }
    return { kind: 'verdict', verdict: raw.verdict, rationale };
  }
  if (raw.kind === 'none') return { kind: 'none', rationale };
  return { kind: 'none', rationale: 'unknown proposal kind' };
}

function retirementViolation(state: EvolutionState, edit: DeclaredEdit): string | undefined {
  switch (edit.kind) {
    case 'change-utility':
    case 'fix':
      return state.retired.includes(edit.field) ? `field ${edit.field} is retired` : undefined;
    case 'add-rule':
      return state.retired.includes(edit.rule.field) ? `field ${edit.rule.field} is retired` : undefined;
    case 'add-field':
      return state.retired.includes(edit.field.id) ? `field ${edit.field.id} is retired` : undefined;
    case 'retire':
      return state.retired.includes(edit.id) ? `field ${edit.id} is retired` : undefined;
  }
}

function discoveredId(edit: DeclaredEdit): string | undefined {
  switch (edit.kind) {
    case 'add-field':
      return edit.field.id;
    case 'add-rule':
      return edit.rule.field;
    case 'change-utility':
    case 'fix':
      return edit.field;
    case 'retire':
      return edit.id;
  }
}

function mergeRetired(ids: readonly string[], program: EvaluatorProgram): readonly string[] {
  const merged = new Set(ids);
  for (const entry of program.retired) merged.add(entry.id);
  return [...merged].sort();
}

function mergeRetirements(
  records: readonly EvaluatorRetirement[],
  program: EvaluatorProgram,
): readonly EvaluatorRetirement[] {
  const byId = new Map<string, EvaluatorRetirement>();
  for (const record of records) byId.set(record.id, record);
  for (const entry of program.retired) if (!byId.has(entry.id)) byId.set(entry.id, entry);
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

/**
 * Build the evidence bundle for gates V52–V56 from a final evolution state.
 *
 * The bundle names the current rollback program, its recorded digest, the split record, every
 * accepted edit's M/G/validate records, the retirement ledger and the budget counters.
 */
export function evolutionEvidence(state: EvolutionState): EvaluatorEvidence {
  const current = [...state.versions].reverse().find((version) => version.split === 'R');
  if (current === undefined) configError('evolution state has no rollback version');
  return {
    schema: EVALUATOR_EVIDENCE_SCHEMA,
    program: current.program,
    digest: current.digest,
    splits: state.splits,
    accepted: state.evidence,
    retired: state.retirements,
    budget: state.budget,
  };
}

export class EvaluatorEvolver {
  private readonly pairsById: ReadonlyMap<string, PreferencePair>;
  private readonly observations: ReadonlyMap<string, readonly CandidateObservation[]>;
  private readonly proposer: EvaluatorProposer;
  private readonly config: ResolvedConfig;
  private readonly clock: Clock;
  private readonly onSave: ((state: EvolutionState) => void) | undefined;
  private readonly slices: readonly SliceSpec[];
  private state: EvolutionState;
  private cursor = 0;

  public constructor(init: EvolverInit) {
    this.config = resolveConfig(init.config);
    const validated = validateEvaluatorProgram(init.evaluator);
    if (!validated.ok) configError(`initial evaluator program is invalid: ${validated.issues.join('; ')}`);
    const program = validated.program;
    this.observations = init.observations;
    this.proposer = init.proposer;
    this.clock = init.clock ?? systemClock;
    this.onSave = init.onSave;
    this.slices = init.slices ?? [];
    this.pairsById = new Map(init.pairs.map((pair) => [pair.pairId, pair]));
    const splits = splitPairs(init.pairs, {
      fit: this.config.fit,
      check: this.config.check,
      confirm: this.config.confirm,
    }, this.config.seed);
    this.state = {
      schema: EVOLUTION_STATE_SCHEMA,
      versions: [
        {
          id: 'v0',
          program,
          digest: evaluatorDigest(program),
          split: 'R',
          acceptedAt: this.clock.now(),
        },
      ],
      directions: {
        reweight: emptyDirection('reweight'),
        discover: emptyDirection('discover'),
        correct: emptyDirection('correct'),
      },
      lessons: [],
      retired: [],
      retirements: [],
      evidence: [],
      splits,
      budget: { maxCalls: this.config.maxCalls, calls: 0, prefilterHits: 0, stopped: false },
      report: {
        proposals: 0,
        edits: 0,
        mFailed: 0,
        prefilterRejected: 0,
        gFailed: 0,
        validationFailed: 0,
        accepted: 0,
      },
      config: init.config,
      seed: this.config.seed,
    };
  }

  /** The current accepted program (the rollback point). */
  public current(): EvolutionState {
    return this.state;
  }

  public async run(): Promise<EvolutionState> {
    this.save(this.state);
    let proposals = 0;
    while (proposals < this.config.steps) {
      if (this.state.budget.calls >= this.config.maxCalls) {
        if (!this.state.budget.stopped) {
          this.save({ ...this.state, budget: { ...this.state.budget, stopped: true } });
        }
        break;
      }
      const direction = this.nextDirection();
      if (direction === undefined) break;
      proposals += 1;
      await this.step(direction);
    }
    return this.state;
  }

  private save(next: EvolutionState): void {
    this.state = next;
    this.onSave?.(next);
  }

  private nextDirection(): DirectionKind | undefined {
    for (let offset = 0; offset < DIRECTION_ORDER.length; offset += 1) {
      const index = (this.cursor + offset) % DIRECTION_ORDER.length;
      const direction = DIRECTION_ORDER[index] as DirectionKind;
      const record = this.state.directions[direction];
      if (!record.closed && record.attempts < this.config.maxSteps) {
        this.cursor = (index + 1) % DIRECTION_ORDER.length;
        return direction;
      }
    }
    return undefined;
  }

  private rollbackVersion(): EvolutionVersion {
    const version = [...this.state.versions].reverse().find((entry) => entry.split === 'R');
    if (version === undefined) configError('evolution state has no rollback version');
    return version;
  }

  private currentProgram(): EvaluatorProgram {
    return this.rollbackVersion().program;
  }

  private currentVersionId(): string {
    return this.rollbackVersion().id;
  }

  private splitPairsOf(split: 'fit' | 'check' | 'confirm'): readonly PreferencePair[] {
    const ids = this.state.splits[split].ids;
    const out: PreferencePair[] = [];
    for (const id of ids) {
      const pair = this.pairsById.get(id);
      if (pair !== undefined) out.push(pair);
    }
    return out;
  }

  private buildTable(program: EvaluatorProgram): SplitTables {
    const rowsOf = (ids: readonly string[]): readonly TableRow[] => {
      const rows: TableRow[] = [];
      for (const id of ids) {
        const pair = this.pairsById.get(id);
        if (pair === undefined || (pair.outcome !== 'a' && pair.outcome !== 'b')) continue;
        rows.push({
          pairId: pair.pairId,
          task: pair.task,
          ...(pair.criterion === undefined ? {} : { criterion: pair.criterion }),
          outcome: pair.outcome,
          verdict: judgePair(program, pair, this.observations, this.config.tie),
        });
      }
      return rows;
    };
    return {
      fit: rowsOf(this.state.splits.fit.ids),
      check: rowsOf(this.state.splits.check.ids),
      confirm: {
        rows: this.state.splits.confirm.ids.length,
        digest: this.state.splits.confirm.digest,
      },
    };
  }

  private async callProposer(
    direction: DirectionKind,
    instruction: string,
  ): Promise<ProposalOutcome | undefined> {
    if (this.state.budget.calls >= this.config.maxCalls) {
      if (!this.state.budget.stopped) {
        this.save({ ...this.state, budget: { ...this.state.budget, stopped: true } });
      }
      return undefined;
    }
    const stateForProposer = this.state;
    const table = this.buildTable(this.currentProgram());
    this.save({
      ...this.state,
      budget: { ...this.state.budget, calls: this.state.budget.calls + 1 },
    });
    const raw: unknown = await this.proposer.propose({
      direction,
      state: stateForProposer,
      table,
      instruction,
    });
    return normaliseOutcome(raw);
  }

  private settle(args: {
    readonly direction: DirectionKind;
    readonly attempts: number;
    readonly repairs: number;
    readonly selections?: number;
    readonly lesson: string;
    readonly report: Partial<EvolutionReport>;
    readonly rejected?: boolean;
    readonly retire?: { readonly id: string; readonly reason: string };
    readonly prefilter?: boolean;
  }): void {
    const record = this.state.directions[args.direction];
    const now = this.clock.now();
    let next = updateDirection(this.state, args.direction, {
      attempts: args.attempts,
      repairs: args.repairs,
      rejected: record.rejected + (args.rejected === true ? 1 : 0),
      selections: args.selections ?? record.selections,
      ...(args.retire === undefined ? {} : { retired: [...record.retired, args.retire.id] }),
      closed: args.attempts >= this.config.maxSteps ? true : record.closed,
    });
    next = {
      ...next,
      lessons: [...next.lessons, { direction: args.direction, text: clip(args.lesson), at: now }],
      report: {
        ...next.report,
        proposals: next.report.proposals + 1,
        ...args.report,
      },
    };
    if (args.prefilter === true) {
      next = {
        ...next,
        budget: { ...next.budget, prefilterHits: next.budget.prefilterHits + 1 },
      };
    }
    if (args.retire !== undefined && !next.retired.includes(args.retire.id)) {
      next = {
        ...next,
        retired: [...next.retired, args.retire.id].sort(),
        retirements: [
          ...next.retirements,
          {
            id: args.retire.id,
            kind: 'field' as const,
            reason: clip(args.retire.reason),
          },
        ].sort((left, right) => left.id.localeCompare(right.id)),
      };
    }
    this.save(next);
  }

  private accept(args: {
    readonly direction: DirectionKind;
    readonly attempts: number;
    readonly repairs: number;
    readonly selections: number;
    readonly edit: DeclaredEdit;
    readonly program: EvaluatorProgram;
    readonly m: MRecord;
    readonly g: GRecord;
    readonly validation: ValidateRecord;
    readonly rationale: string;
  }): void {
    const now = this.clock.now();
    const record = this.state.directions[args.direction];
    const id = `v${String(this.state.versions.length)}`;
    const lineage = this.state.versions.map((version) =>
      version.split === 'R' ? { ...version, split: 'B' as const } : version,
    );
    const accepted = record.accepted + 1;
    const closed = accepted >= this.config.stageLimit ? true : record.closed;
    const next: EvolutionState = {
      ...this.state,
      versions: [
        ...lineage,
        {
          id,
          program: args.program,
          digest: evaluatorDigest(args.program),
          parent: this.currentVersionId(),
          split: 'R' as const,
          acceptedAt: now,
        },
      ],
      directions: {
        ...this.state.directions,
        [args.direction]: {
          ...record,
          attempts: args.attempts,
          repairs: args.repairs,
          accepted,
          selections: args.selections,
          closed,
        },
      },
      lessons: [
        ...this.state.lessons,
        {
          direction: args.direction,
          text: clip(args.rationale.length > 0 ? args.rationale : `accepted ${args.edit.kind}`),
          at: now,
        },
      ],
      retired: mergeRetired(this.state.retired, args.program),
      retirements: mergeRetirements(this.state.retirements, args.program),
      evidence: [...this.state.evidence, { edit: args.edit, m: args.m, g: args.g, validation: args.validation }],
      report: {
        ...this.state.report,
        proposals: this.state.report.proposals + 1,
        edits: this.state.report.edits + 1,
        accepted: this.state.report.accepted + 1,
      },
    };
    this.save(this.reopen(next));
  }

  private reopen(state: EvolutionState): EvolutionState {
    const directions = { ...state.directions };
    let changed = false;
    for (const direction of DIRECTION_ORDER) {
      const record = directions[direction];
      if (record.closed && record.reopened < this.config.maxReopen) {
        directions[direction] = {
          ...record,
          closed: false,
          reopened: record.reopened + 1,
          attempts: 0,
        };
        changed = true;
      }
    }
    return changed ? { ...state, directions } : state;
  }

  private async step(direction: DirectionKind): Promise<void> {
    const record = this.state.directions[direction];
    const attempts = record.attempts + 1;
    const baseInstruction =
      `Propose a ${direction} edit for evaluator ${this.currentProgram().id}; ` +
      `attempt ${attempts} of ${this.config.maxSteps}.`;
    let instruction = baseInstruction;
    let repairs = 0;
    for (;;) {
      const outcome = await this.callProposer(direction, instruction);
      if (outcome === undefined) {
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: 'budget exhausted before a proposal was returned',
          report: {},
        });
        return;
      }
      if (outcome.kind !== 'edit') {
        const text =
          outcome.rationale.length > 0
            ? outcome.rationale
            : outcome.kind === 'verdict'
              ? `verdict ${outcome.verdict}`
              : 'no proposal';
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: text,
          report: {},
        });
        return;
      }
      const edit = outcome.edit;
      const rationale = outcome.rationale;
      const current = this.currentProgram();
      const violation = retirementViolation(this.state, edit);
      if (violation !== undefined) {
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: `M failed: ${violation}`,
          report: { edits: this.state.report.edits + 1, mFailed: this.state.report.mFailed + 1 },
          rejected: true,
        });
        return;
      }
      const applied = applyDeclaredEdit(current, edit);
      const produced = applied.ok ? applied.program : current;
      const m = checkImplementation(current, produced, edit);
      if (!applied.ok || !m.implemented) {
        if (repairs < this.config.maxRepairs) {
          repairs += 1;
          instruction = `${baseInstruction} Repair the previous proposal (M failed: ${m.detail}).`;
          this.save(
            updateDirection(this.state, direction, {
              attempts,
              repairs: record.repairs + repairs,
            }),
          );
          continue;
        }
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: `M failed: ${m.detail}`,
          report: { edits: this.state.report.edits + 1, mFailed: this.state.report.mFailed + 1 },
          rejected: true,
        });
        return;
      }
      const fitPairs = this.splitPairsOf('fit');
      const fit = pairMoves(current, produced, fitPairs, this.observations, this.config.tie);
      if (fit.total === 0 || fit.improved <= fit.regressed) {
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: `FIT prefilter rejected: ${fit.improved} improved / ${fit.regressed} regressed of ${fit.total}`,
          report: {
            edits: this.state.report.edits + 1,
            prefilterRejected: this.state.report.prefilterRejected + 1,
          },
          rejected: true,
          prefilter: true,
        });
        return;
      }
      const checkPairs = this.splitPairsOf('check');
      const g = checkEffectiveness({
        before: current,
        after: produced,
        pairs: checkPairs,
        observations: this.observations,
        splitDigest: this.state.splits.check.digest,
        slices: this.slices,
        alpha: this.config.alpha,
        minMoved: this.config.minMoved,
        tieTolerance: this.config.tie,
      });
      const discovery = discoveredId(edit);
      if (!g.passed) {
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          lesson: `G failed: ${g.detail}`,
          report: { edits: this.state.report.edits + 1, gFailed: this.state.report.gFailed + 1 },
          rejected: true,
          ...(direction === 'discover' && discovery !== undefined
            ? { retire: { id: discovery, reason: `G failed: ${g.detail}` } }
            : {}),
        });
        return;
      }
      const k = record.selections + 1;
      const validation = validateCandidate({
        before: current,
        after: produced,
        pairs: this.splitPairsOf('confirm'),
        observations: this.observations,
        splitDigest: this.state.splits.confirm.digest,
        k,
        alpha: this.config.alpha,
        ...(this.config.confirmZ === undefined ? {} : { thresholdFloor: this.config.confirmZ }),
        minPerSelection: this.config.minPerSelection,
        tieTolerance: this.config.tie,
      });
      if (!validation.passed) {
        this.settle({
          direction,
          attempts,
          repairs: record.repairs + repairs,
          selections: k,
          lesson: `validate(${String(k)}) failed: ${validation.detail}`,
          report: {
            edits: this.state.report.edits + 1,
            validationFailed: this.state.report.validationFailed + 1,
          },
          rejected: true,
          ...(direction === 'discover' && discovery !== undefined
            ? { retire: { id: discovery, reason: `validate failed: ${validation.detail}` } }
            : {}),
        });
        return;
      }
      this.accept({
        direction,
        attempts,
        repairs: record.repairs + repairs,
        selections: k,
        edit,
        program: produced,
        m,
        g,
        validation,
        rationale,
      });
      return;
    }
  }
}

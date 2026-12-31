/**
 * R499 — repair of the LongMemEval-S judge tail, measured on stored judges.
 *
 * R498 audited the ten committed LongMemEval-S arms and found 49 arm-tasks whose judge call
 * returned an empty reply at `completionTokens = 512`: the endpoint's default thinking block
 * consumed the whole allowance, `parseJudgeVerdict('')` stored `unparsed`, and the harness scored
 * the task `correct: false`. This module is the readback half of the repair: it turns the stored
 * candidate answers back into the exact judge prompts of those items plus a deterministic control
 * sample, and it summarises the replies of two candidate repairs:
 *
 *   - `thinking-off-512`: the same 512-token cap with the provider's explicit disable switch;
 *   - `thinking-on-2048`: the endpoint's default thinking mode with 2048 completion tokens.
 *
 * The controls are the point of the design. A method that resolves tail items by changing how the
 * judge decides ordinary items is a new judge, not a repair, so each arm contributes its smallest
 * non-tail `yes` item and its smallest non-tail `no` item, and a method is only preferred when it
 * clears both the tail-resolution gate and the control-agreement gate. Everything derived —
 * verdict per reply, per-item bill, method summaries, repaired board, decision — is recomputed
 * from the stored replies, usage and band, so the replay in CI checks the record without a key.
 */
import { createHash } from 'node:crypto';
import { billOf, type RateBand, type TokenUsage } from './cost.js';
import {
  CNY_PER_USD,
  parseJudgeVerdict,
  type JudgeVerdict,
} from './memory-lane-dispatch.js';

export const JUDGE_REPAIR_SCHEMA = 'microglia.judge-tail-repair/1';
export const JUDGE_REPAIR_METRIC =
  'judge-tail-repair@tail-resolution-and-control-agreement@deepseek-flash/1';

/** The two candidate repairs, in preference order: the cheaper method is listed first. */
export const REPAIR_METHODS = ['thinking-off-512', 'thinking-on-2048'] as const;
export type RepairMethod = (typeof REPAIR_METHODS)[number];

/** Completion allowance sent with each method. */
export const REPAIR_METHOD_MAX_TOKENS: Readonly<Record<RepairMethod, number>> = {
  'thinking-off-512': 512,
  'thinking-on-2048': 2048,
};

/**
 * The thinking argument of each method. `undefined` leaves the field unset, which is the endpoint
 * default every earlier LongMemEval-S record ran under; `'off'` sends the provider's disable switch.
 */
export const REPAIR_METHOD_THINKING: Readonly<Record<RepairMethod, 'off' | undefined>> = {
  'thinking-off-512': 'off',
  'thinking-on-2048': undefined,
};

/** Gates fixed in `prereg/R499-judge-tail-repair.md` before the first paid call. */
export const JUDGE_REPAIR_CONFIG = {
  tailResolutionGate: 0.8,
  controlAgreementGate: 0.9,
  callsCeiling: 160,
  cnyCeiling: 0.2,
} as const;

/** The judge completion allowance whose exhaustion produced the tail (R498). */
export const JUDGE_TAIL_CAP_TOKENS = 512;

export const JUDGE_REPAIR_LIMITATIONS: readonly string[] = [
  'the tail set is the 49 arm-tasks R498 classified, not a fresh judge sample; the controls are 20 non-tail items (one yes and one no per arm)',
  'two repair methods are compared on the same rebuilt prompts; no third judge model is bought in this round',
  'the repaired board applies the preferred method to stored tail items only; non-tail verdicts are carried unchanged',
  'control agreement is a point estimate over 20 items; a flip is reported per item, not with an interval',
  'the judge model is the deepseek-flash deployment named in R496, not the official LongMemEval gpt-4o judge',
  'the record is a re-judgement of stored answers, not a new memory run; no memory arm is dispatched here',
];

export type RepairSourceItem = {
  readonly id: string;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict;
  readonly judgeReply: string;
  readonly judgeCompletionTokens: number;
  readonly judgePromptSha256: string;
  readonly candidate: string;
};

export type RepairSource = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly tasks: number;
  readonly storedYes: number;
  readonly items: readonly RepairSourceItem[];
};

export type RepairPlannedItem = {
  readonly arm: string;
  readonly taskId: string;
  readonly kind: 'tail' | 'control';
  readonly storedVerdict: JudgeVerdict;
  readonly promptSha256: string;
  readonly candidate: string;
};

/** Same predicate R498 used for the tail: an unparsed verdict with an empty reply at the 512 cap. */
export function isJudgeTailItem(item: RepairSourceItem): boolean {
  return (
    item.judgeVerdict === 'unparsed' &&
    item.parsed &&
    item.judgeReply === '' &&
    item.judgeCompletionTokens === JUDGE_TAIL_CAP_TOKENS
  );
}

function byTaskId(left: { readonly id: string }, right: { readonly id: string }): number {
  return left.id < right.id ? -1 : 1;
}

/**
 * The repair plan: every tail item of every source, then one yes and one no control per source.
 *
 * The plan is a pure function of the sources, so the paid run and a rehearsal offline select the
 * same 49 + 20 item-arm pairs. A source with no non-tail yes or no item is refused rather than
 * silently contributing fewer controls, because the control denominator is the agreement gate.
 */
export function planJudgeTailRepair(sources: readonly RepairSource[]): readonly RepairPlannedItem[] {
  if (sources.length === 0) throw new RangeError('judge repair: at least one source is required');
  const arms = new Set<string>();
  const plan: RepairPlannedItem[] = [];
  for (const source of sources) {
    if (arms.has(source.id)) throw new RangeError(`judge repair: duplicate source arm ${source.id}`);
    arms.add(source.id);
    if (!Number.isInteger(source.tasks) || source.tasks < 1) {
      throw new RangeError(`judge repair: source ${source.id} has an invalid task count`);
    }
    const seen = new Set<string>();
    for (const item of source.items) {
      if (seen.has(item.id)) throw new RangeError(`judge repair: duplicate task ${item.id} in ${source.id}`);
      seen.add(item.id);
    }
    const tails = source.items.filter(isJudgeTailItem).sort(byTaskId);
    for (const tail of tails) {
      plan.push({
        arm: source.id,
        taskId: tail.id,
        kind: 'tail',
        storedVerdict: tail.judgeVerdict,
        promptSha256: tail.judgePromptSha256,
        candidate: tail.candidate,
      });
    }
    const nonTail = source.items.filter((item) => !isJudgeTailItem(item));
    for (const verdict of ['yes', 'no'] as const) {
      const control = nonTail.filter((item) => item.judgeVerdict === verdict).sort(byTaskId)[0];
      if (control === undefined) {
        throw new RangeError(`judge repair: source ${source.id} has no non-tail ${verdict} control`);
      }
      plan.push({
        arm: source.id,
        taskId: control.id,
        kind: 'control',
        storedVerdict: verdict,
        promptSha256: control.judgePromptSha256,
        candidate: control.candidate,
      });
    }
  }
  return plan;
}

export type RepairArmRecord = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly tasks: number;
  readonly storedYes: number;
  readonly tails: number;
  readonly controls: number;
};

export type RepairPair = {
  readonly primary: string;
  readonly treatment: string;
};

export type RepairItemInput = {
  readonly arm: string;
  readonly taskId: string;
  readonly kind: 'tail' | 'control';
  readonly storedVerdict: JudgeVerdict;
  readonly method: RepairMethod;
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RepairItemRecord = RepairItemInput & {
  readonly verdict: JudgeVerdict;
  readonly usd: number;
  readonly cny: number;
};

export type RepairMethodSummary = {
  readonly method: RepairMethod;
  readonly calls: number;
  readonly cny: number;
  readonly tailItems: number;
  readonly tailYes: number;
  readonly tailNo: number;
  readonly tailUnparsed: number;
  readonly tailResolved: number;
  readonly tailResolution: number;
  readonly controlItems: number;
  readonly controlAgree: number;
  readonly controlDisagree: number;
  readonly controlAgreement: number;
  readonly controlFlips: readonly {
    readonly arm: string;
    readonly taskId: string;
    readonly stored: 'yes' | 'no';
    readonly repaired: JudgeVerdict;
  }[];
};

export type RepairRepairedArm = {
  readonly id: string;
  readonly arm: string;
  readonly storedCorrect: number;
  readonly tailYes: number;
  readonly repairedCorrect: number;
  readonly repairedAccuracyPp: number;
};

export type RepairRepairedPair = {
  readonly primary: string;
  readonly treatment: string;
  readonly baselineStored: number;
  readonly treatmentStored: number;
  readonly deltaStoredPp: number;
  readonly baselineRepaired: number;
  readonly treatmentRepaired: number;
  readonly deltaRepairedPp: number;
};

export type RepairVerdict = {
  readonly tailResolutionA: boolean;
  readonly tailResolutionB: boolean;
  readonly controlAgreementA: boolean;
  readonly controlAgreementB: boolean;
  readonly prefer: RepairMethod | 'none';
  readonly repairRecommended: boolean;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type JudgeTailRepairInput = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly sources: readonly RepairArmRecord[];
  readonly pair: RepairPair;
  readonly items: readonly RepairItemInput[];
};

export type JudgeTailRepairRecord = {
  readonly schema: typeof JUDGE_REPAIR_SCHEMA;
  readonly metric: typeof JUDGE_REPAIR_METRIC;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly config: typeof JUDGE_REPAIR_CONFIG;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly sources: readonly RepairArmRecord[];
  readonly pair: RepairPair;
  readonly items: readonly RepairItemRecord[];
  readonly methods: readonly RepairMethodSummary[];
  readonly repaired: {
    readonly arms: readonly RepairRepairedArm[];
    readonly pair: RepairRepairedPair;
  };
  readonly verdict: RepairVerdict;
  readonly cost: { readonly calls: number; readonly cny: number };
  readonly limitations: readonly string[];
};

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1_000_000) / 1_000_000;
}

function accuracyPp(correct: number, tasks: number): number {
  return Math.round((correct / tasks) * 1_000_000) / 10_000;
}

function billOfItem(item: RepairItemInput, model: string): { readonly usd: number; readonly cny: number } {
  const banded =
    item.band === 'peak'
      ? { peak: item.usage, off_peak: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }
      : { peak: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 }, off_peak: item.usage };
  const usd = billOf(banded, model).usd;
  return { usd, cny: round6(usd * CNY_PER_USD) };
}

function itemKey(item: { readonly arm: string; readonly taskId: string; readonly method: string }): string {
  return `${item.arm}\u0000${item.taskId}\u0000${item.method}`;
}

function checkArmCoverage(
  arms: readonly RepairArmRecord[],
  items: readonly RepairItemRecord[],
): void {
  for (const arm of arms) {
    for (const method of REPAIR_METHODS) {
      const ofArm = items.filter((item) => item.arm === arm.id && item.method === method);
      const tails = ofArm.filter((item) => item.kind === 'tail');
      const controls = ofArm.filter((item) => item.kind === 'control');
      if (tails.length !== arm.tails) {
        throw new RangeError(`judge repair: arm ${arm.id} method ${method} tail count disagrees with its plan`);
      }
      if (controls.length !== arm.controls) {
        throw new RangeError(`judge repair: arm ${arm.id} method ${method} control count disagrees with its plan`);
      }
      const signature = controls
        .map((item) => item.storedVerdict)
        .sort()
        .join(',');
      if (signature !== 'no,yes') {
        throw new RangeError(`judge repair: arm ${arm.id} method ${method} needs one yes and one no control`);
      }
    }
  }
}

function methodSummary(
  method: RepairMethod,
  items: readonly RepairItemRecord[],
): RepairMethodSummary {
  const mine = items.filter((item) => item.method === method);
  const tails = mine.filter((item) => item.kind === 'tail');
  const tailYes = tails.filter((item) => item.verdict === 'yes').length;
  const tailNo = tails.filter((item) => item.verdict === 'no').length;
  const tailUnparsed = tails.length - tailYes - tailNo;
  const controls = mine.filter((item) => item.kind === 'control');
  const controlFlips = controls
    .filter((item) => item.verdict !== item.storedVerdict)
    .map((item) => ({
      arm: item.arm,
      taskId: item.taskId,
      stored: item.storedVerdict as 'yes' | 'no',
      repaired: item.verdict,
    }));
  const controlAgree = controls.length - controlFlips.length;
  return {
    method,
    calls: mine.reduce((sum, item) => sum + item.calls, 0),
    cny: round6(mine.reduce((sum, item) => sum + item.cny, 0)),
    tailItems: tails.length,
    tailYes,
    tailNo,
    tailUnparsed,
    tailResolved: tailYes + tailNo,
    tailResolution: ratio(tailYes + tailNo, tails.length),
    controlItems: controls.length,
    controlAgree,
    controlDisagree: controlFlips.length,
    controlAgreement: ratio(controlAgree, controls.length),
    controlFlips,
  };
}

/**
 * Build the record from the raw replies. Every guard here refuses a half-written or hand-edited
 * input: an arm that is not in the plan, a duplicated item, a tail that is not unparsed, a control
 * that is not yes/no, an arm whose item counts disagree with its plan, or a pair that is not two
 * different planned arms.
 */
export function buildJudgeTailRepair(input: JudgeTailRepairInput): JudgeTailRepairRecord {
  const armIds = new Set<string>();
  for (const arm of input.sources) {
    if (armIds.has(arm.id)) throw new RangeError(`judge repair: duplicate arm ${arm.id}`);
    armIds.add(arm.id);
  }
  if (!armIds.has(input.pair.primary) || !armIds.has(input.pair.treatment) || input.pair.primary === input.pair.treatment) {
    throw new RangeError('judge repair: pair must name two different planned arms');
  }
  const items: RepairItemRecord[] = [];
  const keys = new Set<string>();
  for (const raw of input.items) {
    if (!armIds.has(raw.arm)) throw new RangeError(`judge repair: item arm ${raw.arm} is not planned`);
    if (!REPAIR_METHODS.includes(raw.method)) throw new RangeError(`judge repair: unknown method ${raw.method}`);
    const key = itemKey(raw);
    if (keys.has(key)) throw new RangeError(`judge repair: duplicate item ${key}`);
    keys.add(key);
    if (raw.kind === 'tail' && raw.storedVerdict !== 'unparsed') {
      throw new RangeError(`judge repair: tail item ${raw.taskId} must be stored unparsed`);
    }
    if (raw.kind === 'control' && raw.storedVerdict !== 'yes' && raw.storedVerdict !== 'no') {
      throw new RangeError(`judge repair: control item ${raw.taskId} must be stored yes or no`);
    }
    const bill = billOfItem(raw, input.model);
    items.push({ ...raw, verdict: parseJudgeVerdict(raw.reply), usd: bill.usd, cny: bill.cny });
  }
  checkArmCoverage(input.sources, items);
  const methods = REPAIR_METHODS.map((method) => methodSummary(method, items));
  const a = methods[0] as RepairMethodSummary;
  const b = methods[1] as RepairMethodSummary;
  const tailResolutionA = a.tailResolution >= JUDGE_REPAIR_CONFIG.tailResolutionGate;
  const tailResolutionB = b.tailResolution >= JUDGE_REPAIR_CONFIG.tailResolutionGate;
  const controlAgreementA = a.controlAgreement >= JUDGE_REPAIR_CONFIG.controlAgreementGate;
  const controlAgreementB = b.controlAgreement >= JUDGE_REPAIR_CONFIG.controlAgreementGate;
  const prefer: RepairVerdict['prefer'] =
    tailResolutionA && controlAgreementA
      ? 'thinking-off-512'
      : tailResolutionB && controlAgreementB
        ? 'thinking-on-2048'
        : 'none';
  const repairRecommended = prefer !== 'none';
  const reason =
    `tail resolution A ${a.tailResolved}/${a.tailItems} (${a.tailResolution}) gate ${JUDGE_REPAIR_CONFIG.tailResolutionGate}, ` +
    `B ${b.tailResolved}/${b.tailItems} (${b.tailResolution}); control agreement A ${a.controlAgree}/${a.controlItems} ` +
    `(${a.controlAgreement}), B ${b.controlAgree}/${b.controlItems} (${b.controlAgreement}) gate ` +
    `${JUDGE_REPAIR_CONFIG.controlAgreementGate}; prefer ${prefer}; no memory arm dispatched`;
  const repairedArms: RepairRepairedArm[] = input.sources.map((arm) => {
    const tailYes =
      prefer === 'none'
        ? 0
        : items.filter(
            (item) => item.arm === arm.id && item.kind === 'tail' && item.method === prefer && item.verdict === 'yes',
          ).length;
    const repairedCorrect = arm.storedYes + tailYes;
    return {
      id: arm.id,
      arm: arm.arm,
      storedCorrect: arm.storedYes,
      tailYes,
      repairedCorrect,
      repairedAccuracyPp: accuracyPp(repairedCorrect, arm.tasks),
    };
  });
  const primaryArm = input.sources.find((arm) => arm.id === input.pair.primary) as RepairArmRecord;
  const treatmentArm = input.sources.find((arm) => arm.id === input.pair.treatment) as RepairArmRecord;
  const primaryRepaired = repairedArms.find((arm) => arm.id === input.pair.primary) as RepairRepairedArm;
  const treatmentRepaired = repairedArms.find((arm) => arm.id === input.pair.treatment) as RepairRepairedArm;
  const deltaStoredPp = accuracyPp(treatmentArm.storedYes - primaryArm.storedYes, treatmentArm.tasks);
  const deltaRepairedPp = accuracyPp(
    treatmentRepaired.repairedCorrect - primaryRepaired.repairedCorrect,
    treatmentArm.tasks,
  );
  const calls = items.reduce((sum, item) => sum + item.calls, 0);
  const cny = round6(items.reduce((sum, item) => sum + item.cny, 0));
  return {
    schema: JUDGE_REPAIR_SCHEMA,
    metric: JUDGE_REPAIR_METRIC,
    model: input.model,
    ceiling: { ...input.ceiling },
    config: JUDGE_REPAIR_CONFIG,
    stop: input.stop,
    sources: input.sources.map((arm) => ({ ...arm })),
    pair: { ...input.pair },
    items,
    methods,
    repaired: {
      arms: repairedArms,
      pair: {
        primary: input.pair.primary,
        treatment: input.pair.treatment,
        baselineStored: primaryArm.storedYes,
        treatmentStored: treatmentArm.storedYes,
        deltaStoredPp,
        baselineRepaired: primaryRepaired.repairedCorrect,
        treatmentRepaired: treatmentRepaired.repairedCorrect,
        deltaRepairedPp,
      },
    },
    verdict: {
      tailResolutionA,
      tailResolutionB,
      controlAgreementA,
      controlAgreementB,
      prefer,
      repairRecommended,
      dispatchRecommended: false,
      reason,
    },
    cost: { calls, cny },
    limitations: JUDGE_REPAIR_LIMITATIONS,
  };
}

function rawItemOf(item: RepairItemRecord): RepairItemInput {
  return {
    arm: item.arm,
    taskId: item.taskId,
    kind: item.kind,
    storedVerdict: item.storedVerdict,
    method: item.method,
    promptSha256: item.promptSha256,
    reply: item.reply,
    usage: item.usage,
    band: item.band,
    calls: item.calls,
  };
}

/** Recompute the whole record from its stored replies, usage and band; refuses any drift. */
export function replayJudgeTailRepair(record: JudgeTailRepairRecord): JudgeTailRepairRecord {
  const rebuilt = buildJudgeTailRepair({
    model: record.model,
    ceiling: record.ceiling,
    stop: record.stop,
    sources: record.sources,
    pair: record.pair,
    items: record.items.map(rawItemOf),
  });
  if (JSON.stringify(rebuilt) !== JSON.stringify(record)) {
    throw new RangeError('judge repair: replay does not reproduce the stored record');
  }
  return rebuilt;
}

/** The readback lines: one per method, the repaired claimed arm and the pair, then the verdict. */
export function judgeRepairLines(record: JudgeTailRepairRecord): readonly string[] {
  const claimed = record.repaired.arms.find((arm) => arm.id === record.pair.treatment) as RepairRepairedArm;
  const pair = record.repaired.pair;
  return [
    `metric ${record.metric}`,
    `cost calls ${record.cost.calls} cny ${record.cost.cny.toFixed(2)} ceiling ${record.ceiling.calls}/${record.ceiling.cny.toFixed(2)} stop ${record.stop}`,
    ...record.methods.map(
      (method) =>
        `method ${method.method} tails resolved ${method.tailResolved}/${method.tailItems} yes ${method.tailYes} no ${method.tailNo} ` +
        `unparsed ${method.tailUnparsed} controls agree ${method.controlAgree}/${method.controlItems} flips ${method.controlDisagree} ` +
        `cny ${method.cny.toFixed(4)}`,
    ),
    `repaired ${claimed.id} ${claimed.storedCorrect} -> ${claimed.repairedCorrect} (+${claimed.tailYes} tail yes) ${claimed.repairedAccuracyPp} pp`,
    `pair ${pair.primary} -> ${pair.treatment} stored ${pair.baselineStored} -> ${pair.treatmentStored} (${pair.deltaStoredPp} pp) repaired ${pair.baselineRepaired} -> ${pair.treatmentRepaired} (${pair.deltaRepairedPp} pp)`,
    `verdict prefer ${record.verdict.prefer} repairRecommended ${record.verdict.repairRecommended} reason: ${record.verdict.reason}`,
  ];
}

/** The sha256 of a rebuilt prompt; the CLI compares it with the stored `judge.promptSha256`. */
export function promptSha256(prompt: string): string {
  return createHash('sha256').update(prompt, 'utf8').digest('hex');
}

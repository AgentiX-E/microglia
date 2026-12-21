/**
 * Proposal assembly and parsing for the evolution loop.
 *
 * The proposer is a port: `createProviderProposer` wraps any object with a `complete` method that
 * has the same shape as the transport `LlmProvider` contract, resolved by the host through
 * `@agentix-e/microglia/transport` (this layer never imports that subpath, so the dependency edge
 * stays downward). Prompt assembly shows the proposer the FIT and CHECK tables and the CONFIRM
 * digest only — held-out rows never reach it — and every free-text cell is redacted and scanned for
 * instruction-like text before it is rendered. A reply that is not valid JSON, names an unknown
 * edit, or carries flagged text is refused as a no-op with a written reason, never coerced.
 */
import { MicrogliaError } from '../protocol/errors.js';
import { hasHighSeverity, redact, scanForInjection } from '../protocol/guard.js';
import { validateDeclaredEdit, type DeclaredEdit } from '../protocol/evaluator-trace.js';
import type { ProposalOutcome, ProposerInput, EvaluatorProposer, TableRow } from './evolve.js';

export type ProposalModelRequest = {
  readonly prompt: string;
  readonly system?: string;
  readonly maxTokens?: number;
  readonly temperature?: number;
};

export type ProposalModelResponse = {
  readonly text: string;
  readonly tokens?: number;
  readonly model: string;
};

/** Structurally identical to the transport `LlmProvider`, so a resolved provider can be passed in. */
export interface ProposalModelProvider {
  readonly id: string;
  complete(request: ProposalModelRequest): Promise<ProposalModelResponse>;
}

export interface ProviderProposerOptions {
  readonly provider: ProposalModelProvider | undefined;
  readonly system?: string;
  readonly maxTokens?: number;
  readonly temperature?: number;
}

const MAX_ROWS = 25;
const MAX_LESSONS = 5;
const MAX_RATIONALE = 300;

function safeText(value: string, max = 160): string {
  const redacted = redact(value).text.trim();
  if (redacted.length === 0) return '-';
  if (hasHighSeverity(scanForInjection(redacted))) return '[withheld]';
  return redacted.length <= max ? redacted : `${redacted.slice(0, max - 3)}...`;
}

function rowLine(row: TableRow): string {
  const criterion = row.criterion === undefined ? '' : ` criterion=${safeText(row.criterion, 60)}`;
  return `- ${row.pairId} task=${safeText(row.task, 60)}${criterion} label=${row.outcome} verdict=${row.verdict}`;
}

function tableLines(name: string, rows: readonly TableRow[]): string {
  if (rows.length === 0) return `${name}: (no decisive rows)`;
  const shown = rows.slice(0, MAX_ROWS).map(rowLine);
  if (rows.length > MAX_ROWS) shown.push(`- ... ${String(rows.length - MAX_ROWS)} more row(s)`);
  return `${name} (${String(rows.length)} rows):\n${shown.join('\n')}`;
}

/** Render the deterministic proposal prompt; the same input always produces the same bytes. */
export function buildProposalPrompt(input: ProposerInput): string {
  const version = input.state.versions.filter((entry) => entry.split === 'R').at(-1);
  const programId = version?.program.id ?? 'unknown';
  const digest = version?.digest ?? 'unknown';
  const lessons = input.state.lessons.slice(-MAX_LESSONS);
  const lessonLines =
    lessons.length === 0
      ? 'Lessons: none'
      : `Lessons:\n${lessons.map((lesson) => `- [${lesson.direction}] ${safeText(lesson.text, 120)}`).join('\n')}`;
  const retired = input.state.retired.slice(0, 20);
  return [
    `Propose one ${input.direction} edit for evaluator ${programId}.`,
    'Reply with one JSON object and nothing else:',
    '  {"kind":"edit","edit":<declared edit>,"rationale":"..."}',
    '  {"kind":"verdict","verdict":"for|against|neutral","rationale":"..."}',
    '  {"kind":"none","rationale":"..."}',
    'Declared edit kinds:',
    '  {"kind":"change-utility","field":"...","value":"...","utility":0}',
    '  {"kind":"add-rule","rule":{"field":"...","utilities":{"value":0}}}',
    '  {"kind":"add-field","group":"...","field":{"id":"...","definition":"...","values":["..."]},"rule":{"field":"...","utilities":{"value":0}}}',
    '  {"kind":"retire","id":"...","reason":"..."}',
    '  {"kind":"fix","field":"...","utilities":{"value":0},"tier":"decisive|additive"}',
    `Instruction: ${safeText(input.instruction, 240)}`,
    `Program digest: ${digest}`,
    `Retired ids: ${retired.length === 0 ? 'none' : retired.join(', ')}`,
    lessonLines,
    tableLines('FIT', input.table.fit),
    tableLines('CHECK', input.table.check),
    `CONFIRM: ${String(input.table.confirm.rows)} held-out row(s), digest ${input.table.confirm.digest}`,
  ].join('\n');
}

export type ParseResult =
  | { readonly ok: true; readonly outcome: ProposalOutcome }
  | { readonly ok: false; readonly detail: string };

function unfence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  const firstBreak = trimmed.indexOf('\n');
  if (firstBreak < 0) return trimmed;
  const body = trimmed.slice(firstBreak + 1);
  return body.endsWith('```') ? body.slice(0, -3).trim() : body.trim();
}

/** Parse one model reply into a proposal outcome; anything malformed fails closed. */
export function parseProposalReply(text: unknown): ParseResult {
  if (typeof text !== 'string') return { ok: false, detail: 'reply is not a string' };
  const body = unfence(text);
  if (body.length === 0) return { ok: false, detail: 'reply is empty' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, detail: 'reply is not valid JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, detail: 'reply must be a JSON object' };
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.rationale !== 'string' || record.rationale.trim().length === 0) {
    return { ok: false, detail: 'rationale must be a non-empty string' };
  }
  if (record.rationale.length > 2000) return { ok: false, detail: 'rationale is too long' };
  if (hasHighSeverity(scanForInjection(record.rationale))) {
    return { ok: false, detail: 'rationale is flagged as instruction-like' };
  }
  const redacted = redact(record.rationale).text.trim();
  const rationale =
    redacted.length <= MAX_RATIONALE ? redacted : `${redacted.slice(0, MAX_RATIONALE - 3)}...`;
  if (record.kind === 'none') return { ok: true, outcome: { kind: 'none', rationale } };
  if (record.kind === 'verdict') {
    if (record.verdict !== 'for' && record.verdict !== 'against' && record.verdict !== 'neutral') {
      return { ok: false, detail: 'verdict must be for, against or neutral' };
    }
    return { ok: true, outcome: { kind: 'verdict', verdict: record.verdict, rationale } };
  }
  if (record.kind === 'edit') {
    const validated = validateDeclaredEdit(record.edit);
    if (!validated.ok) return { ok: false, detail: validated.detail };
    const edit: DeclaredEdit = validated.edit;
    return { ok: true, outcome: { kind: 'edit', edit, rationale } };
  }
  return { ok: false, detail: 'kind must be edit, verdict or none' };
}

/**
 * Wrap a provider as a proposer.
 *
 * Missing or malformed providers are refused at construction with `MG_E_PROVIDER_MISSING`, so a
 * host that forgot to resolve one learns before the loop starts. A provider call that throws is
 * recorded as a no-op rather than propagating the raw error (which may contain credentials).
 */
export function createProviderProposer(options: ProviderProposerOptions): EvaluatorProposer {
  const provider = options.provider;
  if (provider === undefined || typeof provider.complete !== 'function') {
    throw new MicrogliaError('MG_E_PROVIDER_MISSING', 'An evaluator proposer needs an LLM provider');
  }
  return {
    propose: async (input: ProposerInput): Promise<ProposalOutcome> => {
      const prompt = buildProposalPrompt(input);
      let reply: ProposalModelResponse;
      try {
        reply = await provider.complete({
          prompt,
          ...(options.system === undefined ? {} : { system: options.system }),
          ...(options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens }),
          ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
        });
      } catch {
        return { kind: 'none', rationale: 'provider call failed' };
      }
      const parsed = parseProposalReply(reply.text);
      if (!parsed.ok) return { kind: 'none', rationale: `proposal refused: ${parsed.detail}` };
      return parsed.outcome;
    },
  };
}

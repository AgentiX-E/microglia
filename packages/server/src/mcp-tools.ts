/**
 * What both protocol eras share: the two tools and what they do.
 *
 * The wire above this file changed twice — the 2025-06-18 handshake, and the 2026-07-28 stateless core — and
 * the tools did not. Copying the tool bodies into a second handler would have given the two eras two answers
 * to the same call a release apart, which is the one drift a protocol shim must not introduce. So the
 * envelope lives in `mcp.ts` and `mcp-modern.ts`, and the tool bodies live here, once.
 *
 * The outcome is a failure *or* a decision, not an exception: the caller decides whether a missing run is a
 * JSON-RPC error (modern, where `-32602` is the shape the spec defines for a bad call) or a `result` with
 * `isError: true` (legacy, where the tool surface already shipped that way). The distinction is the wire's
 * business; this file only says what happened.
 */
import { MicrogliaError, type JsonObject, type Microglia } from '@agentix-e/microglia';

export type McpTool = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: 'object';
    readonly required: readonly string[];
    readonly properties: Readonly<Record<string, unknown>>;
    readonly additionalProperties: false;
  };
};

/**
 * The two tools, as data.
 *
 * Descriptions are instructions to a model, so they say when to call and what the
 * call buys — not what the endpoint does internally.
 */
export const MCP_TOOLS: readonly McpTool[] = [
  {
    name: 'microglia_recall',
    description:
      'Look up workspace conventions learned from earlier corrections before answering.',
    inputSchema: {
      type: 'object',
      required: ['taskType', 'question'],
      properties: {
        taskType: { type: 'string', description: 'The task the answer belongs to, e.g. chart.recommend.' },
        question: { type: 'string', description: 'The question or instruction being answered.' },
        domain: { type: 'string', description: 'Narrow the lookup to one domain, when the task has domains.' },
        budget: { type: 'integer', minimum: 1, description: 'Maximum characters of knowledge to return.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'microglia_feedback',
    description: 'Record that a particular answer was wrong and what the correct one is.',
    inputSchema: {
      type: 'object',
      required: ['runId', 'kind'],
      properties: {
        runId: { type: 'string', description: 'The run whose output is being judged.' },
        kind: { type: 'string', enum: ['edit', 'rating', 'abstain'], description: 'What kind of reaction this is.' },
        after: { type: 'object', description: 'For `edit`: the corrected output, in the task\'s own shape.' },
        value: { type: 'string', enum: ['up', 'down'], description: 'For `rating`: the verdict.' },
        reason: { type: 'string', description: 'For `abstain`: why this question cannot be answered here.' },
        note: { type: 'string', description: 'Free-text note carried with the feedback.' },
      },
      additionalProperties: false,
    },
  },
];

/** A JSON object, or nothing: arrays and null are objects to `typeof` and are not ones to a schema. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * What a tool call decided.
 *
 * `invalid` is a malformed call — the caller fixes the request. `result` is a tool call that ran: `isError`
 * says whether the *tool* refused (an unknown run, a library refusal), and `meta` are the numbers the
 * legacy surface already published beside the text (`ids`, `tokens`, `hash`, `truncated`, `code`).
 */
export type McpToolOutcome =
  | { readonly kind: 'result'; readonly text: string; readonly isError: boolean; readonly meta?: JsonObject }
  | { readonly kind: 'invalid'; readonly message: string; readonly data?: JsonObject };

function invalid(message: string, data?: JsonObject): McpToolOutcome {
  return { kind: 'invalid', message, ...(data === undefined ? {} : { data }) };
}

function result(text: string, isError = false, meta?: JsonObject): McpToolOutcome {
  return { kind: 'result', text, isError, ...(meta === undefined ? {} : { meta }) };
}

/** Run one tool call against the facade. `params` is the JSON-RPC `params` object. */
export async function invokeMcpTool(
  microglia: Microglia,
  params: Record<string, unknown>,
): Promise<McpToolOutcome> {
  const tool = params['name'];
  if (typeof tool !== 'string') return invalid('`name` must be a string');
  const args = asRecord(params['arguments'] ?? {});
  if (args === undefined) return invalid('`arguments` must be an object');

  if (tool === 'microglia_recall') {
    const taskType = args['taskType'];
    const question = args['question'];
    if (typeof taskType !== 'string' || taskType.length === 0) {
      return invalid('`taskType` must be a non-empty string');
    }
    if (typeof question !== 'string' || question.length === 0) {
      return invalid('`question` must be a non-empty string');
    }
    const domain = args['domain'];
    const budget = args['budget'];
    if (domain !== undefined && typeof domain !== 'string') {
      return invalid('`domain` must be a string when present');
    }
    if (budget !== undefined && (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 1)) {
      return invalid('`budget` must be a positive integer when present');
    }
    const pack = await microglia.recall({
      task: taskType,
      text: question,
      ...(domain === undefined ? {} : { scope: { domain } }),
      ...(budget === undefined ? {} : { budget }),
    });
    return result(pack.rendered, false, {
      ids: [...pack.ids],
      tokens: pack.tokens,
      hash: pack.hash,
      truncated: pack.truncated,
    });
  }

  if (tool === 'microglia_feedback') {
    const runId = args['runId'];
    const kind = args['kind'];
    if (typeof runId !== 'string' || runId.length === 0) {
      return invalid('`runId` must be a non-empty string');
    }
    if (kind !== 'edit' && kind !== 'rating' && kind !== 'abstain') {
      return invalid('`kind` must be one of edit, rating, abstain');
    }
    const run = await microglia.store.getRun(runId);
    if (run === undefined) {
      // The run is the unit of feedback; an unknown one is a tool failure the
      // caller can correct, not a protocol error.
      return result(`No run '${runId}' in this namespace.`, true);
    }
    const note = args['note'];
    const noteOption = typeof note === 'string' ? { note } : {};
    try {
      if (kind === 'edit') {
        const after = asRecord(args['after']);
        if (after === undefined) return invalid('`after` is required for an edit');
        await microglia.recordFeedback(run, {
          type: 'edit',
          after: after as unknown as JsonObject,
          ...noteOption,
        });
      } else if (kind === 'rating') {
        const value = args['value'];
        if (value !== 'up' && value !== 'down') {
          return invalid('`value` must be up or down for a rating');
        }
        await microglia.recordFeedback(run, { type: 'rating', value, ...noteOption });
      } else {
        const reason = args['reason'];
        if (typeof reason !== 'string' || reason.length === 0) {
          return invalid('`reason` is required for an abstention');
        }
        await microglia.recordFeedback(run, { type: 'abstain', reason });
      }
    } catch (error) {
      if (error instanceof MicrogliaError) {
        return result(error.message, true, { code: error.code });
      }
      throw error;
    }
    return result(`Recorded a ${kind} against ${runId}.`);
  }

  return invalid(`Unknown tool '${tool}'`, { tools: MCP_TOOLS.map((entry) => entry.name) });
}

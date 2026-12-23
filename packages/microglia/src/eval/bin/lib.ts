/**
 * Shared plumbing for the live POC scripts.
 *
 * These scripts are evidence, not product code: they call real providers, cap
 * their own spend, and write a single JSON artifact that the documents quote.
 * Nothing here is imported by a published package.
 */
import { existsSync } from 'node:fs';
import {
  DEEPSEEK_CHAT_MODEL,
  DEEPSEEK_CHAT_URL,
  attemptTimeoutMs,
  chooseArtefact,
  quotaReplyFrom,
  quotaRetryAdvice,
  resolveChatConfig,
  retryAfterMs,
  splitClaim,
  splitEmbeddingInput,
  poolEmbeddingVectors,
} from '@agentix-e/microglia/eval';
import { RateLimiter, retryDelayMs } from '@agentix-e/microglia/transport';
import type { Tau2PhaseUsage } from '@agentix-e/microglia/eval';

// Re-exported so a CLI takes its arguments through the package rather than through a second
// `process.argv` reader, which is how three readings came to describe a file nobody named.
export { artefactArgument, noArguments } from '@agentix-e/microglia/eval';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The historical default backbone, re-exported for the one caller that quotes it in a document.
 * `chat()` itself resolves the endpoint, model and key through `resolveChatConfig`, so the same
 * probe can be pointed at a second backbone with the `SOTA_*` variables the benchmark lanes use.
 * With no overrides the resolver returns these exact values — see R267b in model-config.ts.
 */
export const DEEPSEEK_URL = DEEPSEEK_CHAT_URL;
export const DEEPSEEK_MODEL = DEEPSEEK_CHAT_MODEL;
export const ZHIPU_URL = 'https://open.bigmodel.cn/api/paas/v4/embeddings';
export const ZHIPU_MODEL = 'embedding-3';

/** Zhipu accepts at most 64 inputs per embeddings request. */
const ZHIPU_BATCH = 64;
const ZHIPU_ATTEMPTS = 6;

function envInt(name: string, fallback: number, minimum: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= minimum ? value : fallback;
}

/**
 * One limiter per process: Zhipu's 1302 throttle is per-account concurrency, so independent
 * embed calls in the same probe have to share the queue rather than each opening their own.
 */
const zhipuLimiter = new RateLimiter({
  maxConcurrent: envInt('ZHIPU_MAX_CONCURRENCY', 2, 1),
  minIntervalMs: envInt('ZHIPU_MIN_INTERVAL_MS', 200, 0),
});

const sleepMs = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export type EmbeddingCallMeter = {
  readonly model: string;
  readonly calls: number;
  readonly inputs: number;
  readonly tokens: number;
  readonly retries: number;
  readonly waitedMs: number;
};

const embedMeter = { calls: 0, inputs: 0, tokens: 0, retries: 0, waitedMs: 0 };

/** The embedding model id the eval helpers request (override with ZHIPU_MODEL). */
export function zhipuEmbeddingModel(): string {
  return process.env['ZHIPU_MODEL'] ?? ZHIPU_MODEL;
}

/** Cumulative Zhipu embedding usage for this process, priced from provider-reported tokens. */
export function embeddingMeter(): EmbeddingCallMeter {
  return { model: zhipuEmbeddingModel(), ...embedMeter };
}

const MAX_CALLS = Number(process.env['POC_MAX_CALLS'] ?? 400);
let calls = 0;

export function callCount(): number {
  return calls;
}

export class BudgetExceeded extends Error {}

/**
 * The lane's own wall-clock limit lives in `LlmClient`, not here.
 *
 * It has to be checked between attempts, at the layer that knows what an attempt costs, and a
 * second copy in this file would be a limit that half the lanes obeyed. `lib.chat` is used by two
 * probe lanes; every lane that measures a benchmark goes through the client.
 */

/**
 * How long one request may take.
 *
 * The formula lives in the client, which is the layer that knows what a reply costs: a lane that
 * kept its own copy would drift from it, and the drift would show up as an unexplained timeout in
 * whichever lane was edited second.
 */
const replyTimeout = attemptTimeoutMs;

/** Wall clock the run spent waiting on retries, and the slowest single reply it saw. */
export type CallMeter = {
  readonly calls: number;
  readonly retries: number;
  readonly timeouts: number;
  readonly waitedMs: number;
  readonly slowestMs: number;
};

const meter = { calls: 0, retries: 0, timeouts: 0, waitedMs: 0, slowestMs: 0 };

export function callMeter(): CallMeter {
  return { ...meter };
}

/** A response the provider answered with a status we did not ask for. */
class HttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(label: string, status: number, detail: string, retryAfterMs: number | undefined) {
    super(`${label} ${status}: ${detail}`);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Whether a failure is worth asking again, and how long to wait first.
 *
 * The two classes are not the same bet. A 429 or a 502 is the provider saying "not now", and asking
 * again is exactly right. A timeout is the provider being slow with this reply, and asking the same
 * question again usually buys the same slowness — so it gets one more attempt, not two.
 */
function planFor(error: unknown, attempt: number): { retry: boolean; waitMs: number } {
  const backoff = 500 * 2 ** attempt;
  // Three attempts for the two statuses that mean "not now", two for the one that means "too slow".
  // The cap is the same for both: unbounded retrying against a provider that is down turns a
  // configured budget into an open-ended wait, and the deadline would be the thing that ended it.
  const transient = attempt < 2;
  if (error instanceof HttpError) {
    if (error.status === 429) {
      return { retry: transient, waitMs: error.retryAfterMs ?? backoff };
    }
    if (error.status >= 500) return { retry: transient, waitMs: error.retryAfterMs ?? backoff };
    return { retry: false, waitMs: 0 };
  }
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    meter.timeouts += 1;
    return { retry: attempt < 1, waitMs: 0 };
  }
  const message = String(error);
  if (/ECONNRESET|ETIMEDOUT|fetch failed|socket hang up/i.test(message)) {
    return { retry: transient, waitMs: backoff };
  }
  return { retry: false, waitMs: 0 };
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const plan = planFor(error, attempt);
      if (!plan.retry) throw error;
      meter.retries += 1;
      meter.waitedMs += plan.waitMs;
      if (plan.waitMs > 0) await new Promise((resolve) => setTimeout(resolve, plan.waitMs));
    }
  }
}

function key(name: 'DEEPSEEK_API_KEY' | 'ZHIPU_API_KEY'): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

/** One call's admission: the budget is the only limit this lane can enforce on its own. */
function admit(): void {
  if (calls >= MAX_CALLS) throw new BudgetExceeded(`Call budget ${MAX_CALLS} exhausted`);
  calls += 1;
  meter.calls += 1;
}

export type ChatResult = {
  readonly text: string;
  readonly latencyMs: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
};

export async function chat(
  messages: readonly { role: 'system' | 'user'; content: string }[],
  options: { maxTokens?: number; temperature?: number } = {},
): Promise<ChatResult> {
  admit();
  // Provider-agnostic resolution (R267b). With no SOTA_* overrides this returns the same DeepSeek
  // URL, `deepseek-flash` id and borrowed key as before, so a published artefact re-read under the
  // default describes the byte-identical call. The resolver refuses a borrowed key on a foreign
  // host; the explicit check below keeps the old named error at the call site when no key exists.
  const config = resolveChatConfig({
    endpoint: process.env['SOTA_ENDPOINT'],
    model: process.env['SOTA_MODEL'],
    sotaKey: process.env['SOTA_API_KEY'],
    deepseekKey: process.env['DEEPSEEK_API_KEY'],
  });
  if (config.keySource === 'none') throw new Error('Missing DEEPSEEK_API_KEY (or SOTA_API_KEY for this endpoint)');
  const maxTokens = options.maxTokens ?? 200;
  const started = performance.now();
  const response = await withRetry(async () => {
    const reply = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.modelSent,
        messages,
        max_tokens: maxTokens,
        temperature: options.temperature ?? 0,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(replyTimeout(maxTokens)),
    });
    if (!reply.ok) {
      throw new HttpError(
        'DeepSeek',
        reply.status,
        (await reply.text()).slice(0, 300),
        retryAfterMs(reply.headers.get('retry-after')),
      );
    }
    return reply;
  });
  const body = (await response.json()) as {
    choices: { message: { content: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = body.choices[0]?.message.content ?? '';
  const latencyMs = performance.now() - started;
  meter.slowestMs = Math.max(meter.slowestMs, latencyMs);
  return {
    text,
    latencyMs,
    promptTokens: body.usage?.prompt_tokens ?? 0,
    completionTokens: body.usage?.completion_tokens ?? 0,
  };
}

async function embedBatch(batch: readonly string[]): Promise<number[][]> {
  let last = '';
  for (let attempt = 0; attempt < ZHIPU_ATTEMPTS; attempt += 1) {
    let reply: { status: number; retryAfterMs: number | undefined; body: string };
    try {
      reply = await zhipuLimiter.schedule(async () => {
        const response = await fetch(process.env['ZHIPU_URL'] ?? ZHIPU_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key('ZHIPU_API_KEY')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ model: zhipuEmbeddingModel(), input: batch }),
          signal: AbortSignal.timeout(60_000),
        });
        const body = await response.text();
        return { status: response.status, retryAfterMs: retryAfterMs(response.headers.get('retry-after')), body };
      });
    } catch (error) {
      last = String(error);
      if (attempt + 1 >= ZHIPU_ATTEMPTS) break;
      const waitMs = retryDelayMs(attempt, { baseMs: 1_000, maxMs: 30_000 });
      meter.retries += 1;
      meter.waitedMs += waitMs;
      embedMeter.retries += 1;
      embedMeter.waitedMs += waitMs;
      await sleepMs(waitMs);
      continue;
    }
    if (reply.status >= 200 && reply.status < 300) {
      const parsed = JSON.parse(reply.body) as {
        data?: { embedding?: number[]; index?: number }[];
        usage?: { prompt_tokens?: number };
      };
      const data = parsed.data ?? [];
      if (data.length !== batch.length) {
        throw new Error(`Zhipu returned ${data.length} vectors for ${batch.length} inputs`);
      }
      const promptTokens = parsed.usage?.prompt_tokens;
      if (typeof promptTokens !== 'number' || !Number.isFinite(promptTokens) || promptTokens < 0) {
        throw new Error('Zhipu embedding reply carried no usage.prompt_tokens');
      }
      embedMeter.calls += 1;
      embedMeter.inputs += batch.length;
      embedMeter.tokens += promptTokens;
      return [...data]
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .map((entry) => entry.embedding ?? []);
    }
    const advice = quotaRetryAdvice(
      quotaReplyFrom(reply.status, reply.retryAfterMs, reply.body),
      attempt,
      (a) => retryDelayMs(a, { baseMs: 1_000, maxMs: 30_000 }),
    );
    last = `Zhipu ${reply.status}: ${reply.body.slice(0, 300)}`;
    if (!advice.retry || attempt + 1 >= ZHIPU_ATTEMPTS) {
      throw new Error(
        `embedding failed (${advice.retry ? `after ${attempt + 1} attempts` : advice.reason}) ${last}`,
      );
    }
    meter.retries += 1;
    meter.waitedMs += advice.waitMs;
    embedMeter.retries += 1;
    embedMeter.waitedMs += advice.waitMs;
    await sleepMs(advice.waitMs);
  }
  throw new Error(`embedding failed after ${ZHIPU_ATTEMPTS} attempts: ${last}`);
}

export async function embed(inputs: readonly string[]): Promise<number[][]> {
  if (inputs.length === 0) return [];
  admit();
  // One provider input is limited to 3072 tokens; split each text on the matching byte bound and
  // pool the pieces back into one vector per caller-visible input.
  const chunks: string[] = [];
  const spans: { readonly start: number; readonly count: number }[] = [];
  for (const input of inputs) {
    const parts = splitEmbeddingInput(input);
    spans.push({ start: chunks.length, count: parts.length });
    chunks.push(...parts);
  }
  const vectors: number[][] = [];
  for (let start = 0; start < chunks.length; start += ZHIPU_BATCH) {
    vectors.push(...(await embedBatch(chunks.slice(start, start + ZHIPU_BATCH))));
  }
  return spans.map(({ start, count }) => {
    if (count === 1) return vectors[start]!;
    return [...poolEmbeddingVectors(vectors.slice(start, start + count))];
  });
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/** Models sometimes fence JSON; take the first balanced object. */
export function extractJson(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) return trimmed;
  const start = trimmed.indexOf('{');
  if (start === -1) return trimmed;
  let depth = 0;
  for (let i = start; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return trimmed.slice(start, i + 1);
    }
  }
  return trimmed.slice(start);
}

export function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(q * sorted.length));
  return Math.round((sorted[index] as number) * 1000) / 1000;
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

export function rate(hits: number, total: number): number {
  return total === 0 ? 0 : hits / total;
}

export type PocResult = {
  readonly id: string;
  readonly title: string;
  readonly ranAt: string;
  readonly model: string;
  readonly n: number;
  readonly calls: number;
  /**
   * What the provider charged this arm, when anybody measured it.
   *
   * Root-level rather than only inside a lane's projection, because the bill is a property of the arm
   * and not of one benchmark's record: a reader pricing two runs should not have to know which lane
   * wrote them. R198 added the field because the τ² arm wrote `calls: 0` as a literal for the lane's
   * whole history while the driver had been counting provider calls since R103.
   */
  readonly usage?: Tau2PhaseUsage;
  readonly metrics: Record<string, number>;
  readonly notes: readonly string[];
  /**
   * Which configuration produced this run, when a lane supports more than one.
   *
   * A variant belongs in the artefact rather than only in the notes because two runs of
   * the same lane under different criteria write the same file name, and a reader who
   * cannot tell them apart will compare one against the other and call the difference a
   * result.
   */
  readonly variant?: string;
  readonly samples?: readonly unknown[];
  /**
   * Per-unit outcomes, when a lane can be paired against another arm later.
   *
   * `L4` needs this: pass^4 is a mean over tasks, and two means from two runs are
   * not a comparison. Typed loosely because each lane's unit is different.
   */
  readonly per_task?: readonly unknown[];
};

/**
 * The BIRD run artefact this process should read.
 *
 * Two splits, two artefacts: `poc-sota-bird.json` is the 350-question Mini-Dev run every earlier
 * reading came from, `poc-sota-bird-dev.json` is the 1,534-question dev run. A reader that names
 * one of them reads nothing once the other has run, and the failure is silent — every lane here
 * starts with "if the artefact is missing, print a line and exit zero". `SOTA_ARTEFACT` names one
 * explicitly; otherwise the first that exists wins, dev after mini-dev because a lane that
 * happens to work on both should keep reporting the number the documents quote.
 */
export function birdArtefactPath(): string {
  return chooseArtefact({
    dir: process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results'),
    explicit: process.env['SOTA_ARTEFACT'],
    exists: existsSync,
  });
}

/**
 * Write a lane's artefact where the gate, the workflow and the documents read it.
 *
 * One function rather than a constant per lane: the S2 lane kept a `poc/results`
 * path from before the rename, so its artefact was written to a directory nothing
 * else looked at and the workflow's own publish step failed to find it.
 */
/**
 * The suffix a reading takes when it was computed from a different split's run.
 *
 * Three readings — the query diff, the mediation and the gate's stability — were written against
 * one committed dev artefact and wrote one set of names. Re-pointing them at a train run (which is
 * what R30 stage 2 exists to produce) would otherwise overwrite the dev evidence that CI compares
 * byte for byte, so the split is spelled into the filename by an explicit variable rather than
 * inferred: an inferred suffix would rename the dev artefacts the moment the dev file was renamed.
 *
 * Empty by default, so every existing path is unchanged.
 */
export function resultSuffix(): string {
  const raw = (process.env['POC_RESULT_SUFFIX'] ?? '').trim();
  if (raw === '') return '';
  // A suffix becomes a filename component, so it may not be a path. `train` is the only value
  // anyone needs; rejecting the rest is cheaper than deciding later which ones were safe.
  if (!/^[a-z0-9][a-z0-9-]*$/.test(raw)) {
    throw new Error(`POC_RESULT_SUFFIX must be a lowercase filename component, not '${raw}'`);
  }
  return `-${raw}`;
}

export async function writeJson(id: string, value: unknown): Promise<void> {
  // The committed artefact lives in the repository; a self-check run redirects it
  // so a CI gate can exercise a lane without overwriting the evidence it ships.
  const dir = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
  await mkdir(join(dir, '.volatile'), { recursive: true });
  // What is committed is the claim. The hour and the host go beside it, uncommitted: `pnpm check`
  // runs every lane, so an artefact carrying either one made the gate dirty the tree on every run and
  // once put 279 lines of a sandbox's latency inside an experiment's commit.
  const { claim, volatile } = splitClaim(value);
  const name = `${id}${resultSuffix()}.json`;
  await writeFile(join(dir, name), `${JSON.stringify(claim, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, '.volatile', name), `${JSON.stringify(volatile, null, 2)}\n`, 'utf8');
}

export async function writeResult(result: PocResult): Promise<void> {
  await writeJson(result.id, result);
  process.stdout.write(
    `[${result.id}] ${Object.entries(result.metrics)
      .map(([k, v]) => `${k}=${typeof v === 'number' ? Number(v.toFixed(4)) : v}`)
      .join(' ')}\n`,
  );
}

/**
 * The repository root, found by walking up from this file until the workspace manifest.
 *
 * Every lane under `bin/` reads `eval/manifests/` and `.cache/`, and three of them counted `..`
 * segments from their own file to say where the root was. That count is a statement about the
 * layout, so the move into `packages/microglia/src/` left it stale in exactly the lanes no test
 * imports: `sota` run 288 resolved `packages/eval/manifests/bird-dev.json` and died 44 seconds in,
 * before its first model call, on a path no one had named. Walking up to the file that defines the
 * workspace survives the next move as well, and `repo-root.test.ts` refuses a lane that counts.
 */
function findRepoRoot(from: string): string {
  let dir = dirname(from);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no pnpm-workspace.yaml above ${from}`);
    dir = parent;
  }
}

export const REPO_ROOT = findRepoRoot(fileURLToPath(import.meta.url));

/** A path under the repository root, wherever the process was started. */
export function repoRoot(path: string): string {
  return join(REPO_ROOT, path);
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

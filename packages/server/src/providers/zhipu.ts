/**
 * Zhipu GLM as an `EmbeddingProvider`.
 *
 * Embeddings are optional in Microglia: retrieval works on BM25 alone, and a host
 * adds a dense channel when it has one. Keeping the adapter here rather than in
 * core means the browser bundle never carries a vendor URL.
 *
 * Zhipu answers load with HTTP 429 (1302 concurrency, 1305 platform overload), not
 * with a balance failure — that is HTTP 403 — so the adapter paces requests, retries
 * throttles with exponential backoff and jitter, and honours Retry-After. Terminal
 * 429 codes (1113 arrears, 1308-1321 quota windows and plan stops) are returned at
 * once because waiting cannot clear them.
 */
import { MicrogliaError } from '@agentix-e/microglia';
import {
  RateLimiter,
  isRetryableStatus,
  retryAfterMs,
  retryDelayMs,
} from '@agentix-e/microglia/transport';
import type {
  EmbeddingProvider,
  ProviderFactory,
} from '@agentix-e/microglia/transport';
import type { JsonObject } from '@agentix-e/microglia';

export const ZHIPU_BASE = 'https://open.bigmodel.cn/api/paas/v4';

/** Zhipu 429 business codes that a retry cannot clear: arrears, spend windows and plan stops. */
const TERMINAL_429 = new Set([
  '1113',
  '1308',
  '1309',
  '1310',
  '1311',
  '1313',
  '1314',
  '1315',
  '1316',
  '1317',
  '1318',
  '1319',
  '1320',
  '1321',
  'api_key_quota_exhausted',
  'usage_limit_exceeded',
  'insufficient_balance',
]);

export type ZhipuOptions = {
  readonly apiKey: string;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** Total attempts for a throttle or transient fault. Defaults to six. */
  readonly maxAttempts?: number;
  /** First backoff window in milliseconds. Defaults to 1,000. */
  readonly baseDelayMs?: number;
  /** Backoff cap in milliseconds. Defaults to 30,000. */
  readonly maxDelayMs?: number;
  /** Requests in flight at once for this provider instance. Defaults to two. */
  readonly maxConcurrent?: number;
  /** Minimum spacing between request starts, in milliseconds. Defaults to 100. */
  readonly minIntervalMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
};

function terminal429(body: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const root = parsed as Record<string, unknown>;
  const error = root['error'];
  const nested = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {};
  const raw = nested['code'] ?? nested['type'] ?? root['code'];
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const code = String(raw);
  return TERMINAL_429.has(code.toLowerCase()) ? code : undefined;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function zhipuEmbeddings(options: ZhipuOptions): EmbeddingProvider {
  const model = options.model ?? 'embedding-3';
  const base = options.baseUrl ?? ZHIPU_BASE;
  const call = options.fetch ?? fetch;
  const maxAttempts = options.maxAttempts ?? 6;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError(`Zhipu maxAttempts must be a positive integer, received ${String(maxAttempts)}`);
  }
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const limiter = new RateLimiter({
    maxConcurrent: options.maxConcurrent ?? 2,
    minIntervalMs: options.minIntervalMs ?? 100,
  });
  return {
    id: `zhipu:${model}`,
    async embed(texts: readonly string[]): Promise<readonly (readonly number[])[]> {
      if (texts.length === 0) return [];
      for (let attempt = 0; ; attempt += 1) {
        let response: Response;
        try {
          response = await limiter.schedule(() =>
            call(`${base}/embeddings`, {
              method: 'POST',
              headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
              body: JSON.stringify({ model, input: texts }),
              signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
            }),
          );
        } catch (error) {
          if (attempt + 1 >= maxAttempts) throw error;
          await sleep(retryDelayMs(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs, random }));
          continue;
        }
        if (!response.ok) {
          const body = await response.text();
          const terminal = response.status === 429 ? terminal429(body) : undefined;
          if (terminal !== undefined || !isRetryableStatus(response.status) || attempt + 1 >= maxAttempts) {
            throw new MicrogliaError(
              'MG_E_PROVIDER_MISSING',
              `Zhipu returned ${response.status}${terminal === undefined ? '' : ` (${terminal})`}`,
              {
                status: response.status,
                attempts: attempt + 1,
                ...(terminal === undefined ? {} : { code: terminal }),
                ...(body === '' ? {} : { body: body.slice(0, 300) }),
              },
            );
          }
          const header = retryAfterMs(response.headers.get('retry-after'));
          await sleep(header ?? retryDelayMs(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs, random }));
          continue;
        }
        const body = (await response.json()) as { data?: { embedding?: number[] }[] };
        const data = body.data ?? [];
        // An entry with no vector is a malformed reply, not a similarity of zero. The
        // empty vector would flow into an index where every comparison against it is
        // meaningless, and nothing downstream could tell that from a real miss.
        const missing = data.findIndex((entry) => entry.embedding === undefined || entry.embedding.length === 0);
        if (missing !== -1) {
          throw new MicrogliaError('MG_E_PROVIDER_MISSING', 'Zhipu returned an entry with no vector', {
            index: missing,
            received: data.length,
          });
        }
        const vectors = data.map((entry) => entry.embedding as number[]);
        if (vectors.length !== texts.length) {
          throw new MicrogliaError('MG_E_PROVIDER_MISSING', 'Zhipu returned a different number of vectors', {
            expected: texts.length,
            received: vectors.length,
          });
        }
        return vectors;
      }
    },
  };
}

export const zhipuFactory: ProviderFactory<EmbeddingProvider> = (config: JsonObject) => {
  const apiKey = config['apiKey'];
  if (typeof apiKey !== 'string' || apiKey === '') {
    throw new MicrogliaError('MG_E_CONFIG', 'zhipu requires apiKey');
  }
  return zhipuEmbeddings({
    apiKey,
    ...(typeof config['model'] === 'string' ? { model: config['model'] } : {}),
    ...(typeof config['baseUrl'] === 'string' ? { baseUrl: config['baseUrl'] } : {}),
  });
};

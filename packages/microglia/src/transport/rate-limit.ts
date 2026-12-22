/**
 * Client-side pacing and retry timing for providers that answer 429 under load.
 *
 * A 429 from BigModel is a rate-limit family, not an empty balance: code 1302 means the
 * account's concurrency limit was reached and 1305 means the platform is overloaded, while
 * 1113 and the 1308-1321 window codes are terminal for the run. Retrying a throttle without
 * pacing turns one burst into a burst of retries, so callers share one limiter and one
 * exponential backoff with jitter, and the provider's own Retry-After always wins.
 *
 * Pure over the clock and sleep functions it is given, so a test can pin every wait without
 * spending wall-clock time.
 */

export type RateLimiterOptions = {
  /** Requests in flight at once. Defaults to one. */
  readonly maxConcurrent?: number;
  /** Minimum spacing between request starts, in milliseconds. Defaults to zero. */
  readonly minIntervalMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * A FIFO semaphore with a minimum start interval.
 *
 * The interval is reserved synchronously before any sleep, so concurrent callers get distinct
 * start slots rather than waking together on the same timer. The slot is always released, which
 * keeps a failed request from shrinking the pool for the rest of the run.
 */
export class RateLimiter {
  private readonly maxConcurrent: number;
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private active = 0;
  private nextStart = 0;
  private readonly waiting: (() => void)[] = [];

  public constructor(options: RateLimiterOptions = {}) {
    const maxConcurrent = options.maxConcurrent ?? 1;
    const minIntervalMs = options.minIntervalMs ?? 0;
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new RangeError(`RateLimiter needs a positive integer maxConcurrent, received ${String(maxConcurrent)}`);
    }
    if (!Number.isFinite(minIntervalMs) || minIntervalMs < 0) {
      throw new RangeError(`RateLimiter needs a non-negative minIntervalMs, received ${String(minIntervalMs)}`);
    }
    this.maxConcurrent = maxConcurrent;
    this.minIntervalMs = minIntervalMs;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  /** Wait for a slot and the next start time, returning the function that releases the slot. */
  public async acquire(): Promise<() => void> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.waiting.push(resolve);
      });
    } else {
      this.active += 1;
    }
    let waitMs = 0;
    if (this.minIntervalMs > 0) {
      const now = this.now();
      const startAt = Math.max(now, this.nextStart);
      this.nextStart = startAt + this.minIntervalMs;
      waitMs = startAt - now;
    }
    if (waitMs > 0) await this.sleep(waitMs);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      // Hand the slot straight to the next waiter rather than freeing it first: freeing
      // would let a new caller take it before the waiter resumes, admitting two holders.
      const next = this.waiting.shift();
      if (next !== undefined) next();
      else this.active -= 1;
    };
  }

  /** Run one task inside the limiter, always releasing the slot. */
  public async schedule<T>(task: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await task();
    } finally {
      release();
    }
  }
}

/**
 * A provider's Retry-After header in milliseconds, capped at a minute.
 *
 * Only the delta-seconds form is accepted; an HTTP date or a negative value is not a directive.
 */
export function retryAfterMs(header: string | null): number | undefined {
  if (header === null || header.trim() === '') return undefined;
  const seconds = Number(header.trim());
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.min(60_000, seconds * 1000);
}

/**
 * Exponential backoff with fractional jitter, capped at `maxMs`.
 *
 * `attempt` is zero-based: the first retry waits between 50% and 100% of `baseMs`, the next
 * doubles, and the cap keeps a long outage from turning the backoff into an open-ended sleep.
 */
export function retryDelayMs(
  attempt: number,
  options: { readonly baseMs?: number; readonly maxMs?: number; readonly random?: () => number } = {},
): number {
  const baseMs = options.baseMs ?? 1_000;
  const maxMs = options.maxMs ?? 30_000;
  const random = options.random ?? Math.random;
  const exponent = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.min(maxMs, Math.round(exponent * (0.5 + random() * 0.5)));
}

/** Whether an HTTP status is worth asking again: throttling, transient client codes and faults. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

import { describe, expect, it, vi } from 'vitest';
import { RateLimiter, isRetryableStatus, retryAfterMs, retryDelayMs } from '../rate-limit.js';

const noSleep = async (): Promise<void> => undefined;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('RateLimiter', () => {
  it('refuses invalid limits', () => {
    expect(() => new RateLimiter({ maxConcurrent: 0 })).toThrow(/positive integer/);
    expect(() => new RateLimiter({ maxConcurrent: 1.5 })).toThrow(/positive integer/);
    expect(() => new RateLimiter({ minIntervalMs: -1 })).toThrow(/non-negative/);
    expect(() => new RateLimiter({ minIntervalMs: Number.NaN })).toThrow(/non-negative/);
  });

  it('caps concurrent tasks and releases the next waiter in order', async () => {
    const limiter = new RateLimiter({ maxConcurrent: 2, sleep: noSleep });
    const gates = [deferred(), deferred(), deferred(), deferred()];
    const started: number[] = [];
    const running = gates.map((gate, index) =>
      limiter.schedule(async () => {
        started.push(index);
        await gate.promise;
        return index;
      }),
    );
    await flush();
    expect(started).toEqual([0, 1]);
    gates[1]?.resolve(undefined);
    await flush();
    expect(started).toEqual([0, 1, 2]);
    gates[0]?.resolve(undefined);
    await flush();
    expect(started).toEqual([0, 1, 2, 3]);
    gates[2]?.resolve(undefined);
    gates[3]?.resolve(undefined);
    expect(await Promise.all(running)).toEqual([0, 1, 2, 3]);
  });


  it('hands a released slot to the queue before admitting a new caller', async () => {
    const limiter = new RateLimiter({ maxConcurrent: 1, sleep: noSleep });
    const first = await limiter.acquire();
    let secondReleased: (() => void) | undefined;
    let thirdReleased: (() => void) | undefined;
    let lateReleased: (() => void) | undefined;
    void limiter.acquire().then((release) => {
      secondReleased = release;
    });
    void limiter.acquire().then((release) => {
      thirdReleased = release;
    });
    first();
    void limiter.acquire().then((release) => {
      lateReleased = release;
    });
    await flush();
    expect(secondReleased).toBeDefined();
    expect(thirdReleased).toBeUndefined();
    expect(lateReleased).toBeUndefined();
    secondReleased?.();
    await flush();
    expect(thirdReleased).toBeDefined();
    expect(lateReleased).toBeUndefined();
    thirdReleased?.();
    await flush();
    expect(lateReleased).toBeDefined();
  });

  it('releases a slot when a task throws and ignores a repeated release', async () => {
    const limiter = new RateLimiter({ maxConcurrent: 1, sleep: noSleep });
    await expect(
      limiter.schedule(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(limiter.schedule(async () => 'next')).resolves.toBe('next');
    const release = await limiter.acquire();
    release();
    release();
    await expect(limiter.schedule(async () => 'after')).resolves.toBe('after');
  });

  it('spaces starts by minIntervalMs on the injected clock', async () => {
    let now = 0;
    const waits: number[] = [];
    const starts: number[] = [];
    const limiter = new RateLimiter({
      maxConcurrent: 2,
      minIntervalMs: 100,
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });
    await limiter.schedule(async () => {
      starts.push(now);
    });
    await limiter.schedule(async () => {
      starts.push(now);
    });
    await limiter.schedule(async () => {
      starts.push(now);
    });
    expect(waits).toEqual([100, 100]);
    expect(starts).toEqual([0, 100, 200]);
  });

  it('does not wait when the clock is already past the next slot', async () => {
    let now = 0;
    const waits: number[] = [];
    const limiter = new RateLimiter({
      minIntervalMs: 100,
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });
    await limiter.schedule(async () => {
      now += 250;
    });
    await limiter.schedule(async () => undefined);
    expect(waits).toEqual([]);
    expect(now).toBe(250);
  });

  it('uses the real timer when no sleep is injected', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter({ minIntervalMs: 5 });
    const first = limiter.schedule(async () => 'a');
    const second = limiter.schedule(async () => 'b');
    await vi.runAllTimersAsync();
    expect(await Promise.all([first, second])).toEqual(['a', 'b']);
    vi.useRealTimers();
  });
});

describe('retryAfterMs', () => {
  it('reads delta seconds and caps at a minute', () => {
    expect(retryAfterMs('3')).toBe(3000);
    expect(retryAfterMs(' 0 ')).toBe(0);
    expect(retryAfterMs('600')).toBe(60_000);
  });

  it('ignores absent, negative and date-shaped headers', () => {
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs('')).toBeUndefined();
    expect(retryAfterMs('-1')).toBeUndefined();
    expect(retryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT')).toBeUndefined();
  });
});

describe('retryDelayMs', () => {
  it('doubles from the base and applies fractional jitter', () => {
    expect(retryDelayMs(0, { baseMs: 1000, maxMs: 30_000, random: () => 0 })).toBe(500);
    expect(retryDelayMs(1, { baseMs: 1000, maxMs: 30_000, random: () => 1 })).toBe(2000);
    expect(retryDelayMs(2, { baseMs: 1000, maxMs: 30_000, random: () => 0.5 })).toBe(3000);
  });

  it('caps the delay and clamps a negative attempt to the base', () => {
    expect(retryDelayMs(10, { baseMs: 1000, maxMs: 5000, random: () => 1 })).toBe(5000);
    expect(retryDelayMs(-3, { baseMs: 1000, maxMs: 5000, random: () => 0 })).toBe(500);
    expect(retryDelayMs(0, { random: () => 0 })).toBe(500);
    const ranged = retryDelayMs(0, { baseMs: 100, maxMs: 100 });
    expect(ranged).toBeGreaterThanOrEqual(50);
    expect(ranged).toBeLessThanOrEqual(100);
  });
});

describe('isRetryableStatus', () => {
  it('retries throttles, transient 4xx and server faults', () => {
    for (const status of [408, 409, 425, 429, 500, 503, 599]) {
      expect(isRetryableStatus(status)).toBe(true);
    }
  });

  it('does not retry ordinary client refusals', () => {
    for (const status of [400, 401, 402, 403, 404, 422]) {
      expect(isRetryableStatus(status)).toBe(false);
    }
  });
});

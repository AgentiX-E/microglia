/**
 * The semantic embedder a memory-lane dispatch runs under, with a pre-registered CNY ceiling.
 *
 * The dispatch's LLM ceiling is checked before every chat call; embeddings happen inside the pack
 * builder and therefore need their own gate. The gate is a character-level upper bound at the list
 * rate (tokens are never more numerous than the characters that produced them), checked before each
 * batch, and the usage accessor subtracts the process meter's readings taken when the embedder was
 * created so a record carries only the calls this run made.
 */
import type { MemoryEmbedder } from '../memory/index.js';
import {
  EMBEDDING_CNY_PER_MILLION_TOKENS,
  MEMORY_LANE_EMBEDDING_CEILING_CNY,
  type DispatchEmbeddingInput,
} from './memory-lane-dispatch.js';

export type EmbeddingMeterReading = {
  readonly model: string;
  readonly calls: number;
  readonly inputs: number;
  readonly tokens: number;
};

export type EmbeddingMeter = () => EmbeddingMeterReading;

export type BudgetedEmbedderOptions = {
  readonly model: string;
  readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
  readonly meter: EmbeddingMeter;
  readonly ceilingCny?: number;
};

export type BudgetedEmbedder = {
  readonly embedder: MemoryEmbedder;
  readonly usage: () => DispatchEmbeddingInput;
};

export function createBudgetedEmbedder(options: BudgetedEmbedderOptions): BudgetedEmbedder {
  const ceiling = options.ceilingCny ?? MEMORY_LANE_EMBEDDING_CEILING_CNY;
  if (!Number.isFinite(ceiling) || ceiling <= 0) {
    throw new RangeError('embedding ceiling must be a positive number');
  }
  const before = options.meter();
  /**
   * Text-keyed vector cache shared by every task in the run.
   *
   * The memory lanes give each question its own store namespace, so the same conversation turn is
   * presented for embedding once per question; the provider returns the same vector for the same
   * text and model, and asking again is pure spend. The cache turns the second and later requests
   * for a turn into lookups, which is what keeps a per-question harness from billing the history
   * once per question.
   */
  const cache = new Map<string, readonly number[]>();
  /**
   * One embedding batch in flight at a time.
   *
   * A concurrent dispatch can ask for the same conversation turn from several waves at once. Two
   * callers that both checked the cache before either batch landed would buy the same vectors twice;
   * serializing the cache-miss path lets the second caller re-check after the first fills it, which
   * keeps the text cache a cache rather than a hint.
   */
  let chain: Promise<void> = Promise.resolve();
  const fill = async (texts: readonly string[]): Promise<readonly (readonly number[])[]> => {
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const text of texts) {
      if (cache.has(text) || seen.has(text)) continue;
      seen.add(text);
      missing.push(text);
    }
    if (missing.length > 0) {
      const chars = missing.reduce((sum, text) => sum + text.length, 0);
      const boundCny = (chars * EMBEDDING_CNY_PER_MILLION_TOKENS) / 1_000_000;
      const spentCny =
        ((options.meter().tokens - before.tokens) * EMBEDDING_CNY_PER_MILLION_TOKENS) / 1_000_000;
      if (spentCny + boundCny > ceiling + 1e-9) {
        throw new RangeError(
          `embedding ceiling CNY ${String(ceiling)} would be exceeded by a ${String(missing.length)}-input batch`,
        );
      }
      const vectors = await options.embed(missing);
      if (vectors.length !== missing.length) {
        throw new RangeError(
          `embedding provider returned ${String(vectors.length)} vectors for ${String(missing.length)} inputs`,
        );
      }
      for (let index = 0; index < missing.length; index += 1) {
        cache.set(missing[index]!, vectors[index]!);
      }
    }
    return texts.map((text) => cache.get(text)!);
  };
  return {
    embedder: {
      model: options.model,
      embed: async (texts) => {
        if (texts.length === 0) return [];
        let release: (() => void) | undefined;
        const previous = chain;
        chain = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await fill(texts);
        } finally {
          release?.();
        }
      },
    },
    usage: () => {
      const after = options.meter();
      return {
        model: after.model,
        calls: after.calls - before.calls,
        inputs: after.inputs - before.inputs,
        tokens: after.tokens - before.tokens,
      };
    },
  };
}

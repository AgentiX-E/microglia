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
  return {
    embedder: {
      model: options.model,
      embed: async (texts) => {
        if (texts.length === 0) return [];
        const chars = texts.reduce((sum, text) => sum + text.length, 0);
        const boundCny = (chars * EMBEDDING_CNY_PER_MILLION_TOKENS) / 1_000_000;
        const spentCny =
          ((options.meter().tokens - before.tokens) * EMBEDDING_CNY_PER_MILLION_TOKENS) / 1_000_000;
        if (spentCny + boundCny > ceiling + 1e-9) {
          throw new RangeError(
            `embedding ceiling CNY ${String(ceiling)} would be exceeded by a ${String(texts.length)}-input batch`,
          );
        }
        return options.embed(texts);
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

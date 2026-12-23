/**
 * Provider-side input bounds for embedding requests, expressed as a text contract.
 *
 * Zhipu `embedding-3` accepts at most 3072 tokens per input string. Its vocabulary is byte-level:
 * every token covers at least one UTF-8 byte, so a chunk of at most 3072 UTF-8 bytes can never
 * contain more than 3072 tokens, for ASCII and multi-byte text alike. Chunking on byte boundaries
 * therefore keeps a long statement embeddable without trusting a character heuristic, and pooling
 * the chunk vectors keeps one vector per statement for the store's cosine comparison.
 */
export const EMBEDDING_INPUT_MAX_BYTES = 3072;

/**
 * Split one embedding input into pieces that respect the provider's per-input byte bound.
 *
 * Splits only between code points: a chunk boundary falls on the start of the next UTF-8 sequence,
 * never inside a multi-byte character, and a lone surrogate is never handed to the provider. An
 * empty string stays one empty input, which is what the caller asked to embed.
 */
export function splitEmbeddingInput(
  text: string,
  maxBytes: number = EMBEDDING_INPUT_MAX_BYTES,
): readonly string[] {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('embedding input byte bound must be a positive integer');
  }
  if (text.length === 0) return [''];
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= maxBytes) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(bytes.length, start + maxBytes);
    // Back up from the cut until it lands on a code-point boundary: a continuation byte means the
    // cut would split a character (0b10xxxxxx are the UTF-8 continuation range).
    while (end < bytes.length && end > start && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    if (end === start) {
      throw new RangeError(`embedding input byte bound ${String(maxBytes)} cannot fit one code point`);
    }
    chunks.push(bytes.subarray(start, end).toString('utf8'));
    start = end;
  }
  return chunks;
}

/**
 * Combine the chunk vectors of one input into the single vector the store compares by cosine.
 *
 * The mean of the chunk vectors is the centroid of the statement's fragments; cosine against the
 * query then reflects how much of the statement shares the query's direction. Every chunk comes
 * from the same provider call shape, so vectors must agree in dimension and be non-empty.
 */
export function poolEmbeddingVectors(parts: readonly (readonly number[])[]): readonly number[] {
  if (parts.length === 0) throw new RangeError('embedding vector pooling needs at least one part');
  const first = parts[0]!;
  const dimension = first.length;
  if (dimension === 0) throw new RangeError('embedding vector pooling needs non-empty vectors');
  const sums = new Array<number>(dimension).fill(0);
  for (const part of parts) {
    if (part.length !== dimension) {
      throw new RangeError('embedding vectors to pool must share one dimension');
    }
    for (let index = 0; index < dimension; index += 1) {
      sums[index]! += part[index]!;
    }
  }
  return sums.map((sum) => sum / parts.length);
}

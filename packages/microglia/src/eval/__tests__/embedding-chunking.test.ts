import { describe, expect, it } from 'vitest';
import {
  EMBEDDING_INPUT_MAX_BYTES,
  poolEmbeddingVectors,
  splitEmbeddingInput,
} from '../embedding-chunking.js';

describe('embedding input chunking for the provider byte bound', () => {
  it('keeps short ASCII text as one unchanged chunk', () => {
    expect(splitEmbeddingInput('hello')).toEqual(['hello']);
    expect(splitEmbeddingInput('a'.repeat(EMBEDDING_INPUT_MAX_BYTES))).toEqual([
      'a'.repeat(EMBEDDING_INPUT_MAX_BYTES),
    ]);
  });

  it('keeps an empty input as one empty string', () => {
    expect(splitEmbeddingInput('')).toEqual(['']);
  });

  it('splits a long ASCII input at the byte bound without losing characters', () => {
    const text = 'a'.repeat(EMBEDDING_INPUT_MAX_BYTES * 2 + 7);
    const chunks = splitEmbeddingInput(text);
    expect(chunks.map((chunk) => chunk.length)).toEqual([
      EMBEDDING_INPUT_MAX_BYTES,
      EMBEDDING_INPUT_MAX_BYTES,
      7,
    ]);
    expect(chunks.join('')).toBe(text);
  });

  it('cuts between code points, never inside a multi-byte character', () => {
    // 'é' is two UTF-8 bytes; a 4-byte bound fits two of them and leaves the next whole.
    const chunks = splitEmbeddingInput('ééé', 4);
    expect(chunks).toEqual(['éé', 'é']);
    for (const chunk of chunks) expect(Buffer.byteLength(chunk, 'utf8')).toBeLessThanOrEqual(4);
  });

  it('backs up over a continuation byte that lands on the cut', () => {
    // 'aé' is three bytes; cutting at two lands inside 'é' and must back up to one byte.
    expect(splitEmbeddingInput('aé', 2)).toEqual(['a', 'é']);
  });

  it('handles astral code points as whole characters', () => {
    // '😀' is four UTF-8 bytes; a five-byte bound takes one emoji plus the following ASCII letter.
    const chunks = splitEmbeddingInput('😀a😀', 5);
    expect(chunks).toEqual(['😀a', '😀']);
    expect(chunks.join('')).toBe('😀a😀');
  });

  it('rejects a byte bound that cannot hold one code point', () => {
    expect(() => splitEmbeddingInput('é', 1)).toThrow(
      'embedding input byte bound 1 cannot fit one code point',
    );
  });

  it('rejects a non-positive or non-integer byte bound', () => {
    expect(() => splitEmbeddingInput('x', 0)).toThrow(
      'embedding input byte bound must be a positive integer',
    );
    expect(() => splitEmbeddingInput('x', 1.5)).toThrow(
      'embedding input byte bound must be a positive integer',
    );
  });
});

describe('embedding chunk vector pooling', () => {
  it('averages chunk vectors into one vector', () => {
    expect(poolEmbeddingVectors([[2, 4], [4, 0], [0, 2]])).toEqual([2, 2]);
    expect(poolEmbeddingVectors([[1, 2, 3]])).toEqual([1, 2, 3]);
  });

  it('rejects empty pools, empty vectors and mismatched dimensions', () => {
    expect(() => poolEmbeddingVectors([])).toThrow('embedding vector pooling needs at least one part');
    expect(() => poolEmbeddingVectors([[]])).toThrow('embedding vector pooling needs non-empty vectors');
    expect(() => poolEmbeddingVectors([[1, 2], [1]])).toThrow(
      'embedding vectors to pool must share one dimension',
    );
  });
});

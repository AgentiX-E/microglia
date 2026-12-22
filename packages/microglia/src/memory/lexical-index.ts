/**
 * Inverted index over knowledge statements.
 *
 * A linear scan would be correct and too slow the moment a host accumulates a
 * year of corrections. The index is rebuilt on open from the journal, which is
 * the honest cost of an embedded, crash-safe store: no separate index file to
 * fall out of sync with the data.
 *
 * ## Two tokenisations, one index
 *
 * Each document is posted under its surface tokens and under their Porter stems, and a query picks
 * one of the two through `RecallQuery.stemming`. Keeping both means the stemmed lookup costs a second
 * postings map rather than a second pass over the corpus at query time, and it keeps a request that
 * does not ask for stemming on exactly the ranking it had before. The document length and the average
 * length are shared because a stem is one token per token: only the token identities differ.
 */
import { present, stemToken, tokenize } from '../protocol/index.js';

/** Which token normalisation a lookup uses; `surface` is the behaviour every caller had before R378. */
export type LexicalTokenMode = 'surface' | 'stem';

type IndexedDocument = {
  readonly tokens: string[];
  readonly stemTokens: string[];
  readonly length: number;
};

export class LexicalIndex {
  private readonly postings = new Map<string, Set<string>>();
  private readonly stemPostings = new Map<string, Set<string>>();
  private readonly documents = new Map<string, IndexedDocument>();
  private totalLength = 0;

  public add(id: string, text: string): void {
    this.remove(id);
    const tokens = tokenize(text);
    const stemTokens = tokens.map(stemToken);
    this.documents.set(id, { tokens, stemTokens, length: tokens.length });
    this.totalLength += tokens.length;
    this.post(this.postings, tokens, id);
    this.post(this.stemPostings, stemTokens, id);
  }

  public remove(id: string): void {
    const existing = this.documents.get(id);
    if (!existing) return;
    this.documents.delete(id);
    this.totalLength -= existing.length;
    this.unpost(this.postings, existing.tokens, id);
    this.unpost(this.stemPostings, existing.stemTokens, id);
  }

  /** Candidate ids whose documents mention at least one query token. */
  public candidates(queryTokens: readonly string[], mode: LexicalTokenMode = 'surface'): Set<string> {
    const postings = this.postingsOf(mode);
    const result = new Set<string>();
    for (const token of queryTokens) {
      const bucket = postings.get(token);
      if (!bucket) continue;
      for (const id of bucket) result.add(id);
    }
    return result;
  }

  public documentFrequency(token: string, mode: LexicalTokenMode = 'surface'): number {
    return this.postingsOf(mode).get(token)?.size ?? 0;
  }

  public documentCount(): number {
    return this.documents.size;
  }

  public averageLength(): number {
    if (this.documents.size === 0) return 0;
    return this.totalLength / this.documents.size;
  }

  public tokensOf(id: string, mode: LexicalTokenMode = 'surface'): readonly string[] {
    const document = this.documents.get(id);
    if (document === undefined) return [];
    return mode === 'stem' ? document.stemTokens : document.tokens;
  }

  public lengthOf(id: string): number {
    return this.documents.get(id)?.length ?? 0;
  }

  private postingsOf(mode: LexicalTokenMode): Map<string, Set<string>> {
    return mode === 'stem' ? this.stemPostings : this.postings;
  }

  private post(target: Map<string, Set<string>>, tokens: readonly string[], id: string): void {
    for (const token of tokens) {
      let bucket = target.get(token);
      if (!bucket) {
        bucket = new Set<string>();
        target.set(token, bucket);
      }
      bucket.add(id);
    }
  }

  private unpost(target: Map<string, Set<string>>, tokens: readonly string[], id: string): void {
    for (const token of new Set(tokens)) {
      // The bucket cannot be missing. `add` creates one for every token it posts under this id, and
      // the only thing that deletes a bucket is this loop, after it has already taken every id out of
      // it. `if (!bucket) continue` stood here and was the file's one uncovered branch: a posting the
      // index lost track of would have been skipped in silence, leaving a stale document in the
      // candidate set and a `totalLength` that no longer described the index.
      const bucket = present(target.get(token), `a posting list for "${token}"`);
      bucket.delete(id);
      if (bucket.size === 0) target.delete(token);
    }
  }
}

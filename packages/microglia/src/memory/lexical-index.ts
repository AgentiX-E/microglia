/**
 * Inverted index over knowledge statements.
 *
 * A linear scan would be correct and too slow the moment a host accumulates a
 * year of corrections. The index is rebuilt on open from the journal, which is
 * the honest cost of an embedded, crash-safe store: no separate index file to
 * fall out of sync with the data.
 *
 * ## Surface postings now, stemmed postings on first use
 *
 * Each document is posted under its surface tokens. A query that asks for stemming
 * (`RecallQuery.stemming`) reads a second postings map keyed by Porter stems, built
 * the first time such a query arrives rather than beside the surface one at every
 * `add`. The first design kept both eagerly; at 100k items that doubled the
 * postings memory and tripped the R327 scale heap budget (443.6 MB against 256 MB
 * on CI) for a mode most callers never ask for. Building lazily leaves the default
 * path with exactly the memory it had before R378 and pays the second map only
 * where stemming is actually used. Document length and average length are shared
 * because a stem is one token per token: only the token identities differ.
 */
import { present, stemToken, tokenize } from '../protocol/index.js';

/** Which token normalisation a lookup uses; `surface` is the behaviour every caller had before R378. */
export type LexicalTokenMode = 'surface' | 'stem';

type IndexedDocument = {
  readonly tokens: readonly string[];
  readonly length: number;
  /** Filled on the first stemmed lookup that touches this document. */
  stemTokens?: readonly string[];
};

export class LexicalIndex {
  private readonly postings = new Map<string, Set<string>>();
  private stemPostings: Map<string, Set<string>> | null = null;
  private readonly documents = new Map<string, IndexedDocument>();
  private totalLength = 0;

  public add(id: string, text: string): void {
    this.remove(id);
    const tokens = tokenize(text);
    const document: IndexedDocument = { tokens, length: tokens.length };
    this.documents.set(id, document);
    this.totalLength += tokens.length;
    this.post(this.postings, tokens, id);
    if (this.stemPostings !== null) this.postStems(this.stemPostings, document, id);
  }

  public remove(id: string): void {
    const existing = this.documents.get(id);
    if (!existing) return;
    this.documents.delete(id);
    this.totalLength -= existing.length;
    this.unpost(this.postings, existing.tokens, id);
    if (this.stemPostings !== null) {
      this.unpost(this.stemPostings, this.stemsOf(existing), id);
    }
  }

  /** Candidate ids whose documents mention at least one query token. */
  public candidates(queryTokens: readonly string[], mode: LexicalTokenMode = 'surface'): Set<string> {
    const postings = mode === 'stem' ? this.ensureStemPostings() : this.postings;
    const result = new Set<string>();
    for (const token of queryTokens) {
      const bucket = postings.get(token);
      if (!bucket) continue;
      for (const id of bucket) result.add(id);
    }
    return result;
  }

  public documentFrequency(token: string, mode: LexicalTokenMode = 'surface'): number {
    const postings = mode === 'stem' ? this.ensureStemPostings() : this.postings;
    return postings.get(token)?.size ?? 0;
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
    return mode === 'stem' ? this.stemsOf(document) : document.tokens;
  }

  public lengthOf(id: string): number {
    return this.documents.get(id)?.length ?? 0;
  }

  /** The postings map for stemming, built from the documents the first time a stemmed lookup asks. */
  private ensureStemPostings(): Map<string, Set<string>> {
    if (this.stemPostings === null) {
      const stemPostings = new Map<string, Set<string>>();
      for (const [id, document] of this.documents) this.postStems(stemPostings, document, id);
      this.stemPostings = stemPostings;
    }
    return this.stemPostings;
  }

  private stemsOf(document: IndexedDocument): readonly string[] {
    if (document.stemTokens === undefined) document.stemTokens = document.tokens.map(stemToken);
    return document.stemTokens;
  }

  private postStems(stemPostings: Map<string, Set<string>>, document: IndexedDocument, id: string): void {
    this.post(stemPostings, this.stemsOf(document), id);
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

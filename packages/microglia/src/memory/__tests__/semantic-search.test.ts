import { describe, expect, it } from 'vitest';
import {
  createKnowledgeItem,
  defaultPolicy,
  type KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal, type MemoryEmbedder } from '../index.js';

const AT = 1_700_000_000_000;

function item(id: string, statement: string): KnowledgeItem {
  return createKnowledgeItem(
    {
      namespace: 'acme',
      kind: 'exemplar',
      scope: { task: 'memory.lane' },
      statement,
      evidence: { feedbackId: 'fb_1', runId: 'run_1', at: AT, weight: 0.9 },
      trust: 0.9,
      dedupeKey: id,
      tier: 'host-asserted',
    },
    defaultPolicy,
    AT,
    id,
  );
}

function keywordEmbedder(onCall: (texts: readonly string[]) => void = () => undefined): MemoryEmbedder {
  return {
    model: 'test-embed',
    embed: (texts) => {
      onCall(texts);
      return Promise.resolve(
        texts.map((text) =>
          text.includes('stayed') || text.includes('holiday duration budget') ? [1, 0] : [0, 1],
        ),
      );
    },
  };
}

describe('semantic retrieval in the embedded store', () => {
  it('ranks a semantic match above a lexically overlapping distractor at weight 1', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: keywordEmbedder(),
      weight: 1,
    });
    await memory.putKnowledge(item('a', 'holiday stayed fourteen days'));
    await memory.putKnowledge(item('b', 'duration budget review'));

    const hits = await memory.search({
      task: 'memory.lane',
      text: 'holiday duration budget',
      namespace: 'acme',
    });
    expect(hits.map((hit) => hit.item.id)).toEqual(['a', 'b']);
    expect(hits[0]?.semantic).toBe(1);
    expect(hits[1]?.semantic).toBe(0);
    expect(hits[0]?.lexical).toBeGreaterThan(0);
    expect(hits[1]?.lexical).toBeGreaterThan(hits[0]!.lexical);
    await memory.close();
  });

  it('blends lexical and semantic relevance by weight and flips the order', async () => {
    const lexical = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: keywordEmbedder(),
      weight: 0.2,
    });
    const semantic = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: keywordEmbedder(),
      weight: 0.8,
    });
    for (const memory of [lexical, semantic]) {
      await memory.putKnowledge(item('a', 'holiday stayed fourteen days'));
      await memory.putKnowledge(item('b', 'duration budget review'));
    }
    const query = { task: 'memory.lane', text: 'holiday duration budget', namespace: 'acme' };
    expect((await lexical.search(query)).map((hit) => hit.item.id)).toEqual(['b', 'a']);
    expect((await semantic.search(query)).map((hit) => hit.item.id)).toEqual(['a', 'b']);
    await lexical.close();
    await semantic.close();
  });

  it('embeds each item once, caches by statement, and drops the cache on rewrite and erase', async () => {
    const seen: string[][] = [];
    const embedder = keywordEmbedder((texts) => {
      seen.push([...texts]);
    });
    const memory = await EmbeddedMemory.open(new MemoryJournal(), { embedder, weight: 0.5 });
    await memory.putKnowledge(item('a', 'holiday stayed fourteen days'));
    await memory.putKnowledge(item('b', 'duration budget review'));
    const query = { task: 'memory.lane', text: 'holiday duration budget', namespace: 'acme' };
    await memory.search(query);
    await memory.search(query);
    // Two searches: the query is embedded twice, the two items once in the first search.
    expect(seen).toEqual([
      ['holiday duration budget'],
      ['holiday stayed fourteen days', 'duration budget review'],
      ['holiday duration budget'],
    ]);

    await memory.putKnowledge(item('a', 'holiday stayed twenty days'));
    await memory.search(query);
    expect(seen).toHaveLength(5);
    expect(seen[4]).toEqual(['holiday stayed twenty days']);

    await memory.forget({ ids: ['a'] }, defaultPolicy, AT + 10);
    const hits = await memory.search(query);
    expect(hits.map((hit) => hit.item.id)).toEqual(['b']);
    // Only the query is embedded: b stayed cached and the erased item is gone.
    expect(seen).toHaveLength(6);
    expect(seen[5]).toEqual(['holiday duration budget']);
    await memory.close();
  });

  it('keeps hits without a semantic field when no embedder is configured', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    await memory.putKnowledge(item('a', 'holiday stayed fourteen days'));
    const hits = await memory.search({
      task: 'memory.lane',
      text: 'holiday duration budget',
      namespace: 'acme',
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]).not.toHaveProperty('semantic');
    await memory.close();
  });

  it('does not call the embedder for an empty store and clamps negative cosine to zero', async () => {
    let calls = 0;
    const empty = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: keywordEmbedder(() => {
        calls += 1;
      }),
      weight: 1,
    });
    expect(
      await empty.search({ task: 'memory.lane', text: 'holiday', namespace: 'acme' }),
    ).toEqual([]);
    expect(calls).toBe(0);
    await empty.close();

    const negative = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'opposite',
        embed: (texts) => Promise.resolve(texts.map(() => [1, 0])),
      },
      weight: 1,
    });
    await negative.putKnowledge(item('a', 'unrelated wording'));
    // Query vector [1, 0]; item vectors are [1, 0] unless the keyword map flips the query.
    const hits = await negative.search({
      task: 'memory.lane',
      text: 'holiday duration budget',
      namespace: 'acme',
    });
    expect(hits[0]?.semantic).toBe(1);

    await negative.putKnowledge(item('b', 'stayed'));
    const opposite = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'opposite',
        embed: (texts) =>
          Promise.resolve(texts.map((text) => (text === 'question' ? [1, 0] : [-1, 0]))),
      },
      weight: 1,
    });
    await opposite.putKnowledge(item('a', 'unrelated wording'));
    const clamped = await opposite.search({
      task: 'memory.lane',
      text: 'question',
      namespace: 'acme',
    });
    expect(clamped[0]?.semantic).toBe(0);
    await negative.close();
    await opposite.close();
  });

  it('refuses invalid semantic options and malformed embedder replies', async () => {
    const journal = new MemoryJournal();
    await expect(
      EmbeddedMemory.open(journal, { embedder: keywordEmbedder(), weight: 0 }),
    ).rejects.toThrow('semantic weight must be in (0, 1]');
    await expect(
      EmbeddedMemory.open(journal, { embedder: keywordEmbedder(), weight: 1.5 }),
    ).rejects.toThrow('semantic weight must be in (0, 1]');
    await expect(
      EmbeddedMemory.open(journal, {
        embedder: { model: '  ', embed: () => Promise.resolve([]) },
        weight: 0.5,
      }),
    ).rejects.toThrow('semantic embedder must name a model');

    const noVector = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: { model: 'empty', embed: () => Promise.resolve([]) },
      weight: 0.5,
    });
    await noVector.putKnowledge(item('a', 'holiday stayed fourteen days'));
    await expect(
      noVector.search({ task: 'memory.lane', text: 'holiday', namespace: 'acme' }),
    ).rejects.toThrow('semantic embedder returned no query vector');
    await noVector.close();

    let call = 0;
    const shortBatch = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'short',
        embed: (texts) => {
          call += 1;
          return Promise.resolve(
            call === 1 ? texts.map(() => [1, 0]) : [[1, 0]].slice(0, Math.min(1, texts.length)),
          );
        },
      },
      weight: 0.5,
    });
    await shortBatch.putKnowledge(item('a', 'first statement'));
    await shortBatch.putKnowledge(item('b', 'second statement'));
    await expect(
      shortBatch.search({ task: 'memory.lane', text: 'query', namespace: 'acme' }),
    ).rejects.toThrow('returned 1 vectors for 2 statements');
    await shortBatch.close();

    const mismatch = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'mismatch',
        embed: (texts) =>
          Promise.resolve(texts.map((text) => (text.includes('query') ? [1, 0] : [1, 0, 0]))),
      },
      weight: 0.5,
    });
    await mismatch.putKnowledge(item('a', 'first statement'));
    await expect(
      mismatch.search({ task: 'memory.lane', text: 'query', namespace: 'acme' }),
    ).rejects.toThrow('embedding dimension mismatch');
    await mismatch.close();

    const nonFinite = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'nan',
        embed: (texts) =>
          Promise.resolve(texts.map((text) => (text.includes('query') ? [Number.NaN, 0] : [1, 0]))),
      },
      weight: 0.5,
    });
    await nonFinite.putKnowledge(item('a', 'first statement'));
    await expect(
      nonFinite.search({ task: 'memory.lane', text: 'query', namespace: 'acme' }),
    ).rejects.toThrow('embedding carries a non-finite value');
    await nonFinite.close();
  });

  it('scores a zero vector as zero similarity', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal(), {
      embedder: {
        model: 'zero',
        embed: (texts) => Promise.resolve(texts.map(() => [0, 0])),
      },
      weight: 1,
    });
    await memory.putKnowledge(item('a', 'first statement'));
    const hits = await memory.search({ task: 'memory.lane', text: 'query', namespace: 'acme' });
    expect(hits[0]?.semantic).toBe(0);
    await memory.close();
  });
});

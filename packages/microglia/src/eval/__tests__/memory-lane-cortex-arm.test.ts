import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORTEX_ADMIT_THRESHOLD, CORTEX_MEMORY_TABLE } from '../../memory/cortex-contract.js';
import { CortexJournal, EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import type { CortexMemoryValue } from '../../memory/cortex-contract.js';
import type { KnowledgeItem } from '../../protocol/index.js';
import { InMemoryCortexStorage } from '../in-memory-cortex-storage.js';
import {
  CORTEX_ARM_LIMITATIONS,
  CORTEX_ARM_NAMES,
  CORTEX_ARM_PRESETS,
  CORTEX_LANE_TASK,
  CORTEX_MEMORY_ARM,
  CORTEX_PACK_LIMIT,
  CORTEX_PACK_MAX_CHARS,
  CORTEX_WINDOW_CHARS,
  answerStyleOf,
  cortexArmNeedsEmbedding,
  cortexArmPresetOf,
  cortexLanePack,
  ingestLaneTask,
  laneChunkId,
  laneChunkItems,
  laneChunks,
  laneTurnItems,
  laneTurnStatements,
  memoryArmChoiceOf,
  memoryArmLimitations,
  openCortexLaneArm,
  openCortexLaneStorage,
  renderPackHits,
  renderWindowedPack,
} from '../memory-lane-cortex-arm.js';
import {
  locomoTasks,
  longMemEvalTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from '../memory-lane-adapters.js';
import type { SearchHit } from '../../memory/index.js';
import { stripValidityAnnotations } from '../memory-validity-pack.js';

const LONG_MEM_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const longMemTasks = longMemEvalTasks(JSON.parse(readFileSync(LONG_MEM_FIXTURE, 'utf8')) as unknown);
const locomoTasksFixture = locomoTasks(JSON.parse(readFileSync(LOCOMO_FIXTURE, 'utf8')) as unknown);

function lmeTask(overrides: Partial<LongMemEvalTask> = {}): LongMemEvalTask {
  return {
    id: 'q-1',
    benchmark: 'longmemeval-s',
    questionType: 'single-session-user',
    question: 'What did the user order?',
    answer: 'tea',
    questionDate: '2023/05/20 (Sat) 18:06',
    abstention: false,
    history: [
      { role: 'user', content: 'I ordered tea.', at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
      { role: 'assistant', content: 'Tea is a  fine\n\nchoice.', at: '2023/05/19 (Fri) 10:01', sessionId: 's1' },
    ],
    evidenceSessionIds: ['s1'],
    ...overrides,
  };
}

function locomoTask(overrides: Partial<LocomoTask> = {}): LocomoTask {
  return {
    id: 'conv-1:q0',
    benchmark: 'locomo10',
    sampleId: 'conv-1',
    index: 0,
    category: 4,
    question: 'What did she study?',
    answer: 'adoption agencies',
    evidence: ['D1:1'],
    history: [
      {
        role: 'user',
        content: 'I studied adoption agencies.',
        at: '1:56 pm on 8 May, 2023',
        sessionId: 'session_1',
        diaId: 'D1:1',
        speaker: 'Ann',
      },
      {
        role: 'user',
        content: 'Look at this picture.',
        at: '1:57 pm on 8 May, 2023',
        sessionId: 'session_1',
        diaId: 'D1:2',
        speaker: 'Ann',
        caption: 'a white   cat',
      },
    ],
    ...overrides,
  };
}

/** Wrap knowledge items as search hits with a descending score, preserving order. */
function hitsOf(items: readonly KnowledgeItem[]): readonly SearchHit[] {
  return items.map((item, index) => ({
    item,
    lexical: 1 - index / 10,
    score: 1 - index / 10,
  }));
}

describe('the strict memory-layer choice', () => {
  it('maps empty and none to the baseline and cortex to the R377 preset', () => {
    expect(memoryArmChoiceOf('')).toBe('none');
    expect(memoryArmChoiceOf('none')).toBe('none');
    expect(memoryArmChoiceOf('cortex')).toBe(cortexArmPresetOf(CORTEX_MEMORY_ARM));
    expect(memoryArmChoiceOf(' cortex ')).toBe(cortexArmPresetOf(CORTEX_MEMORY_ARM));
    expect(memoryArmChoiceOf('cortex-notes-session-stem')?.name).toBe('cortex-notes-session-stem');
  });

  it('refuses any other spelling instead of falling back to the baseline', () => {
    expect(() => memoryArmChoiceOf('Cortex')).toThrow("memory layer must be none or one of cortex-memory");
    expect(() => memoryArmChoiceOf('embedding')).toThrow('memory layer must be none or one of');
    expect(() => memoryArmChoiceOf('embedding')).toThrow("not 'embedding'");
  });
});

describe('memory arm presets and limitations', () => {
  it('names every preset once, keeps the R377 arm first and resolves each by name', () => {
    expect(new Set(CORTEX_ARM_NAMES).size).toBe(CORTEX_ARM_PRESETS.length);
    expect(CORTEX_ARM_NAMES[0]).toBe(CORTEX_MEMORY_ARM);
    for (const name of CORTEX_ARM_NAMES) expect(cortexArmPresetOf(name)?.name).toBe(name);
    expect(cortexArmPresetOf('cortex')).toBeUndefined();
    expect(cortexArmPresetOf('cortex-memory-session')?.evidence).toBe('transcript');
    expect(cortexArmPresetOf('cortex-notes-session')?.granularity).toBe('session');
  });

  it('keeps the R377 limitation list verbatim and gives later arms a configuration line', () => {
    expect(memoryArmLimitations(CORTEX_MEMORY_ARM)).toEqual(CORTEX_ARM_LIMITATIONS);
    const turn = memoryArmLimitations('cortex-notes');
    expect(turn).toHaveLength(5);
    expect(turn).toContain(
      'the transcript is withheld in this arm: the rendered memory notes are the only evidence the answer sees',
    );
    expect(turn[turn.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=surface limit=8 maxChars=4000",
    );
    const sessionStem = memoryArmLimitations('cortex-notes-session-stem');
    expect(sessionStem[turn.length - 1]).toBe(
      "this arm's configuration: granularity=session retrieval=stemmed limit=4 maxChars=16000",
    );
    expect(sessionStem).toContain(
      'the cortex arm ingests one verbatim memory item per transcript session (no model call) and retrieves a lexical top-k pack under a character budget; the rendered pack is stored per item so the prompt hash replays without the store',
    );
    const transcriptSession = memoryArmLimitations('cortex-memory-session');
    expect(transcriptSession).toHaveLength(4);
    expect(transcriptSession).not.toContain(
      'the transcript is withheld in this arm: the rendered memory notes are the only evidence the answer sees',
    );
    const windowed = memoryArmLimitations('cortex-notes-stem-window');
    expect(windowed[windowed.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=stemmed limit=8 maxChars=4000 window=1",
    );
    const concise = memoryArmLimitations('cortex-notes-stem-concise');
    expect(concise[concise.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=stemmed limit=8 maxChars=4000 style=concise",
    );
    const both = memoryArmLimitations('cortex-notes-stem-window-concise');
    expect(both[both.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=stemmed limit=8 maxChars=4000 window=1 style=concise",
    );
    const transcriptConcise = memoryArmLimitations('cortex-memory-concise');
    expect(transcriptConcise).toHaveLength(4);
    expect(transcriptConcise[transcriptConcise.length - 1]).toContain('style=concise');
    const rehearsal = memoryArmLimitations('cortex-notes-window-stem-time-budget48k-rehearsal');
    expect(rehearsal.some((line) => line.startsWith('read-side rehearsal style (Chain-of-Note)'))).toBe(true);
    expect(rehearsal[rehearsal.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=48 maxChars=48000 windowChars=1600 style=rehearsal time=normalized",
    );
    expect(() => memoryArmLimitations('cortex-unknown')).toThrow('unknown memory arm: cortex-unknown');
  });

  it('reads the answer style from the arm name and defaults absent or unknown arms to plain', () => {
    expect(answerStyleOf('cortex-notes-stem-window-concise')).toBe('concise');
    expect(answerStyleOf('cortex-memory-concise')).toBe('concise');
    expect(answerStyleOf('cortex-notes-window-stem-time-budget48k-rehearsal')).toBe('rehearsal');
    expect(answerStyleOf('cortex-notes-window-stem-time-budget48k')).toBe('plain');
    expect(answerStyleOf('cortex-memory')).toBe('plain');
    expect(answerStyleOf('cortex-notes-stem-window')).toBe('plain');
    expect(answerStyleOf('no-memory-baseline')).toBe('plain');
  });

  it('names the window, concise and time arms as separate presets in registry order', () => {
    expect(CORTEX_ARM_NAMES).toEqual([
      'cortex-memory',
      'cortex-memory-session',
      'cortex-notes',
      'cortex-notes-stem',
      'cortex-notes-session',
      'cortex-notes-session-stem',
      'cortex-notes-stem-window',
      'cortex-notes-stem-concise',
      'cortex-notes-stem-window-concise',
      'cortex-memory-concise',
      'cortex-notes-stem-window-time',
      'cortex-notes-stem-window-concise-time',
      'cortex-notes-session-stem-time',
      'cortex-notes-session-stem-time-hybrid',
      'cortex-notes-session-stem-time-dense',
      'cortex-notes-stem-window-concise-time-hybrid',
      'cortex-notes-stem-window-concise-time-dense',
      'cortex-notes-window-stem-time',
      'cortex-notes-window-stem-concise-time',
      'cortex-notes-window-stem-time-hybrid-pre32',
      'cortex-notes-window-stem-time-polarity',
      'cortex-notes-window-stem-time-polarity-tail',
      'cortex-notes-window-stem-time-hybrid-pre32-polarity',
      'cortex-notes-window-stem-time-polarity-validity',
          'cortex-notes-window-stem-time-budget32k',
          'cortex-notes-window-stem-time-budget48k',
          'cortex-notes-window-stem-time-budget48k-rehearsal',
    ]);
    expect(cortexArmPresetOf('cortex-notes-session-stem-time-hybrid')?.semantic).toEqual({
      weight: 0.5,
      embeddingModel: 'embedding-3',
    });
    expect(cortexArmPresetOf('cortex-notes-session-stem-time-dense')?.semantic).toEqual({
      weight: 1,
      embeddingModel: 'embedding-3',
    });
    expect(cortexArmPresetOf('cortex-notes-stem')).not.toHaveProperty('semantic');
    expect(cortexArmNeedsEmbedding('cortex-notes-session-stem-time-hybrid')).toBe(true);
    expect(cortexArmNeedsEmbedding('cortex-notes-session-stem-time')).toBe(false);
    expect(cortexArmPresetOf('cortex-notes-stem-window')?.window).toBe(1);
    expect(cortexArmPresetOf('cortex-notes-stem-window')?.style).toBeUndefined();
    expect(cortexArmPresetOf('cortex-memory-concise')?.evidence).toBe('transcript');
    expect(cortexArmPresetOf('cortex-notes-stem-window-time')?.time).toBe(true);
    expect(cortexArmPresetOf('cortex-notes-stem-window-time')?.style).toBeUndefined();
    expect(cortexArmPresetOf('cortex-notes-stem-window-concise-time')?.style).toBe('concise');
    expect(cortexArmPresetOf('cortex-notes-session-stem-time')?.granularity).toBe('session');
    expect(cortexArmPresetOf('cortex-notes-stem')).not.toHaveProperty('time');
    expect(cortexArmPresetOf('cortex-notes-window-stem-time-hybrid-pre32')).toEqual({
      name: 'cortex-notes-window-stem-time-hybrid-pre32',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      semantic: { weight: 0.5, embeddingModel: 'embedding-3' },
      prefilter: { k: 32 },
    });
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time-hybrid-pre32')).toBe(true);
    expect(cortexArmPresetOf('cortex-notes-window-stem-time-polarity')).toEqual({
      name: 'cortex-notes-window-stem-time-polarity',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      polarityRead: 'head',
    });
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time-polarity')).toBe(false);
    expect(cortexArmPresetOf('cortex-notes-window-stem-time-polarity-tail')).toEqual({
      name: 'cortex-notes-window-stem-time-polarity-tail',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      polarityRead: 'tail',
    });
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time-polarity-tail')).toBe(false);
    expect(cortexArmPresetOf('cortex-notes-window-stem-time-hybrid-pre32-polarity')).toEqual({
      name: 'cortex-notes-window-stem-time-hybrid-pre32-polarity',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      semantic: { weight: 0.5, embeddingModel: 'embedding-3' },
      prefilter: { k: 32 },
      polarityRead: 'head',
    });
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time-hybrid-pre32-polarity')).toBe(true);
    const combinedArm = memoryArmLimitations('cortex-notes-window-stem-time-hybrid-pre32-polarity');
    expect(combinedArm.join(' ')).toContain('read-side polarity policy');
    expect(combinedArm.join(' ')).toContain('lexical top-32 window shortlist');
    expect(combinedArm[combinedArm.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized semantic=hybrid(embedding-3,weight=0.5) prefilter=lexical-top32 read=polarity",
    );
    expect(cortexArmPresetOf('cortex-notes-window-stem-time-polarity-validity')).toEqual({
      name: 'cortex-notes-window-stem-time-polarity-validity',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      polarityRead: 'head',
      validityField: true,
    });
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time-polarity-validity')).toBe(false);
    const validityArm = memoryArmLimitations('cortex-notes-window-stem-time-polarity-validity');
    expect(validityArm.join(' ')).toContain('read-side validity field');
    expect(validityArm[validityArm.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized read=polarity validity=spans",
    );
    expect(laneChunkId('t', 7)).toBe('t#m0007');
  });

  it('declares time normalisation in the limitation lines of the arms that resolve dates', () => {
    const timeArm = memoryArmLimitations('cortex-notes-stem-window-concise-time');
    expect(timeArm).toContain(
      "relative time words are rewritten against each turn's timestamp at ingestion (protocol/time.ts); ambiguous spans such as \"last weekend\" or \"a few days ago\" are left verbatim",
    );
    expect(timeArm[timeArm.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=stemmed limit=8 maxChars=4000 window=1 style=concise time=normalized",
    );
    const sessionTime = memoryArmLimitations('cortex-notes-session-stem-time');
    expect(sessionTime[sessionTime.length - 1]).toBe(
      "this arm's configuration: granularity=session retrieval=stemmed limit=4 maxChars=16000 time=normalized",
    );
    expect(memoryArmLimitations('cortex-notes-stem-window-concise').join(' ')).not.toContain(
      'relative time words are rewritten',
    );
    const prefiltered = memoryArmLimitations('cortex-notes-window-stem-time-hybrid-pre32');
    expect(prefiltered).toContain(
      "only the stemmed lexical top-32 window shortlist of the task's own cortex store is ingested into the embedding store, so the embedding bill follows the shortlist width; a chunk ranked below the shortlist cannot be recovered by cosine",
    );
    expect(prefiltered[prefiltered.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized semantic=hybrid(embedding-3,weight=0.5) prefilter=lexical-top32",
    );
    const polarity = memoryArmLimitations('cortex-notes-window-stem-time-polarity');
    expect(polarity.join(' ')).toContain(
      "read-side polarity policy: the question's temporal frame is detected (past or current), up to three dated notes sharing a content word with the question are rendered first in the order that pole names, and one frame line states the preference; ingestion, retrieval and the retrieved rows are unchanged",
    );
    expect(polarity[polarity.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized read=polarity",
    );
    const tailPolarity = memoryArmLimitations('cortex-notes-window-stem-time-polarity-tail');
    expect(tailPolarity.join(' ')).toContain(
      "read-side polarity frame: the question's temporal frame is detected (past or current) and one frame line is appended below the notes when a dated note shares a content word with the question; note order, ingestion, retrieval and the retrieved rows are unchanged, so a repeated pack keeps its prompt prefix",
    );
    expect(tailPolarity[tailPolarity.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized read=polarity-tail",
    );
    const nonPolarity = memoryArmLimitations('cortex-notes-window-stem-time');
    expect(nonPolarity.join(' ')).not.toContain('read-side polarity policy');
    expect(nonPolarity[nonPolarity.length - 1]).not.toContain('read=polarity');
    const windowTime = memoryArmLimitations('cortex-notes-window-stem-time');
    expect(windowTime.join(' ')).toContain(
      'the cortex arm ingests one verbatim memory item per 1,600-character window of a transcript session, packing consecutive turns without splitting a turn or crossing a session (no model call)',
    );
    expect(windowTime[windowTime.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 time=normalized",
    );
    expect(cortexArmPresetOf('cortex-notes-window-stem-time')?.limit).toBe(16);
    expect(cortexArmPresetOf('cortex-notes-window-stem-time')?.maxChars).toBe(16000);
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-time')).toBe(false);
    const windowConcise = memoryArmLimitations('cortex-notes-window-stem-concise-time');
    expect(answerStyleOf('cortex-notes-window-stem-concise-time')).toBe('concise');
    expect(windowConcise[windowConcise.length - 1]).toBe(
      "this arm's configuration: granularity=window retrieval=stemmed limit=16 maxChars=16000 windowChars=1600 style=concise time=normalized",
    );
    expect(windowConcise.join(' ')).toContain('1,600-character window');
    expect(cortexArmPresetOf('cortex-notes-window-stem-concise-time')?.granularity).toBe('window');
    expect(cortexArmPresetOf('cortex-notes-window-stem-concise-time')?.style).toBe('concise');
    expect(cortexArmNeedsEmbedding('cortex-notes-window-stem-concise-time')).toBe(false);
    const hybrid = memoryArmLimitations('cortex-notes-session-stem-time-hybrid');
    expect(hybrid[hybrid.length - 1]).toBe(
      "this arm's configuration: granularity=session retrieval=stemmed limit=4 maxChars=16000 time=normalized semantic=hybrid(embedding-3,weight=0.5)",
    );
    expect(hybrid.join(' ')).toContain('retrieval blends embedding cosine (weight 0.5) with BM25');
    const dense = memoryArmLimitations('cortex-notes-stem-window-concise-time-dense');
    expect(dense[dense.length - 1]).toBe(
      "this arm's configuration: granularity=turn retrieval=stemmed limit=8 maxChars=4000 window=1 style=concise time=normalized semantic=dense(embedding-3,weight=1)",
    );
  });
});

describe('turn statements and items', () => {
  it('renders LongMemEval turns with session id, timestamp and role on one line', () => {
    const statements = laneTurnStatements(lmeTask());
    expect(statements).toEqual([
      '[2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.',
      '[2023/05/19 (Fri) 10:01] (s1) assistant: Tea is a fine choice.',
    ]);
  });

  it('renders LoCoMo turns with dia id, speaker and an optional image caption', () => {
    const statements = laneTurnStatements(locomoTask());
    expect(statements).toEqual([
      '[D1:1 @ 1:56 pm on 8 May, 2023] Ann: I studied adoption agencies.',
      '[D1:2 @ 1:57 pm on 8 May, 2023] Ann: Look at this picture. [image: a white cat]',
    ]);
  });

  it('covers every turn of a real fixture task without losing a message', () => {
    const task = longMemTasks[0]!;
    expect(laneTurnStatements(task)).toHaveLength(task.history.length);
    expect(laneTurnStatements(locomoTasksFixture[0]!)).toHaveLength(locomoTasksFixture[0]!.history.length);
  });

  it('builds one active host-asserted exemplar per turn under the task namespace', () => {
    const items = laneTurnItems(lmeTask());
    expect(items).toHaveLength(2);
    expect(items[0]?.id).toBe('q-1#m0000');
    expect(items[1]?.id).toBe('q-1#m0001');
    expect(items[0]?.namespace).toBe('q-1');
    expect(items[0]?.scope).toEqual({ task: CORTEX_LANE_TASK });
    expect(items[0]?.kind).toBe('exemplar');
    expect(items[0]?.tier).toBe('host-asserted');
    expect(items[0]?.status).toBe('active');
    expect(items[0]?.confidence).toBeGreaterThanOrEqual(CORTEX_ADMIT_THRESHOLD);
  });

  it('uses the LoCoMo task id for ids and namespace', () => {
    const items = laneTurnItems(locomoTask());
    expect(items.map((item) => item.id)).toEqual(['conv-1:q0#m0000', 'conv-1:q0#m0001']);
    expect(items[1]?.namespace).toBe('conv-1:q0');
    expect(items[1]?.statement).toContain('[image: a white cat]');
  });
});

describe('window granularity', () => {
  const taskWithSessions = lmeTask({
    history: [
      { role: 'user', content: 'I ordered tea.', at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
      { role: 'user', content: 'I also ordered cake.', at: '2023/05/19 (Fri) 10:01', sessionId: 's1' },
      { role: 'user', content: 'The cake was fresh.', at: '2023/05/19 (Fri) 10:02', sessionId: 's1' },
      { role: 'user', content: 'Later I bought bread.', at: '2023/05/20 (Sat) 09:00', sessionId: 's2' },
    ],
  });

  it('joins consecutive turns of one session until the next line would exceed the window', () => {
    const statements = laneTurnStatements(taskWithSessions, false);
    const windowChars = statements[0]!.length + 1 + statements[1]!.length;
    expect(windowChars).toBeLessThan(CORTEX_WINDOW_CHARS);
    const chunks = laneChunks(taskWithSessions, 'window', false, windowChars);
    expect(chunks.map((chunk) => chunk.turns)).toEqual([[0, 1], [2], [3]]);
    expect(chunks[0]!.statement).toBe(`${statements[0]}\n${statements[1]}`);
    expect(chunks[2]!.statement).toBe(statements[3]);
  });

  it('never splits a turn longer than the window and never crosses a session boundary', () => {
    const long = lmeTask({
      history: [
        { role: 'user', content: 'x'.repeat(400), at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
        { role: 'user', content: 'short.', at: '2023/05/19 (Fri) 10:01', sessionId: 's1' },
        { role: 'user', content: 'next session.', at: '2023/05/20 (Sat) 09:00', sessionId: 's2' },
      ],
    });
    const chunks = laneChunks(long, 'window', false, 200);
    expect(chunks.map((chunk) => chunk.turns)).toEqual([[0], [1], [2]]);
    expect(chunks[0]!.statement).toContain('x'.repeat(400));
    expect(chunks[1]!.statement).not.toContain('next session');
  });

  it('uses the declared default window width and refuses a non-positive width', () => {
    expect(CORTEX_WINDOW_CHARS).toBe(1600);
    const defaults = laneChunks(taskWithSessions, 'window');
    expect(defaults).toHaveLength(2);
    expect(defaults.map((chunk) => chunk.turns)).toEqual([[0, 1, 2], [3]]);
    expect(() => laneChunks(taskWithSessions, 'window', false, 0)).toThrow(
      'windowChars must be a positive integer',
    );
    expect(() => laneChunks(taskWithSessions, 'window', false, 1.5)).toThrow(
      'windowChars must be a positive integer',
    );
  });

  it('keeps the original session and turn chunking unchanged', () => {
    expect(laneChunks(taskWithSessions, 'session').map((chunk) => chunk.turns)).toEqual([[0, 1, 2], [3]]);
    expect(laneChunks(taskWithSessions, 'turn').map((chunk) => chunk.turns)).toEqual([[0], [1], [2], [3]]);
  });
});

describe('pack rendering', () => {
  const items = laneTurnItems(lmeTask());

  it('renders each hit as a bullet and keeps hit order', () => {
    const hits = hitsOf(items);
    const pack = renderPackHits(hits, 500);
    expect(pack.ids).toEqual(['q-1#m0000', 'q-1#m0001']);
    expect(pack.rendered).toBe(
      '- [2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.\n' +
        '- [2023/05/19 (Fri) 10:01] (s1) assistant: Tea is a fine choice.',
    );
  });

  it('uses the declared default budget when none is passed', () => {
    const pack = renderPackHits(hitsOf(items));
    expect(pack.ids).toEqual(['q-1#m0000', 'q-1#m0001']);
    expect(CORTEX_PACK_MAX_CHARS).toBe(4000);
  });

  it('stops before a line that would exceed the budget once the pack has a head', () => {
    const hits = hitsOf(items);
    const firstLineLength = '- [2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.'.length;
    const pack = renderPackHits(hits, firstLineLength);
    expect(pack.ids).toEqual(['q-1#m0000']);
    expect(pack.rendered).toBe('- [2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.');
    // The second line is longer than the first, so neither fits in `firstLineLength - 1`.
    expect(renderPackHits(hits, firstLineLength - 1)).toEqual({ rendered: '', ids: [] });
    expect(renderPackHits(hits, 0)).toEqual({ rendered: '', ids: [] });
  });

  it('skips an oversized head hit and admits the first hit that fits, then stops at the next overflow', () => {
    const longHead = laneTurnItems(
      lmeTask({ history: [{ role: 'user', content: 'x'.repeat(600), at: '2023/05/19 (Fri) 10:00', sessionId: 's1' }, { role: 'user', content: 'I ordered tea.', at: '2023/05/19 (Fri) 10:01', sessionId: 's1' }, { role: 'user', content: 'y'.repeat(600), at: '2023/05/19 (Fri) 10:02', sessionId: 's1' }, { role: 'user', content: 'short.', at: '2023/05/19 (Fri) 10:03', sessionId: 's1' }] }),
    );
    const hits = hitsOf(longHead);
    const headLine = `- [2023/05/19 (Fri) 10:00] (s1) user: ${'x'.repeat(600)}`.length;
    const secondLine = `- [2023/05/19 (Fri) 10:01] (s1) user: I ordered tea.`.length;
    const pack = renderPackHits(hits, headLine - 1);
    expect(pack.ids).toEqual(['q-1#m0001']);
    expect(pack.rendered).toBe('- [2023/05/19 (Fri) 10:01] (s1) user: I ordered tea.');
    // Once the head is admitted the next line (10:02, 600 chars) does not fit and is not skipped.
    expect(secondLine).toBeLessThan(headLine - 1);
    expect(headLine).toBeGreaterThan(pack.rendered.length);
  });

  it('refuses a negative or fractional budget', () => {
    expect(() => renderPackHits([], -1)).toThrow('maxChars must be a non-negative integer');
    expect(() => renderPackHits([], 1.5)).toThrow('maxChars must be a non-negative integer');
    expect(renderPackHits([], 0)).toEqual({ rendered: '', ids: [] });
  });
});

describe('cortex lane pack over a real embedded memory', () => {
  it('ingests each turn and retrieves only the matching memories of that task', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    const first = lmeTask();
    const second = lmeTask({ id: 'q-2', question: 'What did the user order today?', history: [{ role: 'user', content: 'I ordered coffee.', at: '2023/05/21 (Sun) 09:00', sessionId: 's2' }] });
    try {
      expect(await ingestLaneTask(memory, first)).toBe(2);
      expect(await ingestLaneTask(memory, second)).toBe(1);
      expect((await memory.listKnowledge({ status: 'all' })).length).toBe(3);
      const pack = await cortexLanePack(memory, first);
      expect(pack.ids).toEqual(['q-1#m0000']);
      expect(pack.rendered).toBe('- [2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.');
      expect(JSON.stringify(await cortexLanePack(memory, first))).toBe(JSON.stringify(pack));
    } finally {
      await memory.close();
    }
  });

  it('returns an empty pack for a question that shares no content word with the transcript', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    try {
      await ingestLaneTask(memory, lmeTask());
      const pack = await cortexLanePack(memory, lmeTask({ question: 'zzz qqq' }));
      expect(pack).toEqual({ rendered: '', ids: [] });
    } finally {
      await memory.close();
    }
  });

  it('honours an explicit retrieval depth and character budget', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    const task = locomoTasksFixture[0]!;
    try {
      await ingestLaneTask(memory, task);
      const deep = await cortexLanePack(memory, task);
      expect(deep.ids.length).toBeGreaterThan(1);
      expect(deep.ids.length).toBeLessThanOrEqual(CORTEX_PACK_LIMIT);
      const shallow = await cortexLanePack(memory, task, { limit: 1 });
      expect(shallow.ids).toEqual(deep.ids.slice(0, 1));
      const narrow = await cortexLanePack(memory, task, { maxChars: 10 });
      expect(narrow).toEqual({ rendered: '', ids: [] });
    } finally {
      await memory.close();
    }
  });
});

describe('the cortex-backed arm', () => {
  it('writes turn rows into cortex storage and serves a pack from them', async () => {
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({ storage });
    const task = lmeTask();
    try {
      expect(arm.name).toBe(CORTEX_MEMORY_ARM);
      const pack = await arm.packFor(task);
      expect(pack.ids).toEqual(['q-1#m0000']);
      const rows = await storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.id).sort()).toEqual(['q-1#m0000', 'q-1#m0001']);
      expect(rows.every((row) => row.type === 'episodic' && row.source === 'microglia')).toBe(true);
      expect(rows.every((row) => row.value >= CORTEX_ADMIT_THRESHOLD)).toBe(true);
    } finally {
      await arm.close();
    }
  });

  it('refuses a semantic arm without a matching embedder and serves a pack with one', async () => {
    const storage = new InMemoryCortexStorage();
    const preset = cortexArmPresetOf('cortex-notes-session-stem-time-hybrid')!;
    await expect(openCortexLaneArm({ storage, preset })).rejects.toThrow(
      'needs a semantic embedder for embedding-3',
    );
    await expect(
      openCortexLaneArm({
        storage,
        preset,
        embedder: { model: 'other', embed: () => Promise.resolve([]) },
      }),
    ).rejects.toThrow('was measured with embedding-3, got other');
    let calls = 0;
    const arm = await openCortexLaneArm({
      storage,
      preset,
      embedder: {
        model: 'embedding-3',
        embed: (texts) => {
          calls += 1;
          return Promise.resolve(
            texts.map((text) => (text.includes('tea') || text.includes('order') ? [1, 0] : [0, 2])),
          );
        },
      },
    });
    const pack = await arm.packFor(lmeTask());
    expect(arm.name).toBe('cortex-notes-session-stem-time-hybrid');
    expect(pack.rendered).toContain('I ordered tea.');
    expect(calls).toBe(2);
    await arm.close();
  });

  it('opens the same arm with an explicit admission threshold and closes its store', async () => {
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({ storage, admit: 0 });
    const pack = await arm.packFor(lmeTask());
    expect(pack.ids).toEqual(['q-1#m0000']);
    await arm.close();
    await expect(arm.packFor(lmeTask())).rejects.toThrow('Memory store is closed');
    expect(storage.closed).toBe(false);
  });
});

describe('the prefiltered semantic arm', () => {
  function wideTask(): LongMemEvalTask {
    const history = Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `Fact ${String(index)} mentions topic${String(index)} in session${String(index)}.`,
      at: `2023/05/${String(1 + (index % 27)).padStart(2, '0')} (Mon) 10:${String(index % 60).padStart(2, '0')}`,
      sessionId: `s${String(index)}`,
    }));
    return lmeTask({ history });
  }

  it('embeds only the lexical top-k shortlist instead of every window of the task', async () => {
    const storage = new InMemoryCortexStorage();
    const preset = cortexArmPresetOf('cortex-notes-window-stem-time-hybrid-pre32')!;
    const embedded: string[] = [];
    const arm = await openCortexLaneArm({
      storage,
      preset,
      embedder: {
        model: 'embedding-3',
        embed: (texts) => {
          embedded.push(...texts);
          return Promise.resolve(texts.map(() => [1, 0]));
        },
      },
    });
    const task = wideTask();
    try {
      const pack = await arm.packFor(task);
      expect(pack.ids.every((id) => id.startsWith(`${task.id}#m`))).toBe(true);
      expect(pack.ids.length).toBeGreaterThan(0);
      expect(embedded.length).toBeGreaterThan(0);
      expect(embedded.length).toBeLessThanOrEqual(33);
      const rows = await storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.length).toBeLessThanOrEqual(32);
    } finally {
      await arm.close();
    }
  });

  it('refuses a prefilter without semantic retrieval and a non-positive shortlist', async () => {
    const storage = new InMemoryCortexStorage();
    const plain = {
      name: 'bad-prefilter',
      granularity: 'window',
      stemming: true,
      limit: 16,
      maxChars: 16000,
      evidence: 'memory-only',
      time: true,
      prefilter: { k: 8 },
    } as unknown as Parameters<typeof openCortexLaneArm>[0]['preset'];
    await expect(openCortexLaneArm({ storage, preset: plain })).rejects.toThrow(
      'carries a prefilter without semantic retrieval',
    );
    const zero = cortexArmPresetOf('cortex-notes-window-stem-time-hybrid-pre32')!;
    const bad = { ...zero, prefilter: { k: 0 } };
    await expect(
      openCortexLaneArm({
        storage,
        preset: bad,
        embedder: { model: 'embedding-3', embed: () => Promise.resolve([]) },
      }),
    ).rejects.toThrow('prefilter k must be a positive integer');
  });
});


describe('the polarity-read arm', () => {
  function polarityTask(question: string): LongMemEvalTask {
    return lmeTask({
      id: 'q-polarity',
      question,
      answer: 'in a shoe rack in my closet',
      history: [
        { role: 'user', content: 'I keep my old sneakers under my bed.', at: '2023/05/01 (Mon) 10:00', sessionId: 's1' },
        { role: 'user', content: 'I moved my old sneakers into a shoe rack in my closet.', at: '2023/05/09 (Tue) 10:00', sessionId: 's2' },
      ],
    });
  }

  it('opens without an embedder and moves the latest matching note to the head for a current question', async () => {
    const storage = new InMemoryCortexStorage();
    const preset = cortexArmPresetOf('cortex-notes-window-stem-time-polarity')!;
    const arm = await openCortexLaneArm({ storage, preset });
    try {
      expect(arm.name).toBe('cortex-notes-window-stem-time-polarity');
      expect(arm.evidence).toBe('memory-only');
      const pack = await arm.packFor(polarityTask('Where are my old sneakers now?'));
      const lines = pack.rendered.split('\n');
      expect(lines[0]).toContain('prefer the later one');
      expect(lines[1]).toContain('shoe rack in my closet');
      expect(lines).toHaveLength(3);
    } finally {
      await arm.close();
    }
  });

  it('moves the earliest matching note to the head for a past question', async () => {
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({ storage, preset: cortexArmPresetOf('cortex-notes-window-stem-time-polarity') });
    try {
      const pack = await arm.packFor(polarityTask('Where did I originally keep my old sneakers?'));
      const lines = pack.rendered.split('\n');
      expect(lines[0]).toContain('prefer the earlier one');
      expect(lines[1]).toContain('under my bed');
    } finally {
      await arm.close();
    }
  });

  it('appends the frame below an unchanged pack for the tail placement', async () => {
    const storage = new InMemoryCortexStorage();
    const preset = cortexArmPresetOf('cortex-notes-window-stem-time-polarity-tail')!;
    const arm = await openCortexLaneArm({ storage, preset });
    try {
      expect(arm.name).toBe('cortex-notes-window-stem-time-polarity-tail');
      const pack = await arm.packFor(polarityTask('Where did I originally keep my old sneakers?'));
      const lines = pack.rendered.split('\n');
      expect(lines).toHaveLength(3);
      expect(lines[0]).toContain('under my bed');
      expect(lines[1]).toContain('shoe rack in my closet');
      expect(lines[2]).toContain('prefer the earlier one');
      expect(lines[2]).toContain('Notes above');
      expect(lines[0]).not.toContain('Time frame:');
    } finally {
      await arm.close();
    }
  });

  it('leaves the default window arm frame-free and unchanged', async () => {
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({ storage, preset: cortexArmPresetOf('cortex-notes-window-stem-time') });
    try {
      const pack = await arm.packFor(polarityTask('Where are my old sneakers now?'));
      expect(pack.rendered).not.toContain('Time frame:');
    } finally {
      await arm.close();
    }
  });
});

describe('cortex sqlite storage resolution', () => {
  it('refuses an unset or blank CORTEX_STORAGE_DIST with a message naming the variable', async () => {
    await expect(openCortexLaneStorage({})).rejects.toThrow('CORTEX_STORAGE_DIST');
    await expect(openCortexLaneStorage({ CORTEX_STORAGE_DIST: '   ' })).rejects.toThrow('CORTEX_STORAGE_DIST');
  });

  it('refuses a module that exports no SqliteStorage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-lane-storage-'));
    const mod = join(dir, 'empty.mjs');
    writeFileSync(mod, 'export const notSqlite = 1;\n', 'utf8');
    await expect(openCortexLaneStorage({ CORTEX_STORAGE_DIST: mod })).rejects.toThrow('exports no SqliteStorage');
  });

  it('constructs SqliteStorage with the default and an explicit filename', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-lane-storage-'));
    const mod = join(dir, 'sqlite.mjs');
    writeFileSync(
      mod,
      'export class SqliteStorage { constructor(options) { this.options = options; } }\n',
      'utf8',
    );
    const defaults = (await openCortexLaneStorage({ CORTEX_STORAGE_DIST: mod })) as unknown as {
      options: { filename?: string };
    };
    expect(defaults.options).toEqual({});
    const file = (await openCortexLaneStorage({
      CORTEX_STORAGE_DIST: mod,
      CORTEX_STORAGE_FILE: ' /tmp/lane.db ',
    })) as unknown as { options: { filename?: string } };
    expect(file.options).toEqual({ filename: '/tmp/lane.db' });
  });
});

describe('the journal over the in-memory cortex storage', () => {
  it('round-trips a lane task through CortexJournal with the same pack', async () => {
    const plain = await EmbeddedMemory.open(new MemoryJournal());
    const storage = new InMemoryCortexStorage();
    const cortex = await EmbeddedMemory.open(new CortexJournal({ storage }));
    try {
      await ingestLaneTask(plain, lmeTask());
      await ingestLaneTask(cortex, lmeTask());
      expect(await cortexLanePack(cortex, lmeTask())).toEqual(await cortexLanePack(plain, lmeTask()));
      const rows = await storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);
      expect(rows).toHaveLength(2);
    } finally {
      await plain.close();
      await cortex.close();
    }
  });
});

describe('session chunking and stemmed retrieval', () => {
  it('keeps every turn of a task as its own chunk by default', () => {
    const chunked = laneChunks(lmeTask());
    expect(chunked).toHaveLength(2);
    expect(chunked[0]).toEqual({
      statement: '[2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.',
      turns: [0],
    });
    expect(chunked[1]?.turns).toEqual([1]);
  });

  it('joins the turns of one session into one chunk in first-appearance order on both lanes', () => {
    const lme = lmeTask({
      history: [
        { role: 'user', content: 'One.', at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
        { role: 'assistant', content: 'Two.', at: '2023/05/19 (Fri) 10:01', sessionId: 's2' },
        { role: 'user', content: 'Three.', at: '2023/05/19 (Fri) 10:02', sessionId: 's1' },
      ],
    });
    expect(laneChunks(lme, 'session')).toEqual([
      {
        statement:
          '[2023/05/19 (Fri) 10:00] (s1) user: One.\n[2023/05/19 (Fri) 10:02] (s1) user: Three.',
        turns: [0, 2],
      },
      { statement: '[2023/05/19 (Fri) 10:01] (s2) assistant: Two.', turns: [1] },
    ]);
    const loco = laneChunks(locomoTask(), 'session');
    expect(loco).toHaveLength(1);
    expect(loco[0]?.turns).toEqual([0, 1]);
    expect(loco[0]?.statement).toContain('\n');
  });

  it('builds and writes one knowledge item per session chunk', async () => {
    const task = locomoTask();
    const items = laneChunkItems(task, 'session');
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe('conv-1:q0#m0000');
    expect(laneChunkItems(task)).toHaveLength(2);
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    try {
      expect(await ingestLaneTask(memory, task, 'session')).toBe(1);
      expect((await memory.listKnowledge({ namespace: task.id })).map((item) => item.id)).toEqual([
        'conv-1:q0#m0000',
      ]);
    } finally {
      await memory.close();
    }
  });

  it('finds a morphological variant only when the retrieval asks for stems', async () => {
    const task = locomoTask({
      question: 'What did she research?',
      history: [
        {
          role: 'user',
          content: 'Researching adoption agencies.',
          at: '1:56 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:1',
          speaker: 'Ann',
        },
        {
          role: 'user',
          content: 'The weather was lovely.',
          at: '1:57 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:2',
          speaker: 'Ann',
        },
      ],
    });
    const plain = await EmbeddedMemory.open(new MemoryJournal());
    const stemmed = await EmbeddedMemory.open(new MemoryJournal());
    try {
      await ingestLaneTask(plain, task);
      await ingestLaneTask(stemmed, task);
      expect(await cortexLanePack(plain, task)).toEqual({ rendered: '', ids: [] });
      expect(await cortexLanePack(plain, task, { stemming: false })).toEqual({ rendered: '', ids: [] });
      const withStem = await cortexLanePack(stemmed, task, { stemming: true });
      expect(withStem.ids).toEqual(['conv-1:q0#m0000']);
      expect(withStem.rendered).toContain('Researching adoption agencies.');
    } finally {
      await plain.close();
      await stemmed.close();
    }
  });

  it('opens a notes-only session preset and serves a stemmed pack from session rows', async () => {
    const preset = cortexArmPresetOf('cortex-notes-session-stem')!;
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({ storage, preset });
    const task = locomoTask({
      question: 'What did she research?',
      history: [
        {
          role: 'user',
          content: 'Researching adoption agencies.',
          at: '1:56 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:1',
          speaker: 'Ann',
        },
        {
          role: 'user',
          content: 'The weather was lovely.',
          at: '1:57 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:2',
          speaker: 'Ann',
        },
      ],
    });
    try {
      expect(arm.name).toBe('cortex-notes-session-stem');
      expect(arm.evidence).toBe('memory-only');
      const pack = await arm.packFor(task);
      expect(pack.ids).toEqual(['conv-1:q0#m0000']);
      expect(pack.rendered).toContain('Ann: Researching adoption agencies. [D1:2 @ 1:57 pm on 8 May, 2023] Ann: The weather was lovely.');
      const rows = await storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);
      expect(rows).toHaveLength(1);
    } finally {
      await arm.close();
    }
  });
});

describe('neighbour-window packs', () => {
  const hit = (id: string, statement: string): SearchHit => ({
    item: {
      id,
      statement,
      kind: 'exemplar',
      namespace: 'q-1',
      scope: { task: CORTEX_LANE_TASK },
      status: 'active',
      confidence: 1,
      trust: 0.95,
      tier: 'host-asserted',
      createdAt: 1,
      updatedAt: 1,
      evidence: [],
      dedupeKey: id,
    } as unknown as KnowledgeItem,
    lexical: 1,
    score: 1,
  });

  it('adds the turns on both sides of a hit and clips the window at its session boundary', () => {
    const task = lmeTask({
      history: [
        { role: 'user', content: 'One.', at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
        { role: 'user', content: 'Two.', at: '2023/05/19 (Fri) 10:01', sessionId: 's1' },
        { role: 'user', content: 'Three.', at: '2023/05/19 (Fri) 10:02', sessionId: 's2' },
        { role: 'user', content: 'Four.', at: '2023/05/19 (Fri) 10:03', sessionId: 's1' },
      ],
    });
    const pack = renderWindowedPack(task, [hit('q-1#m0001', 'Two.')], 1);
    expect(pack.ids).toEqual(['q-1#m0000', 'q-1#m0001']);
    expect(pack.rendered.split('\n')).toHaveLength(2);
    expect(pack.rendered).toContain('(s1) user: One.');
    expect(pack.rendered).toContain('(s1) user: Two.');
    expect(pack.rendered).not.toContain('Three.');
    const across = renderWindowedPack(task, [hit('q-1#m0003', 'Four.')], 1);
    expect(across.ids).toEqual(['q-1#m0003']);
  });

  it('renders each turn once across overlapping hits and stops before the budget', () => {
    const task = locomoTask({
      question: 'What did Ann say?',
      history: [
        { role: 'user', content: 'First turn.', at: '1:56 pm on 8 May, 2023', sessionId: 'session_1', diaId: 'D1:1', speaker: 'Ann' },
        { role: 'user', content: 'Second turn.', at: '1:56 pm on 8 May, 2023', sessionId: 'session_1', diaId: 'D1:2', speaker: 'Ann' },
        { role: 'user', content: 'Third turn.', at: '1:56 pm on 8 May, 2023', sessionId: 'session_1', diaId: 'D1:3', speaker: 'Ann' },
      ],
    });
    const overlapping = renderWindowedPack(
      task,
      [hit('conv-1:q0#m0000', 'First turn.'), hit('conv-1:q0#m0002', 'Third turn.')],
      1,
    );
    expect(overlapping.ids).toEqual(['conv-1:q0#m0000', 'conv-1:q0#m0001', 'conv-1:q0#m0002']);
    expect(overlapping.rendered.match(/Second turn\./g)).toHaveLength(1);
    const tight = renderWindowedPack(task, [hit('conv-1:q0#m0001', 'Second turn.')], 1, 60);
    expect(tight.rendered).toBe('- [D1:1 @ 1:56 pm on 8 May, 2023] Ann: First turn.');
    expect(tight.ids).toEqual(['conv-1:q0#m0000']);
    expect(renderWindowedPack(task, [], 1)).toEqual({ rendered: '', ids: [] });
  });

  it('refuses a bad window, a bad budget and an id that is not a turn of the task', () => {
    const task = locomoTask();
    expect(() => renderWindowedPack(task, [], -1)).toThrow('window must be a non-negative integer');
    expect(() => renderWindowedPack(task, [], 0.5)).toThrow('window must be a non-negative integer');
    expect(() => renderWindowedPack(task, [], 1, -1)).toThrow('maxChars must be a non-negative integer');
    expect(() => renderWindowedPack(task, [hit('other#m0000', 'x')], 1)).toThrow('does not belong to task conv-1:q0');
    expect(() => renderWindowedPack(task, [hit('conv-1:q0#mzz', 'x')], 1)).toThrow('carries no chunk index');
  });

  it('serves the neighbouring answer turn beside a matched question turn through the ledger', async () => {
    const task = locomoTask({
      question: 'Anything you are excited about in the adoption process?',
      evidence: ['D1:2'],
      history: [
        { role: 'user', content: 'Anything you are excited about in the adoption process?', at: '1:14 pm on 25 May, 2023', sessionId: 'session_1', diaId: 'D1:1', speaker: 'Mel' },
        { role: 'user', content: 'I am thrilled to make a family for kids who need one.', at: '1:14 pm on 25 May, 2023', sessionId: 'session_1', diaId: 'D1:2', speaker: 'Ann' },
      ],
    });
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    try {
      await ingestLaneTask(memory, task, 'turn');
      const plain = await cortexLanePack(memory, task, { stemming: true });
      const windowed = await cortexLanePack(memory, task, { stemming: true, window: 1 });
      expect(plain.ids).toEqual(['conv-1:q0#m0000']);
      expect(plain.rendered).not.toContain('thrilled');
      expect(windowed.ids).toEqual(['conv-1:q0#m0000', 'conv-1:q0#m0001']);
      expect(windowed.rendered).toContain('thrilled to make a family');
      expect(windowed.rendered.startsWith('- [D1:1')).toBe(true);
    } finally {
      await memory.close();
    }
  });

  it('ignores a window on a session-granularity store and serves the windowed preset through the arm', async () => {
    const task = locomoTask({
      question: 'What did she research?',
      history: [
        { role: 'user', content: 'Researching adoption agencies.', at: '1:56 pm on 8 May, 2023', sessionId: 'session_1', diaId: 'D1:1', speaker: 'Ann' },
        { role: 'user', content: 'The weather was lovely.', at: '1:58 pm on 8 May, 2023', sessionId: 'session_1', diaId: 'D1:2', speaker: 'Ann' },
      ],
    });
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    try {
      await ingestLaneTask(memory, task, 'session');
      const plain = await cortexLanePack(memory, task, { stemming: true, granularity: 'session' });
      const ignored = await cortexLanePack(memory, task, { stemming: true, granularity: 'session', window: 1 });
      expect(ignored).toEqual(plain);
    } finally {
      await memory.close();
    }
    const arm = await openCortexLaneArm({
      storage: new InMemoryCortexStorage(),
      preset: cortexArmPresetOf('cortex-notes-stem-window')!,
    });
    try {
      const pack = await arm.packFor(task);
      expect(arm.name).toBe('cortex-notes-stem-window');
      expect(pack.ids).toEqual(['conv-1:q0#m0000', 'conv-1:q0#m0001']);
      expect(pack.rendered).toContain('The weather was lovely.');
    } finally {
      await arm.close();
    }
  });
});

describe('extraction-time date resolution', () => {
  it('rewrites a relative date in the stored statement only when the treatment asks for it', () => {
    const task = locomoTask({
      history: [
        {
          role: 'user',
          content: 'I went to a support group yesterday and it was powerful.',
          at: '1:56 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:3',
          speaker: 'Ann',
        },
      ],
      evidence: ['D1:3'],
    });
    expect(laneTurnStatements(task)[0]).toContain('support group yesterday');
    expect(laneTurnStatements(task, true)[0]).toContain('support group on 7 May 2023');
    expect(laneTurnStatements(task, true)[0]).not.toContain('yesterday');
    const item = laneChunkItems(task, 'turn', true)[0]!;
    expect(item.statement).toContain('on 7 May 2023');
    expect(laneChunks(task, 'session', true)[0]!.statement).toContain('on 7 May 2023');
  });

  it('resolves LongMemEval turns against their session timestamps too', () => {
    const task = lmeTask({
      history: [
        { role: 'user', content: 'I finished it yesterday.', at: '2022/03/09 (Wed) 04:12', sessionId: 's1' },
      ],
      evidenceSessionIds: ['s1'],
    });
    expect(laneTurnStatements(task, true)[0]).toBe('[2022/03/09 (Wed) 04:12] (s1) user: I finished it on 8 March 2022.');
  });

  it('renders normalised neighbour turns and serves the date through the arm', async () => {
    const task = locomoTask({
      id: 'conv-time:q0',
      history: [
        {
          role: 'user',
          content: 'I went to a support group yesterday and it was so powerful.',
          at: '1:56 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:3',
          speaker: 'Ann',
        },
        {
          role: 'user',
          content: 'Wow, that is cool!',
          at: '1:57 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:4',
          speaker: 'Bob',
        },
      ],
      question: 'When did Ann go to the support group?',
      answer: '7 May 2023',
      evidence: ['D1:3'],
    });
    const resolvedHit: SearchHit = {
      item: laneChunkItems(task, 'turn', true)[0]!,
      lexical: 1,
      score: 0.9,
    };
    const pack = renderWindowedPack(task, [resolvedHit], 1, 4000, true);
    expect(pack.rendered).toContain('on 7 May 2023');
    expect(pack.rendered).not.toContain('yesterday');
    expect(pack.ids).toEqual(['conv-time:q0#m0000', 'conv-time:q0#m0001']);

    const rawPack = renderWindowedPack(task, [resolvedHit], 1, 4000);
    expect(rawPack.rendered).toContain('yesterday');

    const memory = await EmbeddedMemory.open(new MemoryJournal());
    try {
      await ingestLaneTask(memory, task, 'turn', true);
      const served = await cortexLanePack(memory, task, {
        stemming: true,
        granularity: 'turn',
        window: 1,
        time: true,
      });
      expect(served.rendered).toContain('on 7 May 2023');
    } finally {
      await memory.close();
    }
  });

  it('serves a time-normalised pack through a named arm and refuses the treatment on a bad timestamp', async () => {
    const task = locomoTask({
      question: 'What did Ann sign up for?',
      history: [
        {
          role: 'user',
          content: 'I signed up for pottery yesterday.',
          at: '2:31 pm on 17 July, 2023',
          sessionId: 'session_1',
          diaId: 'D1:1',
          speaker: 'Ann',
        },
      ],
    });
    const arm = await openCortexLaneArm({
      storage: new InMemoryCortexStorage(),
      preset: cortexArmPresetOf('cortex-notes-stem-window-time')!,
    });
    try {
      const pack = await arm.packFor(task);
      expect(pack.rendered).toContain('on 16 July 2023');
      expect(pack.rendered).not.toContain('yesterday');
    } finally {
      await arm.close();
    }
    const broken = locomoTask({
      history: [
        {
          role: 'user',
          content: 'I signed up yesterday.',
          at: 'sometime yesterday',
          sessionId: 'session_1',
          diaId: 'D1:1',
          speaker: 'Ann',
        },
      ],
    });
    expect(() => laneTurnStatements(broken, true)).toThrow('unsupported timestamp: sometime yesterday');
    expect(laneTurnStatements(broken)[0]).toContain('yesterday');
  });
});

describe('the validity-field arm', () => {
  it('annotates matching dated notes with closed and open validity spans and keeps the rest byte-identical', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    const task = lmeTask({
      id: 'q-validity',
      question: 'Did I study adoption agencies in spring?',
      history: [
        { role: 'user', content: 'I studied adoption agencies in spring.', at: '2023/05/01 (Mon) 10:00', sessionId: 's1' },
        { role: 'user', content: 'I studied adoption agencies again later.', at: '2023/06/01 (Thu) 10:00', sessionId: 's2' },
      ],
    });
    try {
      await ingestLaneTask(memory, task);
      const base = await cortexLanePack(memory, task);
      const annotated = await cortexLanePack(memory, task, { validityField: true });
      expect(annotated.ids).toEqual(base.ids);
      expect(annotated.rendered).toContain('[valid_from=2023-05-01T10:00Z,valid_to=2023-06-01T10:00Z]');
      expect(annotated.rendered).toContain('[valid_from=2023-06-01T10:00Z,valid_to=open]');
      expect(stripValidityAnnotations(annotated.rendered)).toBe(base.rendered);
      const read = await cortexLanePack(memory, task, { validityField: true, polarityRead: 'head' });
      expect(read.rendered).toContain('valid_from=');
      expect(read.ids).toEqual(base.ids);
    } finally {
      await memory.close();
    }
  });

  it('annotates LoCoMo notes while excluding the speakers from the question terms', async () => {
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    const task = locomoTask({
      id: 'conv-1:q-validity',
      question: 'Which adoption agencies did Ann study?',
      history: [
        {
          role: 'user',
          content: 'I studied adoption agencies.',
          at: '1:56 pm on 8 May, 2023',
          sessionId: 'session_1',
          diaId: 'D1:1',
          speaker: 'Ann',
        },
        {
          role: 'user',
          content: 'I studied adoption agencies later too.',
          at: '1:57 pm on 9 May, 2023',
          sessionId: 'session_2',
          diaId: 'D2:1',
          speaker: 'Ann',
        },
      ],
    });
    try {
      await ingestLaneTask(memory, task);
      const annotated = await cortexLanePack(memory, task, { validityField: true });
      expect(annotated.rendered).toMatch(/\[valid_from=[^\]]+\]/);
      expect(annotated.rendered).not.toContain('valid_from=null');
    } finally {
      await memory.close();
    }
  });

  it('serves the validity preset through the cortex-backed arm', async () => {
    const storage = new InMemoryCortexStorage();
    const arm = await openCortexLaneArm({
      storage,
      preset: cortexArmPresetOf('cortex-notes-window-stem-time-polarity-validity')!,
    });
    const task = lmeTask({
      id: 'q-arm-validity',
      question: 'Did I study adoption agencies in spring?',
      history: [
        { role: 'user', content: 'I studied adoption agencies in spring.', at: '2023/05/01 (Mon) 10:00', sessionId: 's1' },
        { role: 'user', content: 'I studied adoption agencies again later.', at: '2023/06/01 (Thu) 10:00', sessionId: 's2' },
      ],
    });
    try {
      expect(arm.name).toBe('cortex-notes-window-stem-time-polarity-validity');
      const pack = await arm.packFor(task);
      expect(pack.rendered).toContain('valid_from=2023-05-01T10:00Z');
      expect(pack.ids).toEqual(['q-arm-validity#m0000', 'q-arm-validity#m0001']);
    } finally {
      await arm.close();
    }
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LocomoTask, LongMemEvalTask } from '../memory-lane-adapters.js';
import { CORTEX_ARM_PRESETS, CORTEX_MEMORY_ARM } from '../memory-lane-cortex-arm.js';
import {
  RECALL_LIMITATIONS,
  buildMemoryLaneRecallRecord,
  memoryLaneRecallLines,
  recallOfPack,
  recordedRecallPresets,
  type MemoryLaneRecallRecord,
  LEXICAL_RECALL_PRESETS,
} from '../memory-lane-recall.js';

const LONG_MEM_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/locomo-sample.json');

function lmeTask(overrides: Partial<LongMemEvalTask> = {}): LongMemEvalTask {
  return {
    id: 'q-1',
    benchmark: 'longmemeval-s',
    questionType: 'multi-session',
    question: 'What did the user order?',
    answer: 'tea',
    questionDate: '2023/05/20 (Sat) 18:06',
    abstention: false,
    history: [
      { role: 'user', content: 'One.', at: '2023/05/19 (Fri) 10:00', sessionId: 's1' },
      { role: 'user', content: 'Two.', at: '2023/05/19 (Fri) 10:01', sessionId: 's2' },
      { role: 'user', content: 'Three.', at: '2023/05/19 (Fri) 10:02', sessionId: 's1' },
    ],
    evidenceSessionIds: ['s1', 's2'],
    ...overrides,
  };
}

function locoTask(overrides: Partial<LocomoTask> = {}): LocomoTask {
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
        content: 'Another turn.',
        at: '1:57 pm on 8 May, 2023',
        sessionId: 'session_2',
        diaId: 'D2:1',
        speaker: 'Ann',
      },
    ],
    ...overrides,
  };
}

describe('recall of one pack', () => {
  it('counts covered evidence sessions from the turn ids and names what is missing', () => {
    const task = lmeTask();
    const partial = recallOfPack(task, { granularity: 'turn' }, { ids: ['q-1#m0000'], rendered: '- One.' });
    expect(partial).toEqual({
      id: 'q-1',
      hits: 1,
      packChars: 6,
      evidenceRefs: 2,
      coveredRefs: 1,
      missing: ['s2'],
      covered: false,
    });
    const full = recallOfPack(task, { granularity: 'turn' }, {
      ids: ['q-1#m0000', 'q-1#m0001'],
      rendered: '- One.\n- Two.',
    });
    expect(full.covered).toBe(true);
    expect(full.missing).toEqual([]);
    expect(full.coveredRefs).toBe(2);
  });

  it('reads session chunks through the turns they join on both lanes', () => {
    const lme = recallOfPack(lmeTask(), { granularity: 'session' }, {
      ids: ['q-1#m0000'],
      rendered: '- One. Three.',
    });
    expect(lme.covered).toBe(false);
    expect(lme.missing).toEqual(['s2']);
    const loco = recallOfPack(locoTask(), { granularity: 'session' }, {
      ids: ['conv-1:q0#m0000'],
      rendered: '- I studied adoption agencies.',
    });
    expect(loco.covered).toBe(true);
    expect(loco.coveredRefs).toBe(1);
  });

  it('gives a null verdict to a task that names no evidence and excludes it from the ratio', async () => {
    const task = lmeTask({ evidenceSessionIds: [] });
    const pack = recallOfPack(task, { granularity: 'turn' }, { ids: ['q-1#m0000'], rendered: '- One.' });
    expect(pack.covered).toBeNull();
    expect(pack.evidenceRefs).toBe(0);

    const record = await buildMemoryLaneRecallRecord(
      JSON.stringify([
        {
          question_id: 'q-1',
          question_type: 'single-session-user',
          question: 'What did the user order?',
          answer: 'tea',
          question_date: '2023/05/20 (Sat) 18:06',
          haystack_dates: ['2023/05/19 (Fri) 10:00'],
          haystack_session_ids: ['s1'],
          haystack_sessions: [[{ role: 'user', content: 'I ordered tea.' }]],
        },
      ]),
      JSON.stringify([
        {
          sample_id: 'conv-1',
          conversation: {
            speaker_a: 'Ann',
            speaker_b: 'Bob',
            session_1: [{ speaker: 'Ann', dia_id: 'D1:1', text: 'I studied adoption agencies.' }],
            session_1_date_time: '2023-05-01',
          },
          qa: [{ question: 'What did she study?', category: 4, answer: 'adoption agencies', evidence: [] }],
        },
      ]),
    );
    expect(record.schema).toBe('microglia.memory-lane-recall/1');
    expect(record.metric).toBe('memory-lane-recall@evidence-coverage/1');
    expect(record.limitations).toEqual(RECALL_LIMITATIONS);
    for (const lane of record.lanes) {
      expect(lane.tasks).toBe(1);
      expect(lane.arms).toHaveLength(LEXICAL_RECALL_PRESETS.length);
      for (const arm of lane.arms) {
        expect(arm.packs[0]?.covered).toBeNull();
        expect(arm.totals).toMatchObject({
          tasks: 1,
          applicable: 0,
          covered: 0,
          evidenceRefs: 0,
          evidenceCovered: 0,
          coverage: 0,
        });
      }
    }
    const lines = memoryLaneRecallLines(record);
    expect(lines.some((line) => line.includes('covered=null'))).toBe(true);
    expect(lines.some((line) => line.includes('evidence=0/0 coverage=0.0000'))).toBe(true);
  });

  it('refuses an id that belongs to another task, has no chunk index or names no chunk', () => {
    const task = lmeTask();
    expect(() => recallOfPack(task, { granularity: 'turn' }, { ids: ['other#m0000'], rendered: '' })).toThrow(
      'does not belong to task q-1',
    );
    expect(() => recallOfPack(task, { granularity: 'turn' }, { ids: ['q-1#mabc'], rendered: '' })).toThrow(
      'carries no chunk index',
    );
    expect(() => recallOfPack(task, { granularity: 'turn' }, { ids: ['q-1#m-1'], rendered: '' })).toThrow(
      'carries no chunk index',
    );
    expect(() => recallOfPack(task, { granularity: 'turn' }, { ids: ['q-1#m9'], rendered: '' })).toThrow(
      'names no ingestion unit of task q-1',
    );
  });
});

describe('the recall record over the committed fixtures', () => {
  it('measures every preset on both lanes and shows the session-stem arm covers more evidence', async () => {
    const record = await buildMemoryLaneRecallRecord(
      readFileSync(LONG_MEM_FIXTURE, 'utf8'),
      readFileSync(LOCOMO_FIXTURE, 'utf8'),
    );
    expect(record.lanes.map((lane) => lane.lane)).toEqual(['longmemeval-s', 'locomo10']);
    const longMem = record.lanes[0]!;
    const locomo = record.lanes[1]!;
    expect(longMem.tasks).toBe(6);
    expect(locomo.tasks).toBe(5);
    expect(longMem.arms.map((arm) => arm.arm)).toEqual(LEXICAL_RECALL_PRESETS.map((preset) => preset.name));
    expect(longMem.arms[0]?.arm).toBe(CORTEX_MEMORY_ARM);

    const armOf = (lane: typeof locomo, name: string) => lane.arms.find((arm) => arm.arm === name)!;
    expect(armOf(locomo, 'cortex-notes-session-stem').totals.coverage).toBeGreaterThan(
      armOf(locomo, 'cortex-notes').totals.coverage,
    );
    expect(armOf(longMem, 'cortex-notes-session').totals.covered).toBe(longMem.tasks);
    for (const lane of record.lanes) {
      for (const arm of lane.arms) {
        expect(arm.packs).toHaveLength(lane.tasks);
        expect(arm.totals.evidenceCovered).toBeLessThanOrEqual(arm.totals.evidenceRefs);
        expect(arm.totals.covered).toBeLessThanOrEqual(arm.totals.applicable);
        expect(arm.totals.meanPackChars).toBeLessThanOrEqual(arm.maxChars);
      }
    }
    const lines = memoryLaneRecallLines(record);
    const taskLines = lines.filter((line) => line.includes(' task='));
    expect(taskLines).toHaveLength(
      record.lanes.reduce((sum, lane) => sum + lane.tasks * lane.arms.length, 0),
    );
  });

  it('reports zero means for an empty fixture rather than dividing by zero', async () => {
    const record = await buildMemoryLaneRecallRecord('[]', '[]');
    for (const lane of record.lanes) {
      expect(lane.tasks).toBe(0);
      for (const arm of lane.arms) {
        expect(arm.packs).toEqual([]);
        expect(arm.totals).toMatchObject({
          tasks: 0,
          applicable: 0,
          covered: 0,
          evidenceRefs: 0,
          evidenceCovered: 0,
          coverage: 0,
          meanPackChars: 0,
          meanHits: 0,
        });
      }
    }
  });

  it('matches the stored R378 record byte for byte under the arms it names', async () => {
    const stored = JSON.parse(
      readFileSync(resolve(__dirname, '../../../../../eval/results/poc-memory-lane-recall-r378.json'), 'utf8'),
    ) as MemoryLaneRecallRecord;
    const built = await buildMemoryLaneRecallRecord(
      readFileSync(LONG_MEM_FIXTURE, 'utf8'),
      readFileSync(LOCOMO_FIXTURE, 'utf8'),
      recordedRecallPresets(stored),
    );
    expect(JSON.stringify(stored)).toBe(JSON.stringify(built));
    expect(stored.lanes[0]!.arms).toHaveLength(6);
  });

  it('records the window, style and time fields only on the arms that set them', async () => {
    const record = await buildMemoryLaneRecallRecord(
      readFileSync(LONG_MEM_FIXTURE, 'utf8'),
      readFileSync(LOCOMO_FIXTURE, 'utf8'),
    );
    const locomo = record.lanes[1]!;
    const longMem = record.lanes[0]!;
    const armOf = (name: string) => locomo.arms.find((arm) => arm.arm === name)!;
    expect(armOf('cortex-notes-stem')).not.toHaveProperty('window');
    expect(armOf('cortex-notes-stem')).not.toHaveProperty('style');
    expect(armOf('cortex-notes-stem')).not.toHaveProperty('time');
    expect(armOf('cortex-notes-stem-window').window).toBe(1);
    expect(armOf('cortex-notes-stem-window-concise').style).toBe('concise');
    expect(armOf('cortex-notes-stem-window-concise')).not.toHaveProperty('time');
    expect(armOf('cortex-notes-stem-window-time').time).toBe(true);
    expect(armOf('cortex-notes-stem-window-concise-time').time).toBe(true);
    expect(armOf('cortex-notes-stem-window-concise-time').style).toBe('concise');
    const timeWindow = armOf('cortex-notes-stem-window-time');
    const plainWindow = armOf('cortex-notes-stem-window');
    expect(timeWindow.totals.covered).toBe(plainWindow.totals.covered);
    expect(timeWindow.totals.evidenceCovered).toBe(plainWindow.totals.evidenceCovered);
    expect(timeWindow.packs.find((pack) => pack.id === 'conv-26:q1')?.covered).toBe(true);
    const longMemSessionTime = longMem.arms.find((arm) => arm.arm === 'cortex-notes-session-stem-time')!;
    expect(longMemSessionTime.totals.covered).toBe(longMem.tasks);
    expect(longMemSessionTime.totals.coverage).toBe(1);
    const window = armOf('cortex-notes-stem-window');
    const session = armOf('cortex-notes-session-stem');
    expect(window.totals.covered).toBeGreaterThanOrEqual(4);
    expect(window.totals.meanPackChars).toBeLessThan(session.totals.meanPackChars / 2);
    expect(window.packs.find((pack) => pack.id === 'conv-26:q3')?.covered).toBe(true);
  });

  it('matches the stored R380 record byte for byte under the thirteen arms it names', async () => {
    const stored = JSON.parse(
      readFileSync(resolve(__dirname, '../../../../../eval/results/poc-memory-lane-recall-r380.json'), 'utf8'),
    ) as MemoryLaneRecallRecord;
    const built = await buildMemoryLaneRecallRecord(
      readFileSync(LONG_MEM_FIXTURE, 'utf8'),
      readFileSync(LOCOMO_FIXTURE, 'utf8'),
      recordedRecallPresets(stored),
    );
    expect(JSON.stringify(stored)).toBe(JSON.stringify(built));
    expect(stored.lanes[0]!.arms).toHaveLength(13);
    expect(LEXICAL_RECALL_PRESETS.map((preset) => preset.name)).toEqual([
      ...stored.lanes[0]!.arms.map((arm) => arm.arm),
      'cortex-notes-window-stem-time',
      'cortex-notes-window-stem-concise-time',
      'cortex-notes-window-stem-time-polarity',
      'cortex-notes-window-stem-time-polarity-tail',
      'cortex-notes-window-stem-time-polarity-validity',
      'cortex-notes-window-stem-time-budget32k',
      'cortex-notes-window-stem-time-budget48k',
      'cortex-notes-window-stem-time-budget48k-rehearsal',
    ]);
    expect(CORTEX_ARM_PRESETS.length).toBe(LEXICAL_RECALL_PRESETS.length + 6);
    expect(LEXICAL_RECALL_PRESETS.every((preset) => preset.semantic === undefined)).toBe(true);
  });

  it('reads the presets a stored record names and refuses a record that names none or an unknown arm', () => {
    const record = {
      schema: 'microglia.memory-lane-recall/1',
      metric: 'memory-lane-recall@evidence-coverage/1',
      lanes: [
        { lane: 'locomo10', fixtureSha256: 'x', tasks: 0, arms: [{ arm: 'cortex-notes-stem' }] },
        { lane: 'longmemeval-s', fixtureSha256: 'y', tasks: 0, arms: [] },
      ],
      limitations: RECALL_LIMITATIONS,
    } as unknown as MemoryLaneRecallRecord;
    expect(recordedRecallPresets(record).map((preset) => preset.name)).toEqual(['cortex-notes-stem']);
    const empty = { ...record, lanes: [] } as unknown as MemoryLaneRecallRecord;
    expect(() => recordedRecallPresets(empty)).toThrow('recall record carries no lane');
    const foreign = {
      ...record,
      lanes: [{ ...record.lanes[0]!, arms: [{ arm: 'cortex-unknown' }] }],
    } as unknown as MemoryLaneRecallRecord;
    expect(() => recordedRecallPresets(foreign)).toThrow('recall record names unknown arm: cortex-unknown');
  });
});

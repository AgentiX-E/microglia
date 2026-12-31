import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONCISE_ANSWER_NOTE,
  REHEARSAL_ANSWER_NOTE,
  LOCOMO_CATEGORIES,
  LOCOMO_CORRECT_THRESHOLD,
  LOCOMO_LANE,
  LONG_MEM_EVAL_LANE,
  LONG_MEM_EVAL_QUESTION_TYPES,
  MEMORY_LANE_METRIC,
  MEMORY_LANE_SCHEMA,
  buildMemoryLaneReadback,
  createLocomoAdapter,
  createLongMemEvalAdapter,
  locomoItemMetric,
  locomoMultiAnswerF1,
  locomoStrata,
  locomoTasks,
  locomoTokenF1,
  longMemEvalDeterministicCheck,
  longMemEvalJudgePrompt,
  longMemEvalStrata,
  longMemEvalTasks,
  memoryLaneReadbackLines,
  normalizeLocomoAnswer,
  normalizeLongMemEvalAnswer,
  parseMemoryLaneCandidate,
  porterStem,
  renderLocomoPrompt,
  renderLongMemEvalPrompt,
  renderMemoryOnlyNotes,
  scoreLocomoCandidate,
  scoreLongMemEvalCandidate,
  type LocomoTask,
  type LongMemEvalTask,
} from '../memory-lane-adapters.js';

const LONGMEM_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const longMemText = readFileSync(LONGMEM_FIXTURE, 'utf8');
const locomoText = readFileSync(LOCOMO_FIXTURE, 'utf8');
const longMemRows = JSON.parse(longMemText) as Record<string, unknown>[];
const locomoSamples = JSON.parse(locomoText) as Record<string, unknown>[];
const longMemTasks = longMemEvalTasks(longMemRows);
const locomo = locomoTasks(locomoSamples);

function lmeRow(index = 0): Record<string, unknown> {
  return structuredClone(longMemRows[index]!);
}

function locoSample(): Record<string, unknown> {
  return structuredClone(locomoSamples[0]!);
}

function lmeTask(overrides: Partial<LongMemEvalTask> = {}): LongMemEvalTask {
  return {
    id: 'task-1',
    benchmark: LONG_MEM_EVAL_LANE,
    questionType: 'single-session-user',
    question: 'What did the user order?',
    answer: '15 days',
    questionDate: '2023/05/20 (Sat) 18:06',
    abstention: false,
    history: [{ role: 'user', content: 'I stayed 15 days.', at: '2023/05/20 (Sat) 18:06', sessionId: 's1' }],
    evidenceSessionIds: ['s1'],
    ...overrides,
  };
}

function locomoTask(overrides: Partial<LocomoTask> = {}): LocomoTask {
  return {
    id: 'conv-x:q0',
    benchmark: LOCOMO_LANE,
    sampleId: 'conv-x',
    index: 0,
    category: 4,
    question: 'What did she study?',
    answer: 'adoption agencies',
    evidence: ['D1:1'],
    history: [
      {
        role: 'user',
        content: 'I studied adoption agencies.',
        at: '2023/05/01',
        sessionId: 'session_1',
        diaId: 'D1:1',
        speaker: 'Caroline',
      },
    ],
    ...overrides,
  };
}

describe('memory lane fixtures', () => {
  it('reads the six LongMemEval-S questions in canonical order with every type once', () => {
    expect(longMemTasks).toHaveLength(6);
    expect(longMemTasks.map((task) => task.id)).toEqual(['6f9b354f', '75832dbd', '8077ef71', '89527b6b', 'a2f3aa27', 'edced276']);
    expect(new Set(longMemTasks.map((task) => task.questionType))).toEqual(new Set(LONG_MEM_EVAL_QUESTION_TYPES));
    expect(longMemTasks.reduce((sum, task) => sum + task.history.length, 0)).toBe(30);
    expect(new Set(longMemTasks.flatMap((task) => task.history.map((message) => message.sessionId))).size).toBe(8);
    expect(longMemTasks.filter((task) => task.abstention)).toHaveLength(0);
    const knowledge = longMemTasks.find((task) => task.id === 'a2f3aa27')!;
    expect(knowledge.questionType).toBe('knowledge-update');
    expect(knowledge.answer).toBe('1300');
    expect(knowledge.evidenceSessionIds.length).toBeGreaterThan(0);
  });

  it('reads the LoCoMo conversation, its orphan timestamp keys, captions and five categories', () => {
    expect(locomo).toHaveLength(5);
    expect(locomo.map((task) => task.id)).toEqual(['conv-26:q0', 'conv-26:q1', 'conv-26:q2', 'conv-26:q3', 'conv-26:q4']);
    expect(locomo.map((task) => task.category)).toEqual([...LOCOMO_CATEGORIES]);
    expect(locomo[0]!.history).toHaveLength(419);
    expect(new Set(locomo[0]!.history.map((message) => message.sessionId)).size).toBe(19);
    expect(locomo[0]!.history.some((message) => message.caption !== undefined)).toBe(true);
    expect(locomo[0]!.history.some((message) => message.caption === undefined)).toBe(true);
    expect(locomo[0]!.history[0]).toMatchObject({ role: 'user', speaker: 'Caroline', diaId: 'D1:1' });
    expect(locomo[0]!.history[1]).toMatchObject({ role: 'assistant', speaker: 'Melanie' });
    expect(locomo[4]!.answer).toBe('');
    expect(locomo[4]!.adversarialAnswer).toBe('necklace');
    expect(locomo[0]!.adversarialAnswer).toBeUndefined();
    expect(locomo[0]!.evidence).toEqual(['D2:8']);
  });

  it('treats answer_session_ids as optional and preserves abstention ids', () => {
    const row = lmeRow();
    delete row['answer_session_ids'];
    const rowAbs = lmeRow(1);
    delete rowAbs['answer_session_ids'];
    rowAbs['question_id'] = 'edced276_abs';
    const parsed = longMemEvalTasks([row, rowAbs]);
    expect(parsed.map((task) => task.id)).toEqual(['8077ef71', 'edced276_abs']);
    expect(parsed[1]!.abstention).toBe(true);
    expect(parsed[1]!.evidenceSessionIds).toEqual([]);
    expect(parsed[0]!.abstention).toBe(false);
  });

  it.each([
    ['not an array', () => ({})],
    ['entry not an object', () => [42]],
    ['missing id', () => [{ ...lmeRow(), question_id: '' }]],
    ['duplicate id', () => [lmeRow(), lmeRow()]],
    ['type is not a string', () => [{ ...lmeRow(), question_type: 7 }]],
    ['unknown type', () => [{ ...lmeRow(), question_type: 'other-type' }]],
    ['missing question', () => [{ ...lmeRow(), question: '  ' }]],
    ['answer not a string or number', () => [{ ...lmeRow(), answer: ['x'] }]],
    ['answer empty string', () => [{ ...lmeRow(), answer: '  ' }]],
    ['missing question date', () => [{ ...lmeRow(), question_date: 12 }]],
    ['sessions not an array', () => [{ ...lmeRow(), haystack_sessions: 'x' }]],
    ['dates not an array', () => [{ ...lmeRow(), haystack_dates: 'x' }]],
    ['session ids not an array', () => [{ ...lmeRow(), haystack_session_ids: 'x' }]],
    ['haystack lengths differ', () => [{ ...lmeRow(), haystack_dates: [] }]],
    ['evidence ids not an array', () => [{ ...lmeRow(), answer_session_ids: 's1' }]],
    ['evidence id not a string', () => [{ ...lmeRow(), answer_session_ids: [1] }]],
    ['session entry not an array', () => [{ ...lmeRow(), haystack_sessions: ['x'] }]],
    ['session date not a string', () => [{ ...lmeRow(), haystack_dates: [3] }]],
    ['session id not a string', () => [{ ...lmeRow(), haystack_session_ids: [3] }]],
    ['message not an object', () => [{ ...lmeRow(), haystack_sessions: [[1]] }]],
    ['message role invalid', () => [{ ...lmeRow(), haystack_sessions: [[{ role: 'system', content: 'x' }]] }]],
    ['message content missing', () => [{ ...lmeRow(), haystack_sessions: [[{ role: 'user', content: '' }]] }]],
  ])('refuses LongMemEval input when %s', (_label, make) => {
    expect(() => longMemEvalTasks(make())).toThrow(RangeError);
  });

  it.each([
    ['not an array', () => ({})],
    ['sample not an object', () => [1]],
    ['missing sample id', () => [{ ...locoSample(), sample_id: '' }]],
    ['duplicate sample id', () => [locoSample(), locoSample()]],
    ['conversation not an object', () => [{ ...locoSample(), conversation: 1 }]],
    ['speaker_a missing', () => [{ ...locoSample(), conversation: { ...(locoSample()['conversation'] as object), speaker_a: '' } }]],
    ['session value not an array', () => [{ ...locoSample(), conversation: { ...(locoSample()['conversation'] as object), session_1: 'x' } }]],
    [
      'session timestamp missing',
      () => {
        const sample = locoSample();
        const conversation = sample['conversation'] as Record<string, unknown>;
        delete conversation['session_1_date_time'];
        return [sample];
      },
    ],
    [
      'message not an object',
      () => [{ ...locoSample(), conversation: { ...(locoSample()['conversation'] as object), session_1: [1] } }],
    ],
    [
      'message speaker missing',
      () => [
        {
          ...locoSample(),
          conversation: {
            ...(locoSample()['conversation'] as object),
            session_1: [{ speaker: '', dia_id: 'D1:1', text: 'x' }],
          },
        },
      ],
    ],
    [
      'message speaker unknown',
      () => [
        {
          ...locoSample(),
          conversation: {
            ...(locoSample()['conversation'] as object),
            session_1: [{ speaker: 'Stranger', dia_id: 'D1:1', text: 'x' }],
          },
        },
      ],
    ],
    [
      'message dia id missing',
      () => [
        {
          ...locoSample(),
          conversation: {
            ...(locoSample()['conversation'] as object),
            session_1: [{ speaker: 'Caroline', dia_id: '', text: 'x' }],
          },
        },
      ],
    ],
    [
      'message text missing',
      () => [
        {
          ...locoSample(),
          conversation: {
            ...(locoSample()['conversation'] as object),
            session_1: [{ speaker: 'Caroline', dia_id: 'D1:1', text: '' }],
          },
        },
      ],
    ],
    [
      'caption not a string',
      () => [
        {
          ...locoSample(),
          conversation: {
            ...(locoSample()['conversation'] as object),
            session_1: [{ speaker: 'Caroline', dia_id: 'D1:1', text: 'x', blip_caption: 5 }],
          },
        },
      ],
    ],
    ['qa not an array', () => [{ ...locoSample(), qa: 'x' }]],
    ['qa item not an object', () => [{ ...locoSample(), qa: [3] }]],
    ['question missing', () => [{ ...locoSample(), qa: [{ question: '', answer: 'x', category: 1, evidence: [] }] }]],
    ['category not a number', () => [{ ...locoSample(), qa: [{ question: 'q', answer: 'x', category: '1', evidence: [] }] }]],
    ['category not an integer', () => [{ ...locoSample(), qa: [{ question: 'q', answer: 'x', category: 1.5, evidence: [] }] }]],
    ['category out of range', () => [{ ...locoSample(), qa: [{ question: 'q', answer: 'x', category: 6, evidence: [] }] }]],
    ['evidence not an array', () => [{ ...locoSample(), qa: [{ question: 'q', answer: 'x', category: 1, evidence: 'D1:1' }] }]],
    ['evidence id not a string', () => [{ ...locoSample(), qa: [{ question: 'q', answer: 'x', category: 1, evidence: [2] }] }]],
    ['answer missing for a scored category', () => [{ ...locoSample(), qa: [{ question: 'q', category: 1, evidence: [] }] }]],
    [
      'adversarial answer not a string',
      () => [{ ...locoSample(), qa: [{ question: 'q', category: 5, evidence: [], adversarial_answer: 4 }] }],
    ],
  ])('refuses LoCoMo input when %s', (_label, make) => {
    expect(() => locomoTasks(make())).toThrow(RangeError);
  });

  it('accepts an adversarial question without a gold answer', () => {
    const sample = locoSample();
    sample['qa'] = [{ question: 'q', category: 5, evidence: [], adversarial_answer: 'wrong value' }];
    const [task] = locomoTasks([sample]);
    expect(task).toMatchObject({ category: 5, answer: '', adversarialAnswer: 'wrong value' });
  });
});

describe('prompt rendering and reply parsing', () => {
  it('renders LongMemEval prompts deterministically with the pack above the question', () => {
    const task = longMemTasks[0]!;
    const empty = renderLongMemEvalPrompt(task, { rendered: '', ids: [] });
    expect(empty).toBe(renderLongMemEvalPrompt(task, { rendered: '', ids: [] }));
    expect(empty).not.toContain('Memory notes:');
    expect(empty).toContain(task.question);
    expect(empty).toContain(task.questionDate);
    expect(empty).toContain(task.history[0]!.content);
    const packed = renderLongMemEvalPrompt(task, { rendered: 'Rule: keep the latest value.', ids: ['k1'] });
    expect(packed.indexOf('Rule: keep the latest value.')).toBeGreaterThanOrEqual(0);
    expect(packed.indexOf('Rule: keep the latest value.')).toBeLessThan(packed.lastIndexOf(task.question));
  });

  it('renders LoCoMo prompts with dialogue ids, speakers, captions and the pack', () => {
    const task = locomo[0]!;
    const empty = renderLocomoPrompt(task, { rendered: '', ids: [] });
    expect(empty).toBe(renderLocomoPrompt(task, { rendered: '', ids: [] }));
    expect(empty).not.toContain('Memory notes:');
    expect(empty).toContain('[D1:1 @');
    expect(empty).toContain('Caroline:');
    expect(empty).toContain('[image:');
    expect(empty).toContain(task.question);
    const packed = renderLocomoPrompt(task, { rendered: 'Rule: latest wins.', ids: ['k1'] });
    expect(packed.indexOf('Rule: latest wins.')).toBeLessThan(packed.lastIndexOf(task.question));
  });

  it('withholds the transcript in the memory-only mode and states an empty pack', () => {
    const task = longMemTasks[0]!;
    const notes = { rendered: 'Rule: keep the latest value.', ids: ['k1'] };
    const only = renderLongMemEvalPrompt(task, notes, 'memory-only');
    expect(only).toContain('using only notes remembered from it.');
    expect(only).toContain('Rule: keep the latest value.');
    expect(only).not.toContain(task.history[0]!.content);
    expect(only).not.toContain('Conversation history:');
    expect(only.indexOf('Rule: keep the latest value.')).toBeLessThan(only.lastIndexOf(task.question));
    expect(renderLongMemEvalPrompt(task, { rendered: '', ids: [] }, 'memory-only')).toContain('(no notes were retrieved)');
    expect(renderMemoryOnlyNotes({ rendered: '  ', ids: [] })).toBe('(no notes were retrieved)');
    expect(renderMemoryOnlyNotes(notes)).toBe('Rule: keep the latest value.');

    const loco = locomo[0]!;
    const locoOnly = renderLocomoPrompt(loco, notes, 'memory-only');
    expect(locoOnly).toContain('using only notes remembered from it.');
    expect(locoOnly).toContain('Rule: keep the latest value.');
    expect(locoOnly).not.toContain(loco.history[0]!.content);
    expect(locoOnly).not.toContain('Conversation history:');
    expect(renderLocomoPrompt(loco, { rendered: '', ids: [] }, 'memory-only')).toContain('(no notes were retrieved)');
  });

  it('adds the concise-answer note just above Answer: in both lanes and both evidence modes', () => {
    const notes = { rendered: 'Rule: keep the latest value.', ids: ['k1'] };
    const task = longMemTasks[0]!;
    const loco = locomo[0]!;
    for (const prompt of [
      renderLongMemEvalPrompt(task, notes),
      renderLongMemEvalPrompt(task, notes, 'memory-only'),
      renderLocomoPrompt(loco, notes),
      renderLocomoPrompt(loco, notes, 'memory-only'),
    ]) {
      expect(prompt.endsWith('\nAnswer:')).toBe(true);
      expect(prompt).not.toContain(CONCISE_ANSWER_NOTE);
    }
    for (const prompt of [
      renderLongMemEvalPrompt(task, notes, 'transcript', 'concise'),
      renderLongMemEvalPrompt(task, notes, 'memory-only', 'concise'),
      renderLocomoPrompt(loco, notes, 'transcript', 'concise'),
      renderLocomoPrompt(loco, notes, 'memory-only', 'concise'),
    ]) {
      expect(prompt.endsWith(`\n${CONCISE_ANSWER_NOTE}\nAnswer:`)).toBe(true);
      expect(prompt).toContain('Answer with only the shortest words or phrase');
    }
  });

  it('parses non-empty replies and refuses blank ones', () => {
    expect(parseMemoryLaneCandidate('')).toBeUndefined();
    expect(parseMemoryLaneCandidate(' \n\t')).toBeUndefined();
    expect(parseMemoryLaneCandidate('  hello world \n')).toEqual({ text: 'hello world' });
    expect(parseMemoryLaneCandidate('line one\nline two')).toEqual({ text: 'line one\nline two' });
  });

  it('adds the rehearsal note above the step-by-step marker in both lanes and both evidence modes', () => {
    const notes = { rendered: '- [2023/05/24] (s1) user: I visited Lisbon on 3 May 2023.', ids: ['k1'] };
    const task = longMemTasks[0]!;
    const loco = locomo[0]!;
    for (const prompt of [
      renderLongMemEvalPrompt(task, notes, 'transcript', 'rehearsal'),
      renderLongMemEvalPrompt(task, notes, 'memory-only', 'rehearsal'),
      renderLocomoPrompt(loco, notes, 'transcript', 'rehearsal'),
      renderLocomoPrompt(loco, notes, 'memory-only', 'rehearsal'),
    ]) {
      expect(prompt.endsWith(`\n${REHEARSAL_ANSWER_NOTE}\nAnswer (step by step):`)).toBe(true);
      expect(prompt).toContain('quote its date and the fact it states');
    }
    // plain and concise tails are unchanged by the new style
    expect(renderLongMemEvalPrompt(task, notes, 'memory-only')).toContain('\nAnswer:');
    expect(renderLongMemEvalPrompt(task, notes, 'memory-only', 'concise')).toContain(
      `\n${CONCISE_ANSWER_NOTE}\nAnswer:`,
    );
  });

  it('scores only the final Answer: line of a rehearsal reply', () => {
    const reply = [
      '- 3 May 2023: visited Lisbon',
      '- 9 May 2023: left Lisbon',
      'There are two dated items, so the count is 2.',
      'Answer: 2',
    ].join('\n');
    expect(parseMemoryLaneCandidate(reply, 'rehearsal')).toEqual({ text: '2' });
    // the scratchpad is not credited: the gold value in the list is not the final answer
    expect(parseMemoryLaneCandidate('- 18 days\nAnswer: 19', 'rehearsal')).toEqual({ text: '19' });
    // last marker wins and bold markdown around the label and value is stripped
    expect(parseMemoryLaneCandidate('Answer: first\n**Answer:** **Lisbon**', 'rehearsal')).toEqual({
      text: 'Lisbon',
    });
    // a full-width colon is accepted
    expect(parseMemoryLaneCandidate('note\nanswer\uff1aParis', 'rehearsal')).toEqual({ text: 'Paris' });
    // no marker falls back to the whole reply rather than dropping the answer
    expect(parseMemoryLaneCandidate('  Lisbon in May  ', 'rehearsal')).toEqual({ text: 'Lisbon in May' });
    expect(parseMemoryLaneCandidate(' \n ', 'rehearsal')).toBeUndefined();
    // an empty marker value is skipped in favour of an earlier non-empty one
    expect(parseMemoryLaneCandidate('Answer: real\nAnswer:   ', 'rehearsal')).toEqual({ text: 'real' });
    expect(parseMemoryLaneCandidate('Answer:', 'rehearsal')).toEqual({ text: 'Answer:' });
    // plain keeps the whole reply even when it has an Answer: line
    expect(parseMemoryLaneCandidate(reply)).toEqual({ text: reply });
  });
});

describe('LoCoMo official scoring port', () => {
  it.each([
    ['ties', 'tie'],
    ['ying', 'ying'],
    ['yellowing', 'yellow'],
    ['ponies', 'poni'],
    ['caresses', 'caress'],
    ['cats', 'cat'],
    ['bass', 'bass'],
    ['sky', 'sky'],
    ['skies', 'sky'],
    ['news', 'news'],
    ['dying', 'die'],
    ['lying', 'lie'],
    ['tying', 'tie'],
    ['innings', 'inning'],
    ['howe', 'howe'],
    ['proceed', 'proceed'],
    ['exceed', 'exceed'],
    ['succeed', 'succeed'],
    ['died', 'die'],
    ['spied', 'spi'],
    ['feed', 'feed'],
    ['agreed', 'agre'],
    ['bled', 'bled'],
    ['motoring', 'motor'],
    ['sing', 'sing'],
    ['hopping', 'hop'],
    ['falling', 'fall'],
    ['hissing', 'hiss'],
    ['fizzed', 'fizz'],
    ['failing', 'fail'],
    ['filing', 'file'],
    ['conflated', 'conflat'],
    ['troubled', 'troubl'],
    ['sized', 'size'],
    ['happy', 'happi'],
    ['day', 'day'],
    ['try', 'tri'],
    ['enjoy', 'enjoy'],
    ['radicalli', 'radic'],
    ['calli', 'calli'],
    ['tional', 'tional'],
    ['relational', 'relat'],
    ['conditional', 'condit'],
    ['valenci', 'valenc'],
    ['hesitanci', 'hesit'],
    ['digitizer', 'digit'],
    ['conformabli', 'conform'],
    ['differentli', 'differ'],
    ['vileli', 'vile'],
    ['analogousli', 'analog'],
    ['vietnamization', 'vietnam'],
    ['predication', 'predic'],
    ['operator', 'oper'],
    ['feudalism', 'feudal'],
    ['decisiveness', 'decis'],
    ['hopefulness', 'hope'],
    ['callousness', 'callous'],
    ['formaliti', 'formal'],
    ['sensitiviti', 'sensit'],
    ['sensibiliti', 'sensibl'],
    ['awfulli', 'aw'],
    ['theologi', 'theolog'],
    ['geologi', 'geolog'],
    ['archaeologi', 'archaeolog'],
    ['logi', 'logi'],
    ['adoption', 'adopt'],
    ['million', 'million'],
    ['probate', 'probat'],
    ['cease', 'ceas'],
    ['rate', 'rate'],
    ['are', 'are'],
    ['controll', 'control'],
    ['roll', 'roll'],
    ['formative', 'form'],
    ['electrical', 'electr'],
    ['goodness', 'good'],
    ['adjustable', 'adjust'],
    ['effective', 'effect'],
    ['bowdlerize', 'bowdler'],
    ['fizz', 'fizz'],
    ['fizzing', 'fizz'],
    ['trying', 'tri'],
    ['watching', 'watch'],
    ['watched', 'watch'],
    ['watches', 'watch'],
    ['running', 'run'],
    ['runs', 'run'],
    ['runner', 'runner'],
    ['caress', 'caress'],
    ['pony', 'poni'],
    ['buses', 'buse'],
    ['bus', 'bu'],
    ['queries', 'queri'],
    ['query', 'queri'],
    ['studies', 'studi'],
    ['study', 'studi'],
  ])('stems %s as NLTK PorterStemmer does (%s)', (word, expected) => {
    expect(porterStem(word)).toBe(expected);
  });

  it('normalises answers with the official comma, article and punctuation rules', () => {
    expect(normalizeLocomoAnswer('The Adoption, Agencies and more!')).toBe('adoption agencies more');
    expect(normalizeLocomoAnswer('  A  "quoted"   Answer?? ')).toBe('quoted answer');
    expect(normalizeLocomoAnswer('...')).toBe('');
  });

  it('computes token F1 with stemming and multiset overlap', () => {
    expect(locomoTokenF1('Adoption agencies', 'Adoption agencies')).toBe(1);
    expect(locomoTokenF1('Adoption', 'Adoption agencies')).toBeCloseTo(2 / 3, 12);
    expect(locomoTokenF1('day day', 'day night')).toBeCloseTo(0.5, 12);
    expect(locomoTokenF1('zzz', 'Adoption agencies')).toBe(0);
    expect(locomoTokenF1('', 'Adoption agencies')).toBe(0);
    expect(locomoTokenF1('Adoption', '...')).toBe(0);
  });

  it('scores multi-answer golds by the best comma-separated match per sub-answer', () => {
    expect(locomoMultiAnswerF1('Adoption agencies', 'Adoption agencies')).toBe(1);
    expect(locomoMultiAnswerF1('psychology', 'Psychology, counseling certification')).toBeCloseTo(0.5, 12);
    expect(
      locomoMultiAnswerF1('psychology, counseling certification', 'Psychology, counseling certification'),
    ).toBe(1);
    expect(locomoMultiAnswerF1('zzz', 'Adoption agencies')).toBe(0);
  });

  it('applies the five-category scoring rules on the real sample', () => {
    for (const task of locomo) {
      const gold = task.category === 5 ? 'No information available' : task.answer;
      expect(locomoItemMetric(task, gold)).toBe(1);
      expect(locomoItemMetric(task, 'zzz-unrelated-token')).toBe(0);
    }
    const adversarial = locomo[4]!;
    expect(locomoItemMetric(adversarial, 'That is not mentioned here.')).toBe(1);
    expect(locomoItemMetric(adversarial, 'necklace')).toBe(0);
    expect(locomoItemMetric(locomo[0]!, 'Adoption')).toBeCloseTo(2 / 3, 12);
  });

  it('keeps only the pre-semicolon gold for category 3 and uses token F1 for category 4', () => {
    const openDomain = locomoTask({ category: 3, answer: 'alpha; beta' });
    expect(locomoItemMetric(openDomain, 'alpha')).toBe(1);
    expect(locomoItemMetric(openDomain, 'beta')).toBe(0);
    const singleHop = locomoTask({ category: 4, answer: 'alpha, beta' });
    expect(locomoItemMetric(singleHop, 'alpha')).toBeCloseTo(2 / 3, 12);
  });

  it('binarises the continuous metric at the declared threshold', () => {
    expect(LOCOMO_CORRECT_THRESHOLD).toBe(0.5);
    const exact = locomo[0]!;
    expect(scoreLocomoCandidate(exact, { text: exact.answer })).toBe(true);
    expect(scoreLocomoCandidate(exact, { text: 'zzz' })).toBe(false);
    expect(scoreLocomoCandidate(exact, { text: 'Adoption' })).toBe(true);
    const low = locomoTask({ category: 4, answer: 'one two three four' });
    expect(locomoItemMetric(low, 'one')).toBeCloseTo(0.4, 12);
    expect(scoreLocomoCandidate(low, { text: 'one' })).toBe(false);
  });
});

describe('LongMemEval deterministic pre-check and judge prompt', () => {
  it('normalises case, punctuation and whitespace', () => {
    expect(normalizeLongMemEvalAnswer('  Hello, World!!  42 ')).toBe('hello world 42');
    expect(normalizeLongMemEvalAnswer('...')).toBe('');
  });

  it('accepts gold answers and rejects unrelated replies on the real sample', () => {
    for (const task of longMemTasks) {
      expect(longMemEvalDeterministicCheck(task, { text: task.answer })).toBe(true);
      expect(longMemEvalDeterministicCheck(task, { text: 'zzz-unrelated-token' })).toBe(false);
      expect(scoreLongMemEvalCandidate(task, { text: task.answer })).toBe(true);
    }
  });

  it('honours containment, temporal off-by-one and empty-answer branches', () => {
    const task = lmeTask();
    expect(longMemEvalDeterministicCheck(task, { text: 'I spent 15 days there.' })).toBe(true);
    expect(longMemEvalDeterministicCheck(task, { text: '   ' })).toBe(false);
    expect(longMemEvalDeterministicCheck(lmeTask({ answer: '...' }), { text: 'anything' })).toBe(false);
    expect(longMemEvalDeterministicCheck(task, { text: '!!!' })).toBe(false);
    const temporal = lmeTask({ questionType: 'temporal-reasoning', answer: '26 days. 27 days acceptable.' });
    expect(longMemEvalDeterministicCheck(temporal, { text: '27 days' })).toBe(true);
    expect(longMemEvalDeterministicCheck(temporal, { text: '10 days' })).toBe(false);
    expect(longMemEvalDeterministicCheck(temporal, { text: 'I do not recall' })).toBe(false);
    const wordyTemporal = lmeTask({ questionType: 'temporal-reasoning', answer: 'a while ago' });
    expect(longMemEvalDeterministicCheck(wordyTemporal, { text: '5 days' })).toBe(false);
  });

  it('accepts abstention phrasing only for abstention tasks', () => {
    const abstention = lmeTask({
      id: 'task-1_abs',
      abstention: true,
      answer: 'The conversation never states the answer.',
    });
    expect(longMemEvalDeterministicCheck(abstention, { text: 'The information is incomplete.' })).toBe(true);
    expect(longMemEvalDeterministicCheck(abstention, { text: 'I cannot answer that question.' })).toBe(true);
    expect(longMemEvalDeterministicCheck(abstention, { text: '15 days' })).toBe(false);
    expect(longMemEvalStrata(abstention)).toContain('abstention:yes');
    expect(longMemEvalStrata(lmeTask())).toContain('abstention:no');
  });

  it('builds the six official judge prompt branches', () => {
    const prompts = new Set<string>();
    for (const task of longMemTasks) {
      const prompt = longMemEvalJudgePrompt(task, { text: 'probe response' });
      prompts.add(prompt);
      expect(prompt).toContain(task.question);
      expect(prompt).toContain(task.answer);
      expect(prompt).toContain('probe response');
    }
    expect(prompts.size).toBe(6);
    const byType = (type: LongMemEvalTask['questionType']): string =>
      longMemEvalJudgePrompt(lmeTask({ questionType: type }), { text: 'probe' });
    expect(byType('temporal-reasoning')).toContain('off-by-one');
    expect(byType('single-session-preference')).toContain('Rubric:');
    expect(byType('knowledge-update')).toContain('previous information');
    expect(byType('single-session-user')).toContain('subset of the information');
    expect(byType('single-session-assistant')).toContain('subset of the information');
    expect(byType('multi-session')).toContain('subset of the information');
    const abstention = lmeTask({ abstention: true, answer: 'Explanation text.' });
    expect(longMemEvalJudgePrompt(abstention, { text: 'probe' })).toContain('unanswerable');
  });
});

describe('lane adapters through the protocol contract', () => {
  it('exposes all five methods for both lanes and loads the same corpus', async () => {
    const lme = createLongMemEvalAdapter(longMemTasks);
    const loco = createLocomoAdapter(locomo);
    expect(Object.keys(lme).sort()).toEqual(['load', 'parse', 'prompt', 'score', 'strata']);
    expect(Object.keys(loco).sort()).toEqual(['load', 'parse', 'prompt', 'score', 'strata']);
    expect(await lme.load()).toBe(longMemTasks);
    expect(await loco.load()).toBe(locomo);
    const task = longMemTasks[0]!;
    const pack = { rendered: 'Rule: keep the latest value.', ids: ['k1'] };
    expect(lme.prompt(task, pack)).toBe(renderLongMemEvalPrompt(task, pack));
    expect(lme.parse('  answer ')).toEqual({ text: 'answer' });
    expect(lme.parse('   ')).toBeUndefined();
    expect(await lme.score(task, { text: task.answer })).toBe(true);
    expect(await lme.score(task, { text: 'zzz' })).toBe(false);
    expect(lme.strata(task)).toEqual(longMemEvalStrata(task));
    const locoTask = locomo[0]!;
    expect(loco.prompt(locoTask, pack)).toBe(renderLocomoPrompt(locoTask, pack));
    expect(loco.parse('x')).toEqual({ text: 'x' });
    expect(await loco.score(locoTask, { text: locoTask.answer })).toBe(true);
    expect(await loco.score(locoTask, { text: 'zzz' })).toBe(false);
    expect(loco.strata(locoTask)).toEqual(['benchmark:locomo10', 'category:1']);
  });

  it('names outcome-blind strata from the task alone', () => {
    expect(longMemEvalStrata(lmeTask())).toEqual([
      'benchmark:longmemeval-s',
      'question-type:single-session-user',
      'abstention:no',
    ]);
    expect(locomoStrata(locomoTask({ category: 3 }))).toEqual(['benchmark:locomo10', 'category:3']);
  });
});

describe('the memory lane readback', () => {
  it('recomputes every reading and verdict from the committed fixtures', () => {
    const record = buildMemoryLaneReadback(longMemText, locomoText);
    expect(record.schema).toBe(MEMORY_LANE_SCHEMA);
    expect(record.metric).toBe(MEMORY_LANE_METRIC);
    expect(record.source.longMemEval).toEqual({
      file: 'eval/fixtures/lanes/longmemeval-oracle-sample.json',
      bytes: 44980,
      sha256: 'dd921a64aaf59e71c66ffdefe6e3dc7cba0c7005dd5957963249d6cf4a80556f',
    });
    expect(record.source.locomo).toEqual({
      file: 'eval/fixtures/lanes/locomo-sample.json',
      bytes: 184587,
      sha256: '309dcd141547620436aee37e469e3f73784b89e8a91ce1556bcfb42f34f5bf03',
    });
    expect(record.reading.longMemEval).toMatchObject({
      tasks: 6,
      messages: 30,
      sessions: 8,
      abstentions: 0,
    });
    expect(record.reading.longMemEval.questionTypes).toEqual(
      LONG_MEM_EVAL_QUESTION_TYPES.map((type) => ({ type, count: 1 })),
    );
    expect(record.reading.locomo).toMatchObject({ samples: 1, tasks: 5, messages: 419, sessions: 19 });
    expect(record.reading.locomo.categories).toEqual(
      LOCOMO_CATEGORIES.map((category) => ({ category, count: 1 })),
    );
    expect(record.reading.scoring).toEqual({
      longMemEvalGold: 6,
      longMemEvalWrong: 0,
      judgePrompts: 6,
      locomoGold: 5,
      locomoWrong: 5,
      locomoPartialF1: 0.6667,
    });
    expect(record.reading.contract).toEqual({
      methods: 10,
      orderStable: true,
      promptsChecked: 11,
      promptFailures: 0,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
    expect(record.replicationVerified).toBe(true);
    expect(record.limitations).toHaveLength(5);
    expect(buildMemoryLaneReadback(longMemText, locomoText)).toEqual(record);
  });

  it('prints one line per data block, verdict and the replication footer', () => {
    const record = buildMemoryLaneReadback(longMemText, locomoText);
    const lines = memoryLaneReadbackLines(record);
    expect(lines[0]).toBe(`metric: ${MEMORY_LANE_METRIC}`);
    expect(lines).toHaveLength(6 + Object.keys(record.verdicts).length + 1);
    expect(lines.at(-1)).toBe('replication verified: true');
    expect(lines.some((line) => line.startsWith('verdict locomoEvidenceResolves: true'))).toBe(true);
  });

  it('refuses malformed fixtures, domain vocabulary and empty task sets', () => {
    expect(() => buildMemoryLaneReadback('{', locomoText)).toThrow('longmemeval fixture: not JSON');
    expect(() => buildMemoryLaneReadback(longMemText, '{')).toThrow('locomo fixture: not JSON');
    expect(() => buildMemoryLaneReadback(longMemText, '{}')).toThrow('locomo fixture: expected array');
    const domainRow = lmeRow();
    domainRow['question'] = 'Write an nl2sql query for this.';
    expect(() => buildMemoryLaneReadback(JSON.stringify([domainRow]), locomoText)).toThrow(
      'leaks a coupled downstream-domain keyword',
    );
    const domainSample = locoSample();
    (domainSample['qa'] as Record<string, unknown>[])[0]!['question'] = 'Select * from table.';
    expect(() => buildMemoryLaneReadback(longMemText, JSON.stringify([domainSample]))).toThrow(
      'leaks a coupled downstream-domain keyword',
    );
    expect(() => buildMemoryLaneReadback('[]', locomoText)).toThrow('expected at least one task');
    expect(() => buildMemoryLaneReadback(longMemText, '[]')).toThrow('expected at least one task');
  });
});

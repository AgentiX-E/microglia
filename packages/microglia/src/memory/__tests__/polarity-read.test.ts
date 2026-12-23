import { describe, expect, it } from 'vitest';
import {
  POLARITY_HEAD_LINES,
  contentWords,
  lineTimestamp,
  parsePolarityPackLines,
  polarityAppendPack,
  polarityFrame,
  polarityReadPack,
  polarityTailFrame,
  questionPolarity,
} from '../polarity-read.js';

const LME_A = '- [2023/05/23 (Tue) 13:01] (s1) user: My personal best charity 5K was 27 minutes and 45 seconds.';
const LME_B = '- [2023/05/30 (Tue) 13:53] (s2) user: I ran another charity 5K and set a personal best of 25:50.';
const LME_C = '- [2023/07/30 (Sun) 18:30] (s3) user: My previous charity 5K personal best was 27:45.';

describe('questionPolarity', () => {
  it('reads a question without a past marker as current', () => {
    expect(questionPolarity('What is my personal best charity 5K?')).toBe('current');
  });

  it('reads the documented past markers as past', () => {
    for (const phrase of ['initially', 'previously', 'before', 'used to', 'when I started', 'when I just started', 'earlier', 'originally']) {
      expect(questionPolarity(`What did I say ${phrase} about my 5K best?`)).toBe('past');
    }
  });

  it('is a pure function of the question text', () => {
    const question = 'Where did I originally keep my old sneakers?';
    expect(questionPolarity(question)).toBe(questionPolarity(question));
  });
});

describe('polarityFrame', () => {
  it('names the pole and the reading preference', () => {
    expect(polarityFrame('past')).toContain('earlier state');
    expect(polarityFrame('past')).toContain('prefer the earlier one');
    expect(polarityFrame('current')).toContain('current state');
    expect(polarityFrame('current')).toContain('prefer the later one');
  });
});

describe('contentWords', () => {
  it('keeps alphanumeric tokens longer than one character and drops stopwords', () => {
    expect(contentWords('What is the 5K personal best?')).toEqual(['5k', 'personal', 'best']);
  });

  it('splits on punctuation and collapses whitespace', () => {
    expect(contentWords('  Zillow/HotPads   vs.  others  ')).toEqual(['zillow', 'hotpads', 'vs', 'others']);
  });

  it('returns an empty list for an empty or punctuation-only text', () => {
    expect(contentWords('')).toEqual([]);
    expect(contentWords('?!...')).toEqual([]);
  });
});

describe('lineTimestamp', () => {
  it('parses a LongMemEval note line to a UTC instant', () => {
    expect(lineTimestamp(LME_A)).toBe(Date.UTC(2023, 4, 23, 13, 1));
  });

  it('parses a LoCoMo note line, including am/pm and a comma after the month', () => {
    expect(lineTimestamp('- [D1:3 @ 1:56 pm on 8 May, 2023] Caroline: I went to a group.')).toBe(
      Date.UTC(2023, 4, 8, 13, 56),
    );
    expect(lineTimestamp('- [D1:4 @ 12:05 am on 8 May, 2023] Caroline: early.')).toBe(
      Date.UTC(2023, 4, 8, 0, 5),
    );
    expect(lineTimestamp('- [D1:5 @ 12:30 pm on 8 May, 2023] Caroline: noon.')).toBe(
      Date.UTC(2023, 4, 8, 12, 30),
    );
    expect(lineTimestamp('- [D1:6 @ 9:05 am on 9 Sep, 2023] Caroline: morning.')).toBe(
      Date.UTC(2023, 8, 9, 9, 5),
    );
  });

  it('returns null for an unknown month or a line without a timestamp', () => {
    expect(lineTimestamp('- [D1:3 @ 1:56 pm on 8 Xyz, 2023] Caroline: text.')).toBeNull();
    expect(lineTimestamp('- plain note without a bracket')).toBeNull();
    expect(lineTimestamp('- [D1:3] Caroline: text.')).toBeNull();
  });
});

describe('parsePolarityPackLines', () => {
  it('numbers lines in order, skips blank lines and counts content overlap', () => {
    const rendered = [LME_A, '', LME_B].join('\n');
    const lines = parsePolarityPackLines(rendered, 'What is my personal best charity 5K?');
    expect(lines.map((line) => line.order)).toEqual([0, 1]);
    expect(lines.map((line) => line.overlap)).toEqual([4, 4]);
    expect(lines.map((line) => line.timestamp)).toEqual([
      Date.UTC(2023, 4, 23, 13, 1),
      Date.UTC(2023, 4, 30, 13, 53),
    ]);
  });

  it('leaves an empty pack empty', () => {
    expect(parsePolarityPackLines('', 'anything')).toEqual([]);
  });
});

describe('polarityReadPack', () => {
  it('moves the newest matching note to the head for a current question under a current frame', () => {
    const rendered = [LME_A, LME_C, LME_B].join('\n');
    const out = polarityReadPack(rendered, 'What is my personal best charity 5K?');
    const lines = out.split('\n');
    expect(lines[0]).toBe(polarityFrame('current'));
    expect(lines[1]).toBe(LME_C);
    expect(new Set(lines.slice(1))).toEqual(new Set([LME_A, LME_B, LME_C]));
  });

  it('moves the oldest matching note to the head for a past question under a past frame', () => {
    const rendered = [LME_B, LME_C, LME_A].join('\n');
    const out = polarityReadPack(rendered, 'What was my personal best charity 5K initially?');
    const lines = out.split('\n');
    expect(lines[0]).toBe(polarityFrame('past'));
    expect(lines[1]).toBe(LME_A);
  });

  it('breaks timestamp ties by the original relevance order', () => {
    const sameTime = '- [2023/05/30 (Tue) 13:53] (s2) user: charity 5K best is 25:50.';
    const rendered = [LME_B, sameTime].join('\n');
    const out = polarityReadPack(rendered, 'What is my charity 5K best?');
    expect(out.split('\n').slice(1)).toEqual([LME_B, sameTime]);
  });

  it('caps the promoted head at POLARITY_HEAD_LINES and keeps the rest in relevance order', () => {
    const extra = '- [2023/06/01 (Thu) 10:00] (s4) user: charity 5K training plan.';
    const latest = '- [2023/06/02 (Fri) 11:00] (s5) user: charity 5K race day.';
    const rendered = [LME_A, LME_B, LME_C, extra, latest].join('\n');
    const out = polarityReadPack(rendered, 'My charity 5K best?');
    const evidence = out.split('\n').slice(1);
    expect(evidence.slice(0, POLARITY_HEAD_LINES)).toEqual([LME_C, latest, extra]);
    expect(evidence.slice(POLARITY_HEAD_LINES)).toEqual([LME_A, LME_B]);
  });

  it('promotes a non-adjacent LoCoMo note by its parsed date', () => {
    const early = '- [D1:3 @ 1:56 pm on 8 May, 2023] Caroline: adoption agency meeting.';
    const late = '- [D2:1 @ 9:00 am on 9 Jun, 2023] Caroline: the adoption agency called.';
    const other = '- [D2:2 @ 9:01 am on 9 Jun, 2023] Melanie: sounds good.';
    const out = polarityReadPack([early, other, late].join('\n'), 'What did the adoption agency say?');
    expect(out.split('\n')[1]).toBe(late);
  });

  it('returns the pack unchanged when no line carries a timestamp', () => {
    const rendered = '- note one about charity 5K\n- note two about charity 5K';
    expect(polarityReadPack(rendered, 'My charity 5K?')).toBe(rendered);
  });

  it('returns the pack unchanged when no dated line shares a content word with the question', () => {
    const rendered = `${LME_A}\n${LME_B}`;
    expect(polarityReadPack(rendered, 'zzz qqq')).toBe(rendered);
  });

  it('returns an empty pack unchanged', () => {
    expect(polarityReadPack('', 'My charity 5K?')).toBe('');
  });

  it('keeps more notes than the head limit in the pack with no loss of lines', () => {
    const rendered = [LME_A, LME_B, LME_C].join('\n');
    const out = polarityReadPack(rendered, 'My charity 5K best?');
    expect(out.split('\n')).toHaveLength(4);
  });
});

describe('polarityTailFrame', () => {
  it('names the pole and points at the notes above', () => {
    expect(polarityTailFrame('past')).toContain('Notes above');
    expect(polarityTailFrame('past')).toContain('prefer the earlier one');
    expect(polarityTailFrame('current')).toContain('Notes above');
    expect(polarityTailFrame('current')).toContain('prefer the later one');
  });
});

describe('polarityAppendPack', () => {
  it('appends the past frame below a pack whose order is untouched', () => {
    const rendered = [LME_A, LME_B].join('\n');
    const out = polarityAppendPack(rendered, 'What was my charity 5K best originally?');
    expect(out).toBe(`${rendered}\n${polarityTailFrame('past')}`);
    expect(out.split('\n').slice(0, 2)).toEqual([LME_A, LME_B]);
  });

  it('appends the current frame below a pack whose order is untouched', () => {
    const rendered = [LME_A, LME_B].join('\n');
    const out = polarityAppendPack(rendered, 'What is my charity 5K best?');
    expect(out.split('\n').slice(0, 2)).toEqual([LME_A, LME_B]);
    expect(out.split('\n')[2]).toBe(polarityTailFrame('current'));
  });

  it('leaves a pack with no dated line and a pack with no matching dated line unchanged', () => {
    expect(polarityAppendPack('- note about charity 5K', 'My charity 5K?')).toBe('- note about charity 5K');
    const rendered = [LME_A, LME_B].join('\n');
    expect(polarityAppendPack(rendered, 'zzz qqq')).toBe(rendered);
  });

  it('leaves an empty pack unchanged', () => {
    expect(polarityAppendPack('', 'My charity 5K?')).toBe('');
  });
});

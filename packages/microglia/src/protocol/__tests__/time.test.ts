import { describe, expect, it } from 'vitest';

import {
  addDays,
  formatCalendarDate,
  normalizeRelativeTime,
  parseLaneTimestamp,
} from '../time.js';

describe('timestamps at the memory lanes carry', () => {
  it('reads the LongMemEval, LoCoMo and bare date shapes to the same calendar day', () => {
    expect(parseLaneTimestamp('2022/03/09 (Wed) 04:12')).toEqual({ year: 2022, month: 3, day: 9 });
    expect(parseLaneTimestamp('1:56 pm on 8 May, 2023')).toEqual({ year: 2023, month: 5, day: 8 });
    expect(parseLaneTimestamp('12:09 am on 13 September, 2023')).toEqual({ year: 2023, month: 9, day: 13 });
    expect(parseLaneTimestamp('2023-05-01')).toEqual({ year: 2023, month: 5, day: 1 });
    expect(parseLaneTimestamp(' 7 May 2023 ')).toEqual({ year: 2023, month: 5, day: 7 });
    expect(parseLaneTimestamp('8 may, 2023')).toEqual({ year: 2023, month: 5, day: 8 });
  });

  it('refuses an unknown shape instead of guessing a date', () => {
    expect(() => parseLaneTimestamp('yesterday')).toThrow('unsupported timestamp: yesterday');
    expect(() => parseLaneTimestamp('May 8, 2023')).toThrow('unsupported timestamp: May 8, 2023');
    expect(() => parseLaneTimestamp('')).toThrow('unsupported timestamp: ');
  });

  it('refuses a day that does not exist on the calendar', () => {
    expect(() => parseLaneTimestamp('2023-00-01')).toThrow('invalid calendar date in timestamp');
    expect(() => parseLaneTimestamp('2023-13-01')).toThrow('invalid calendar date in timestamp');
    expect(() => parseLaneTimestamp('2023-01-00')).toThrow('invalid calendar date in timestamp');
    expect(() => parseLaneTimestamp('2023-01-32')).toThrow('invalid calendar date in timestamp');
    expect(() => parseLaneTimestamp('31 February 2023')).toThrow('invalid calendar date in timestamp');
    expect(() => parseLaneTimestamp('29 February 2023')).toThrow('invalid calendar date in timestamp');
    expect(parseLaneTimestamp('29 February 2024')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(() => parseLaneTimestamp('8 Smarch 2023')).toThrow("unknown month 'Smarch'");
  });
});

describe('calendar arithmetic and formatting', () => {
  it('moves across month and year boundaries and respects leap years', () => {
    expect(formatCalendarDate(addDays({ year: 2023, month: 5, day: 8 }, -1))).toBe('7 May 2023');
    expect(formatCalendarDate(addDays({ year: 2023, month: 1, day: 1 }, -1))).toBe('31 December 2022');
    expect(formatCalendarDate(addDays({ year: 2023, month: 12, day: 31 }, 1))).toBe('1 January 2024');
    expect(formatCalendarDate(addDays({ year: 2024, month: 2, day: 28 }, 1))).toBe('29 February 2024');
    expect(formatCalendarDate(addDays({ year: 2023, month: 2, day: 28 }, 1))).toBe('1 March 2023');
  });
});

describe('relative time words resolved against the turn timestamp', () => {
  const AT = '1:56 pm on 8 May, 2023';

  it('resolves the LoCoMo q1 turn from "yesterday" to the gold answer date', () => {
    const resolved = normalizeRelativeTime(
      'I went to a LGBTQ support group yesterday and it was so powerful.',
      AT,
    );
    expect(resolved).toBe('I went to a LGBTQ support group on 7 May 2023 and it was so powerful.');
    expect(resolved).not.toContain('yesterday');
  });

  it('resolves today, tomorrow and the two-day forms', () => {
    expect(normalizeRelativeTime('I am tired today.', AT)).toBe('I am tired on 8 May 2023.');
    expect(normalizeRelativeTime('I will go tomorrow.', AT)).toBe('I will go on 9 May 2023.');
    expect(normalizeRelativeTime('It rained the day before yesterday.', AT)).toBe(
      'It rained on 6 May 2023.',
    );
    expect(normalizeRelativeTime('It clears the day after tomorrow.', AT)).toBe(
      'It clears on 10 May 2023.',
    );
  });

  it('capitalises a phrase that opens a sentence and keeps a supplied preposition', () => {
    expect(normalizeRelativeTime('Yesterday I went to the group.', AT)).toBe(
      'On 7 May 2023 I went to the group.',
    );
    expect(normalizeRelativeTime('I have not seen her since yesterday.', AT)).toBe(
      'I have not seen her since 7 May 2023.',
    );
    expect(normalizeRelativeTime('She left after today. Tomorrow she returns.', AT)).toBe(
      'She left after 8 May 2023. On 9 May 2023 she returns.',
    );
  });

  it('resolves last night and tonight to the night of a dated day', () => {
    expect(normalizeRelativeTime('Last night was amazing!', AT)).toBe(
      'The night of 7 May 2023 was amazing!',
    );
    expect(normalizeRelativeTime('This pic is from last night.', AT)).toBe(
      'This pic is from the night of 7 May 2023.',
    );
    expect(normalizeRelativeTime('I recommend resting tonight.', AT)).toBe(
      'I recommend resting the night of 8 May 2023.',
    );
    expect(normalizeRelativeTime('Tonight I rest.', AT)).toBe('The night of 8 May 2023 I rest.');
  });

  it('resolves last and next weekday to the nearest strict occurrence', () => {
    // 25 May 2023 is a Thursday.
    const thursday = '1:14 pm on 25 May, 2023';
    expect(normalizeRelativeTime('I ran a charity race last Saturday.', thursday)).toBe(
      'I ran a charity race on 20 May 2023.',
    );
    expect(normalizeRelativeTime('I ran a charity race last Thursday.', thursday)).toBe(
      'I ran a charity race on 18 May 2023.',
    );
    expect(normalizeRelativeTime('I am seeing her next Thursday.', thursday)).toBe(
      'I am seeing her on 1 June 2023.',
    );
    expect(normalizeRelativeTime('We met last Sunday.', thursday)).toBe('We met on 21 May 2023.');
  });

  it('resolves counted days ago from digits and number words', () => {
    const june9 = '7:55 pm on 9 June, 2023';
    expect(normalizeRelativeTime('I went to a conference two days ago.', june9)).toBe(
      'I went to a conference on 7 June 2023.',
    );
    expect(normalizeRelativeTime('I called 10 days ago.', june9)).toBe('I called on 30 May 2023.');
    expect(normalizeRelativeTime('It happened a day ago.', june9)).toBe(
      'It happened on 8 June 2023.',
    );
  });

  it('resolves calendar-week, month and year spans to explicit ranges and labels', () => {
    const friday = '7:55 pm on 9 June, 2023';
    expect(normalizeRelativeTime('I had a school event last week.', friday)).toBe(
      'I had a school event in the week of 29 May 2023 to 4 June 2023.',
    );
    expect(normalizeRelativeTime('I will travel next week.', friday)).toBe(
      'I will travel in the week of 12 June 2023 to 18 June 2023.',
    );
    expect(normalizeRelativeTime('I am busy this week.', friday)).toBe(
      'I am busy in the week of 5 June 2023 to 11 June 2023.',
    );
    expect(normalizeRelativeTime('Last month I got hurt.', friday)).toBe('In May 2023 I got hurt.');
    expect(normalizeRelativeTime('I moved last year.', friday)).toBe('I moved in 2022.');
    expect(normalizeRelativeTime('Next year I will finish.', friday)).toBe(
      'In 2024 I will finish.',
    );
    expect(normalizeRelativeTime('This month I am busy.', friday)).toBe('In June 2023 I am busy.');
    expect(normalizeRelativeTime('Next month I travel.', friday)).toBe('In July 2023 I travel.');
    expect(normalizeRelativeTime('This year I paint.', friday)).toBe('In 2023 I paint.');
    // 7 May 2023 is a Sunday: the week starts on Monday 1 May, so last week starts 24 April.
    expect(normalizeRelativeTime('I met her last week.', '2023-05-07')).toBe(
      'I met her in the week of 24 April 2023 to 30 April 2023.',
    );
    expect(normalizeRelativeTime('Since last year I paint.', friday)).toBe('Since 2022 I paint.');
  });

  it('leaves ambiguous and approximate expressions verbatim', () => {
    const sentence = 'Last weekend was fun; I saw her a few weeks ago and recently we talked last year\'s plans.';
    expect(normalizeRelativeTime(sentence.replace("last year's plans", 'the plans'), AT)).toBe(
      'Last weekend was fun; I saw her a few weeks ago and recently we talked the plans.',
    );
    expect(normalizeRelativeTime('I painted this yesterday\'s sunset.', AT)).toBe(
      'I painted this yesterday\'s sunset.',
    );
  });

  it('is idempotent and leaves text without relative words untouched', () => {
    const once = normalizeRelativeTime('I went to a support group yesterday.', AT);
    expect(normalizeRelativeTime(once, AT)).toBe(once);
    expect(normalizeRelativeTime('I studied adoption agencies.', AT)).toBe('I studied adoption agencies.');
  });

  it('accepts the LongMemEval timestamp shape too', () => {
    expect(
      normalizeRelativeTime('I finished it yesterday.', '2022/03/09 (Wed) 04:12'),
    ).toBe('I finished it on 8 March 2022.');
  });
});

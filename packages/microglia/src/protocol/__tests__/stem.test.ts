import { describe, expect, it } from 'vitest';
import { stemToken } from '../index.js';

describe('stemToken', () => {
  it('stems inflections to one root', () => {
    expect(stemToken('researching')).toBe('research');
    expect(stemToken('research')).toBe('research');
    expect(stemToken('studies')).toBe('studi');
    expect(stemToken('studied')).toBe('studi');
  });

  it('keeps NLTK irregulars, short words and case folding', () => {
    expect(stemToken('skies')).toBe('sky');
    expect(stemToken('news')).toBe('news');
    expect(stemToken('a')).toBe('a');
    expect(stemToken('as')).toBe('as');
    expect(stemToken('Running')).toBe('run');
  });

  it('is idempotent on a stem that is already one', () => {
    const once = stemToken('relational');
    expect(once).toBe('relat');
    expect(stemToken(once)).toBe(once);
  });
});

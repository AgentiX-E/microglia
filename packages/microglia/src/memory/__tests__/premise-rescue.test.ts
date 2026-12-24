import { describe, expect, it } from 'vitest';
import {
  PREMISE_RESCUE_EVIDENCE_LIMITS,
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  parsePremiseRescueLabel,
  premiseAttributionFlag,
  premiseRescueNamedSpeakers,
  premiseRescueOutcome,
  premiseRescueReleasesAbstention,
  selectPremiseCheckEvidence,
  selectPremiseRescueEvidence,
  type PremiseRescueEvidenceTurn,
} from '../premise-rescue.js';

const SPEAKERS = ['Caroline', 'Melanie'] as const;

describe('memory premise-rescue policy', () => {
  it('declares the measured evidence limits', () => {
    expect(PREMISE_RESCUE_EVIDENCE_LIMITS).toEqual({ maxTurns: 2, maxTurnChars: 400 });
  });

  it('finds named participants at word boundaries and escapes regex characters', () => {
    expect(premiseRescueNamedSpeakers('What did Caroline say about her race?', SPEAKERS)).toEqual([
      'Caroline',
    ]);
    expect(premiseRescueNamedSpeakers('Caroline and Melanie went out', SPEAKERS)).toEqual([
      'Caroline',
      'Melanie',
    ]);
    expect(premiseRescueNamedSpeakers('Who went out?', SPEAKERS)).toEqual([]);
    expect(premiseRescueNamedSpeakers('What did Dr. A.B say?', ['Dr. A.B', 'Melanie'])).toEqual([
      'Dr. A.B',
    ]);
    expect(premiseRescueNamedSpeakers('What did DrX AYB say?', ['Dr. A.B'])).toEqual([]);
  });

  it('selects only named-participant turns with overlap, ranked, tied by order, and truncated', () => {
    const turns: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Melanie', text: 'Caroline charity race training was hard' },
      { speaker: 'Caroline', text: 'I ran a charity race last year' },
      { speaker: 'Caroline', text: 'Unrelated note about weather' },
      { speaker: 'Caroline', text: 'caroline ran the charity race and raised money for charity' },
      { speaker: 'Caroline', text: 'the charity race finished slowly with a long walk' },
    ];
    const question = 'What did Caroline realize after her charity race?';
    const selected = selectPremiseRescueEvidence(turns, question, SPEAKERS);
    expect(selected).toEqual([
      expect.objectContaining({ speaker: 'Caroline' }),
      expect.objectContaining({ speaker: 'Caroline' }),
    ]);
    expect(selected).toHaveLength(2);
    expect(selected[0]!.text).toContain('charity race');
  });

  it('returns no turns when no participant is named and honors custom limits', () => {
    const turns: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Caroline', text: 'charity race' },
      { speaker: 'Caroline', text: 'charity race again' },
      { speaker: 'Caroline', text: 'charity race third' },
    ];
    expect(selectPremiseRescueEvidence(turns, 'What happened?', SPEAKERS)).toEqual([]);
    const selected = selectPremiseRescueEvidence(turns, 'What did Caroline do about the charity race?', SPEAKERS, {
      maxTurns: 1,
      maxTurnChars: 5,
    });
    expect(selected).toEqual([{ speaker: 'Caroline', text: 'chari' }]);
    expect(selectPremiseRescueEvidence(turns, 'What did Caroline do about the charity race?', SPEAKERS, { maxTurns: 0, maxTurnChars: 5 })).toEqual([]);
  });

  it('drops speaker-name stems from the question terms', () => {
    const turns: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Caroline', text: 'the weather was sunny' },
    ];
    // The only shared stem is the speaker's own name, so the turn is not eligible.
    expect(selectPremiseRescueEvidence(turns, 'What does Caroline think?', SPEAKERS)).toEqual([]);
  });

  it('builds the exact prompt for named and unnamed questions with and without evidence', () => {
    const named = buildPremiseRescuePrompt(
      'What did Caroline do?',
      [{ speaker: 'Caroline', text: 'she ran' }],
      SPEAKERS,
    );
    expect(named).toContain('spoken by Caroline address a question that names Caroline');
    expect(named).toContain('1. Caroline: she ran');
    expect(named).toContain('Reply with one word only: SUPPORTED or UNSUPPORTED.');

    const empty = buildPremiseRescuePrompt('What happened?', [], SPEAKERS);
    expect(empty).toContain('spoken by the participant named in the question address a question that names the participant named in the question');
    expect(empty).toContain('(no turn spoken by the named participant shares a content word with the question)');
  });

  it('parses leading letters only and releases an abstention only on SUPPORTED', () => {
    expect(parsePremiseRescueLabel('SUPPORTED')).toBe('supported');
    expect(parsePremiseRescueLabel('**supported**.')).toBe('supported');
    expect(parsePremiseRescueLabel('UNSUPPORTED')).toBe('unsupported');
    expect(parsePremiseRescueLabel('  unsupported because missing')).toBe('unsupported');
    expect(parsePremiseRescueLabel('I think supported')).toBe('unparsed');
    expect(parsePremiseRescueLabel('')).toBe('unparsed');
    expect(premiseRescueReleasesAbstention('supported')).toBe(true);
    expect(premiseRescueReleasesAbstention('unsupported')).toBe(false);
    expect(premiseRescueReleasesAbstention('unparsed')).toBe(false);
  });

  it('flags an attribution mismatch only when exactly one speaker is named and another speaker best overlaps', () => {
    const turns: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Melanie', text: 'I ran the charity race last year' },
      { speaker: 'Caroline', text: 'I attended a charity meeting' },
    ];
    expect(premiseAttributionFlag(turns, 'What did Caroline realize about her charity race?', SPEAKERS)).toBe(true);
    // Two named speakers is not the one-speaker mismatch rule.
    expect(premiseAttributionFlag(turns, 'What did Caroline and Melanie say about the charity race?', SPEAKERS)).toBe(false);
    // No named speaker.
    expect(premiseAttributionFlag(turns, 'What happened at the charity race?', SPEAKERS)).toBe(false);
    // The named speaker's own turn has the top overlap.
    expect(premiseAttributionFlag(turns, 'What did Melanie say about the charity race?', SPEAKERS)).toBe(false);
    // No overlapping turn at all.
    expect(premiseAttributionFlag(turns, 'What did Caroline cook?', SPEAKERS)).toBe(false);
    // Ties keep the first turn in document order.
    const tied: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Caroline', text: 'charity race' },
      { speaker: 'Melanie', text: 'charity race' },
    ];
    expect(premiseAttributionFlag(tied, 'What did Caroline say about the charity race?', SPEAKERS)).toBe(false);
  });

  it('selects premise-check evidence across speakers, ranked and truncated, with an empty-evidence prompt', () => {
    const turns: PremiseRescueEvidenceTurn[] = [
      { speaker: 'Melanie', text: 'unrelated' },
      { speaker: 'Caroline', text: 'I ran the charity race and trained for the charity race' },
      { speaker: 'Melanie', text: 'the charity run was long' },
    ];
    const question = 'What did Caroline say about the charity race?';
    const selected = selectPremiseCheckEvidence(turns, question, SPEAKERS, { maxTurns: 2, maxTurnChars: 12 });
    expect(selected).toEqual([
      { speaker: 'Caroline', text: 'I ran the ch' },
      { speaker: 'Melanie', text: 'the charity ' },
    ]);
    expect(selectPremiseCheckEvidence([], question, SPEAKERS)).toEqual([]);
    expect(selectPremiseCheckEvidence([{ speaker: 'Caroline', text: 'weather only' }], question, SPEAKERS)).toEqual([]);
    // The name stem cannot make an otherwise unrelated turn relevant.
    expect(
      selectPremiseCheckEvidence([{ speaker: 'Caroline', text: 'Caroline is my name' }], 'What did Caroline say?', SPEAKERS),
    ).toEqual([]);

    const named = buildPremiseCheckPrompt(question, selected);
    expect(named).toContain('1. Caroline: I ran the ch');
    expect(named).toContain('Question: What did Caroline say about the charity race?');
    expect(named).toContain('Reply with one word only: SUPPORTED or UNSUPPORTED.');
    const empty = buildPremiseCheckPrompt(question, []);
    expect(empty).toContain('(no remembered turn shares a content word with the question)');
  });

  it('maps the gate and the two labels to the staged outcome', () => {
    expect(premiseRescueOutcome(false)).toBe('outside');
    expect(premiseRescueOutcome(false, 'unsupported', 'supported')).toBe('outside');
    expect(premiseRescueOutcome(true)).toBe('outside');
    expect(premiseRescueOutcome(true, 'supported')).toBe('outside');
    expect(premiseRescueOutcome(true, 'unparsed')).toBe('outside');
    expect(premiseRescueOutcome(true, 'unsupported')).toBe('abstained');
    expect(premiseRescueOutcome(true, 'unsupported', 'unparsed')).toBe('abstained');
    expect(premiseRescueOutcome(true, 'unsupported', 'supported')).toBe('released');
  });
});

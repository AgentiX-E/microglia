import { describe, expect, it } from 'vitest';
import {
  PREMISE_RESCUE_EVIDENCE_LIMITS,
  buildPremiseRescuePrompt,
  parsePremiseRescueLabel,
  premiseRescueNamedSpeakers,
  premiseRescueReleasesAbstention,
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
});

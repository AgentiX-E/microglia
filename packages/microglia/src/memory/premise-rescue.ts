/**
 * Product-side premise-rescue read policy for remembered conversation evidence.
 *
 * ## Why this lives in the memory package
 *
 * R404 measured that a second one-word premise check recovers 161 answers on the LoCoMo split by
 * reading only the turns spoken by the participant a question names. The selection rule, the check
 * prompt, the label parser and the release decision were first written in the evaluation module.
 * Keeping them there would leave the shipped surface without the measured policy, so every host
 * would re-implement it and drift from the record. This module owns the pure, model-free half in the
 * portable memory layer:
 *
 *   - `premiseRescueNamedSpeakers` finds the participant names a question mentions;
 *   - `selectPremiseRescueEvidence` ranks that participant's turns by shared question stems and
 *     truncates them to the measured limits;
 *   - `buildPremiseRescuePrompt` renders the exact binary check prompt;
 *   - `parsePremiseRescueLabel` parses `SUPPORTED` / `UNSUPPORTED` leading letters only;
 *   - `premiseRescueReleasesAbstention` turns the label into the release decision.
 *
 * ## Boundary
 *
 * No model, embedding, network or storage call is made here. A host supplies the conversation turns
 * it already retrieved, asks its own model with the returned prompt, and uses the parsed label to
 * decide whether to keep an abstention. The policy is intentionally narrow: the question must name
 * a participant, only turns that participant spoke and that share at least one question stem are
 * eligible, and an unparsed or unsupported reply keeps the abstention.
 */
import { contentWords } from './polarity-read.js';
import { stemToken } from '../protocol/index.js';

export type PremiseRescueEvidenceTurn = {
  readonly speaker: string;
  readonly text: string;
};

export type PremiseRescueEvidenceLimits = {
  readonly maxTurns: number;
  readonly maxTurnChars: number;
};

/** The limits R404 measured: at most two turns, each truncated to 400 characters. */
export const PREMISE_RESCUE_EVIDENCE_LIMITS: PremiseRescueEvidenceLimits = {
  maxTurns: 2,
  maxTurnChars: 400,
};

export type PremiseRescueLabel = 'supported' | 'unsupported' | 'unparsed';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The participant names a question mentions at a case-insensitive word boundary. */
export function premiseRescueNamedSpeakers(
  question: string,
  speakers: readonly string[],
): readonly string[] {
  return speakers.filter((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(question));
}

/**
 * The turns a rescue read sees: turns spoken by a participant the question names whose text shares
 * at least one stemmed content word with the question, ranked by shared stem count with document
 * order for ties, truncated to `limits.maxTurnChars`. Participant name stems are removed from the
 * question terms so a name mentioned in the question cannot by itself make a turn relevant.
 */
export function selectPremiseRescueEvidence(
  turns: readonly PremiseRescueEvidenceTurn[],
  question: string,
  speakers: readonly string[],
  limits: PremiseRescueEvidenceLimits = PREMISE_RESCUE_EVIDENCE_LIMITS,
): readonly PremiseRescueEvidenceTurn[] {
  const named = premiseRescueNamedSpeakers(question, speakers);
  if (named.length === 0) return [];
  const namedLower = new Set(named.map((name) => name.toLowerCase()));
  const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
  const questionTerms = new Set(
    [...new Set(contentWords(question).map((word) => stemToken(word)))].filter(
      (term) => !speakerStems.has(term),
    ),
  );
  const scored = turns.map((turn, index) => {
    const turnTerms = new Set(contentWords(turn.text).map((word) => stemToken(word)));
    let overlap = 0;
    for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
    return { turn, index, overlap, named: namedLower.has(turn.speaker.toLowerCase()) };
  });
  return scored
    .filter((entry) => entry.named && entry.overlap > 0)
    .sort((left, right) => right.overlap - left.overlap || left.index - right.index)
    .slice(0, limits.maxTurns)
    .map((entry) => ({
      speaker: entry.turn.speaker,
      text:
        entry.turn.text.length > limits.maxTurnChars
          ? entry.turn.text.slice(0, limits.maxTurnChars)
          : entry.turn.text,
    }));
}

/** The exact rescue prompt sent to the model. */
export function buildPremiseRescuePrompt(
  question: string,
  evidence: readonly PremiseRescueEvidenceTurn[],
  speakers: readonly string[],
): string {
  const named = premiseRescueNamedSpeakers(question, speakers);
  const names = named.length === 0 ? 'the participant named in the question' : named.join(' and ');
  const lines = [
    `You check whether remembered conversation turns spoken by ${names} address a question that names ${names}.`,
    `Turns spoken by ${names}:`,
    ...(evidence.length === 0
      ? ['(no turn spoken by the named participant shares a content word with the question)']
      : evidence.map((turn, index) => `${String(index + 1)}. ${turn.speaker}: ${turn.text}`)),
    `Question: ${question}`,
    `Answer SUPPORTED if any of these turns mentions or addresses what the question asks about, even indirectly. Answer UNSUPPORTED if they do not.`,
    'Reply with one word only: SUPPORTED or UNSUPPORTED.',
  ];
  return lines.join('\n');
}

/**
 * Parse the one-word verdict. `UNSUPPORTED` is tested before `SUPPORTED` because it contains it;
 * only leading letters are inspected so markdown emphasis or a trailing period does not decide the
 * label, while a sentence that begins with another word stays unparsed.
 */
export function parsePremiseRescueLabel(reply: string): PremiseRescueLabel {
  const leading = reply.replace(/^[^A-Za-z]+/, '');
  if (/^UNSUPPORTED\b/i.test(leading)) return 'unsupported';
  if (/^SUPPORTED\b/i.test(leading)) return 'supported';
  return 'unparsed';
}

/** A rescue check releases a parent abstention only when it parsed as SUPPORTED. */
export function premiseRescueReleasesAbstention(label: PremiseRescueLabel): boolean {
  return label === 'supported';
}

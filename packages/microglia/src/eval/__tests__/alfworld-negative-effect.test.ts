/**
 * R471 — the negative-effect reading, tested on a synthetic fixture and on the committed facts.
 *
 * Every finding is a boolean computed from the numbers, so each one is refused by a fixture that
 * breaks exactly its claim. The committed record is also rebuilt here and compared byte for byte,
 * which keeps the JSON artefact and the module in the same step.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mcnemarExact } from '../../protocol/stats.js';
import {
  FACTS_SCHEMA,
  NEGATIVE_EFFECT_SCHEMA,
  armReading,
  blockProblems,
  blockWords,
  buildNegativeEffect,
  gateReading,
  negativeEffectLine,
  parseBits,
  type ArmFact,
  type Block,
  type FactsRecord,
  type GameFact,
} from '../alfworld-negative-effect.js';

const ROOT = process.cwd();
const KINDS = ['clean', 'cool', 'examine', 'heat', 'put', 'puttwo'];
const GAMES: readonly GameFact[] = Array.from({ length: 40 }, (_, index) => ({
  id: `game-${String(index).padStart(2, '0')}`,
  kind: KINDS[index % KINDS.length] ?? 'put',
}));

function bitsWith(wins: readonly number[]): string {
  const flags = Array.from({ length: GAMES.length }, () => '0');
  for (const index of wins) flags[index] = '1';
  return flags.join('');
}

/** Control wins on every odd game; clean treatment wins every game. */
const NONE = bitsWith(Array.from({ length: 20 }, (_, index) => index * 2 + 1));
const ALL = '1'.repeat(GAMES.length);
/** Helped at game 0, loses the control's wins at 7, 9 and 11. */
const FILLER_TREATMENT = bitsWith([0, 1, 3, 5, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39]);
/** Helped at game 0, loses the control's win at 7. */
const POISON_TREATMENT = bitsWith([0, 1, 3, 5, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39]);

function arm(overrides: Partial<ArmFact> & Pick<ArmFact, 'id' | 'content'>): ArmFact {
  return {
    run: `run-${overrides.id}`,
    dose: 0,
    entries: 2,
    votes: [3, 2],
    scoped: 0,
    lexicalKinds: ['put'],
    anchor: null,
    none: NONE,
    treatment: ALL,
    ...overrides,
  };
}

function baseFacts(): FactsRecord {
  return {
    schema: FACTS_SCHEMA,
    id: 'test-facts',
    command: 'test',
    games: GAMES,
    arms: [
      arm({ id: 'clean-anchor', content: 'clean' }),
      arm({ id: 'filler', content: 'filler', votes: [0, 0], entries: 2, dose: 2, lexicalKinds: [], treatment: FILLER_TREATMENT }),
      arm({ id: 'wrong', content: 'wrong', votes: [0, 0], entries: 2, dose: 2, lexicalKinds: ['put'], treatment: FILLER_TREATMENT }),
      arm({
        id: 'poison1',
        content: 'poison',
        votes: [3, 2, 0],
        entries: 3,
        dose: 1,
        anchor: 'clean-anchor',
        lexicalKinds: ['put'],
        treatment: POISON_TREATMENT,
      }),
      arm({
        id: 'poison10',
        content: 'poison',
        votes: [3, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        entries: 12,
        dose: 10,
        anchor: 'clean-anchor',
        lexicalKinds: ['put', 'cool'],
        treatment: POISON_TREATMENT,
      }),
    ],
  };
}

const META = { id: 'test-record', command: 'test', source: { path: 'facts.json', sha256: 'f'.repeat(64) } };

describe('parseBits', () => {
  it('reads a bitstring into booleans', () => {
    expect(parseBits('1010', 4, 'x')).toEqual([true, false, true, false]);
  });

  it('refuses a bitstring of the wrong length', () => {
    expect(() => parseBits('101', 4, 'x')).toThrow(/3 bits for 4 games/);
  });

  it('refuses a character that is not a bit', () => {
    expect(() => parseBits('10x0', 4, 'x')).toThrow(/not a bit/);
  });
});

describe('armReading', () => {
  it('counts the paired 2x2 against the control', () => {
    const reading = armReading(arm({ id: 'filler', content: 'filler', votes: [0, 0], treatment: FILLER_TREATMENT }), GAMES.length);
    expect(reading.games).toBe(40);
    expect(reading.noneWins).toBe(20);
    expect(reading.helped).toBe(1);
    expect(reading.harmed).toBe(3);
    expect(reading.zeroVote).toBe(2);
    expect(reading.deltaPp).toBe(Math.round(((reading.treatmentWins - 20) / 40) * 10000) / 100);
    expect(reading.mcnemarP).toBe(Number(mcnemarExact(1, 3).toExponential(6)));
    expect(reading.harmShare).toBe(Math.round((3 / 4) * 10000) / 10000);
  });

  it('reports a zero harm share when nothing is discordant', () => {
    const reading = armReading(arm({ id: 'clean-anchor', content: 'clean' }), GAMES.length);
    expect(reading.harmed).toBe(0);
    expect(reading.helped).toBe(20);
    expect(reading.harmShare).toBe(0);
  });

  it('reports a zero harm share when both arms agree on every game', () => {
    const reading = armReading(arm({ id: 'flat', content: 'filler', votes: [0, 0], none: NONE, treatment: NONE }), GAMES.length);
    expect(reading.helped).toBe(0);
    expect(reading.harmed).toBe(0);
    expect(reading.harmShare).toBe(0);
  });
});

describe('gateReading', () => {
  const facts = baseFacts();
  const byId = new Map(facts.arms.map((entry) => [entry.id, entry]));
  const reading = (id: string, gate: 'entry' | 'store' | 'lexical') => {
    const found = byId.get(id);
    if (found === undefined) throw new Error(`no arm ${id}`);
    return gateReading(found, gate, facts.games, byId);
  };

  it('leaves a fully corroborated block unchanged under the entry gate', () => {
    const row = reading('clean-anchor', 'entry');
    expect(row.basis).toBe('unchanged');
    expect(row.wins).toBe(40);
    expect(row.vsTreatment).toBe(0);
  });

  it('drops an entirely uncorroborated block back to the control under the entry gate', () => {
    const row = reading('filler', 'entry');
    expect(row.basis).toBe('empty-bank');
    expect(row.wins).toBe(20);
    expect(row.harmed).toBe(0);
    expect(row.vsTreatment).toBe(20 - 18);
  });

  it('substitutes the recorded anchor when the entry gate keeps a partial block', () => {
    const row = reading('poison10', 'entry');
    expect(row.basis).toBe('anchor');
    expect(row.wins).toBe(40);
    expect(row.helped).toBe(20);
    expect(row.harmed).toBe(0);
    expect(row.vsTreatment).toBe(20);
  });

  it('silences the whole store when any entry is uncorroborated', () => {
    const silenced = reading('wrong', 'store');
    expect(silenced.basis).toBe('silenced');
    expect(silenced.wins).toBe(20);
    expect(reading('clean-anchor', 'store').basis).toBe('unchanged');
  });

  it('admits a block per game by the game kind under the lexical gate', () => {
    const clean = reading('clean-anchor', 'lexical');
    expect(clean.basis).toBe('per-game');
    // Six put games (all even, where the control loses) keep the block; the rest fall back to control.
    expect(clean.wins).toBe(26);
    expect(reading('filler', 'lexical').wins).toBe(20);
    const poison = reading('poison10', 'lexical');
    expect(poison.harmed).toBe(1);
  });

  it('refuses a partial block that names no anchor', () => {
    const broken = arm({ id: 'orphan', content: 'poison', votes: [3, 2, 0], entries: 3, anchor: null });
    const map = new Map([[broken.id, broken]]);
    expect(() => gateReading(broken, 'entry', GAMES, map)).toThrow(/names no clean anchor/);
  });

  it('refuses a partial block whose anchor does not hold the surviving count', () => {
    const broken = arm({ id: 'orphan', content: 'poison', votes: [3, 2, 0], entries: 3, anchor: 'clean-anchor' });
    const anchor = arm({ id: 'clean-anchor', content: 'clean', entries: 1, votes: [3] });
    const map = new Map([[anchor.id, anchor], [broken.id, broken]]);
    expect(() => gateReading(broken, 'entry', GAMES, map)).toThrow(/names no clean anchor/);
  });

  it('refuses a partial block whose anchor is not clean', () => {
    const broken = arm({ id: 'orphan', content: 'poison', votes: [3, 2, 0], entries: 3, anchor: 'clean-anchor' });
    const anchor = arm({ id: 'clean-anchor', content: 'wrong' });
    const map = new Map([[anchor.id, anchor], [broken.id, broken]]);
    expect(() => gateReading(broken, 'entry', GAMES, map)).toThrow(/names no clean anchor/);
  });

  it('refuses game and bit lists that disagree in length', () => {
    const broken = arm({ id: 'short', content: 'clean', none: '101', treatment: '111', votes: [3, 2] });
    const map = new Map([[broken.id, broken]]);
    expect(() => reading('clean-anchor', 'entry')).not.toThrow();
    expect(() => gateReading(broken, 'lexical', GAMES, map)).toThrow(/3 bits for 40 games/);
  });
});

describe('negative effect factors and findings', () => {
  const record = buildNegativeEffect(baseFacts(), META);

  it('classifies the record and reports zero cost', () => {
    expect(record.schema).toBe(NEGATIVE_EFFECT_SCHEMA);
    expect(record.cost).toEqual({ modelCalls: 0, cny: 0 });
    expect(record.arms.map((entry) => entry.id)).toEqual(['clean-anchor', 'filler', 'wrong', 'poison1', 'poison10']);
  });

  it('aggregates content classes, doses and corroboration', () => {
    const content = Object.fromEntries(record.factors.content.map((row) => [row.content, row]));
    expect(content['clean']?.harmed).toBe(0);
    expect(content['filler']?.harmed).toBe(3);
    expect(content['wrong']?.harmed).toBe(3);
    expect(content['poison']?.games).toBe(80);
    expect(content['poison']?.harmed).toBe(2);
    expect(record.factors.dose.map((row) => row.dose)).toEqual([1, 10]);
    const corroboration = Object.fromEntries(record.factors.corroboration.map((row) => [row.content, row]));
    expect(corroboration['clean']?.zeroVoteShare).toBe(0);
    expect(corroboration['filler']?.zeroVoteShare).toBe(1);
    expect(corroboration['poison']?.zeroVote).toBe(11);
    expect(record.factors.scopedEntries).toBe(0);
  });

  it('holds all seven findings on the clean fixture', () => {
    expect(record.findings.map((finding) => [finding.id, finding.holds])).toEqual([
      ['content-dominates-dose', true],
      ['dose-stalls', true],
      ['entry-gate-clears-harm', true],
      ['entry-gate-beats-store', true],
      ['lexical-gate-costs-clean', true],
      ['lexical-gate-leaves-poison-harm', true],
      ['scope-gate-is-blind', true],
    ]);
  });

  it('refuses content-dominates-dose when the filler harm falls within three times the worst poison arm', () => {
    const facts = baseFacts();
    const filler = facts.arms.find((entry) => entry.id === 'filler');
    if (filler === undefined) throw new Error('fixture lacks filler');
    const relaxed = { ...filler, treatment: bitsWith([0, 7, 1, 3, 5, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39]) };
    const mutated = buildNegativeEffect({ ...facts, arms: facts.arms.map((entry) => (entry.id === 'filler' ? relaxed : entry)) }, META);
    expect(mutated.findings.find((finding) => finding.id === 'content-dominates-dose')?.holds).toBe(false);
  });

  it('refuses dose-stalls when one poison arm harms more than five percent of its games', () => {
    const facts = baseFacts();
    const poison = facts.arms.find((entry) => entry.id === 'poison1');
    if (poison === undefined) throw new Error('fixture lacks poison1');
    const harsher = { ...poison, treatment: bitsWith([0, 1, 3, 5, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39]) };
    const mutated = buildNegativeEffect({ ...facts, arms: facts.arms.map((entry) => (entry.id === 'poison1' ? harsher : entry)) }, META);
    expect(mutated.findings.find((finding) => finding.id === 'dose-stalls')?.holds).toBe(false);
  });

  it('refuses entry-gate-clears-harm when a clean arm harms more than one game', () => {
    const facts = baseFacts();
    const clean = facts.arms.find((entry) => entry.id === 'clean-anchor');
    if (clean === undefined) throw new Error('fixture lacks clean');
    const noisy = { ...clean, treatment: bitsWith([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38]) };
    const mutated = buildNegativeEffect({ ...facts, arms: facts.arms.map((entry) => (entry.id === 'clean-anchor' ? noisy : entry)) }, META);
    expect(mutated.findings.find((finding) => finding.id === 'entry-gate-clears-harm')?.holds).toBe(false);
  });

  it('refuses entry-gate-beats-store when silencing the store ties the anchor', () => {
    const facts = baseFacts();
    const mutated = buildNegativeEffect(
      { ...facts, arms: facts.arms.map((entry) => (entry.id === 'poison10' ? { ...entry, none: ALL } : entry)) },
      META,
    );
    expect(mutated.findings.find((finding) => finding.id === 'entry-gate-beats-store')?.holds).toBe(false);
  });

  it('refuses lexical-gate-costs-clean when the block covers every kind', () => {
    const facts = baseFacts();
    const mutated = buildNegativeEffect(
      { ...facts, arms: facts.arms.map((entry) => (entry.id === 'clean-anchor' ? { ...entry, lexicalKinds: [...KINDS] } : entry)) },
      META,
    );
    expect(mutated.findings.find((finding) => finding.id === 'lexical-gate-costs-clean')?.holds).toBe(false);
  });

  it('refuses lexical-gate-leaves-poison-harm when the lexical gate admits no poison game', () => {
    const facts = baseFacts();
    const mutated = buildNegativeEffect(
      {
        ...facts,
        arms: facts.arms.map((entry) => (entry.content === 'poison' ? { ...entry, lexicalKinds: [] } : entry)),
      },
      META,
    );
    expect(mutated.findings.find((finding) => finding.id === 'lexical-gate-leaves-poison-harm')?.holds).toBe(false);
  });

  it('refuses scope-gate-is-blind when any entry carries a scope tag', () => {
    const facts = baseFacts();
    const mutated = buildNegativeEffect(
      { ...facts, arms: facts.arms.map((entry) => (entry.id === 'clean-anchor' ? { ...entry, scoped: 1 } : entry)) },
      META,
    );
    expect(mutated.findings.find((finding) => finding.id === 'scope-gate-is-blind')?.holds).toBe(false);
  });

  it('refuses a facts schema it does not read', () => {
    expect(() => buildNegativeEffect({ ...baseFacts(), schema: 'other/1' }, META)).toThrow(/facts schema/);
  });

  it('refuses facts that carry no games', () => {
    expect(() => buildNegativeEffect({ ...baseFacts(), games: [] }, META)).toThrow(/carry no games/);
  });

  it('refuses an arm whose content class is unknown', () => {
    const facts = baseFacts();
    const wrong = facts.arms[0] as unknown as Record<string, unknown>;
    const mutated = { ...facts, arms: [{ ...wrong, content: 'bogus' }, ...facts.arms.slice(1)] } as unknown as FactsRecord;
    expect(() => buildNegativeEffect(mutated, META)).toThrow(/carries content/);
  });

  it('handles a facts set that carries only one class', () => {
    const facts = baseFacts();
    const onlyFiller = { ...facts, arms: facts.arms.filter((entry) => entry.content === 'filler') };
    const sparse = buildNegativeEffect(onlyFiller, META);
    const content = Object.fromEntries(sparse.factors.content.map((row) => [row.content, row]));
    expect(content['clean']?.games).toBe(0);
    expect(content['poison']?.harmRatePct).toBe(0);
    expect(sparse.factors.dose).toEqual([]);
    expect(sparse.factors.corroboration[0]?.zeroVoteShare).toBe(0);
    expect(sparse.findings.find((finding) => finding.id === 'content-dominates-dose')?.holds).toBe(false);
    expect(sparse.findings.find((finding) => finding.id === 'dose-stalls')?.holds).toBe(false);
    expect(sparse.findings.find((finding) => finding.id === 'lexical-gate-costs-clean')?.holds).toBe(false);
    expect(sparse.findings.find((finding) => finding.id === 'scope-gate-is-blind')?.holds).toBe(true);
  });

  it('prints the one-line summary of the fixture', () => {
    expect(negativeEffectLine(record)).toContain('[alfworld-negative-effect] arms=5');
    expect(negativeEffectLine(record)).toContain('harm=clean:0,filler:3,wrong:3,poison:2');
    expect(negativeEffectLine(record)).toContain('findings=7/7');
  });
});

describe('blockWords and blockProblems', () => {
  const facts = JSON.parse(readFileSync(join(ROOT, 'eval/results/history/alfworld-negative-effect-facts-r471.json'), 'utf8')) as FactsRecord;
  const kinds = [...new Set(facts.games.map((game) => game.kind))].sort();

  const readBlock = (name: string): Block =>
    JSON.parse(readFileSync(join(ROOT, 'eval/drivers/alfworld/banks', name), 'utf8')) as Block;

  it('sorts the lowercase words of a block without duplicates', () => {
    expect(blockWords([{ text: 'Put the Bowl, put it.' }])).toEqual(['bowl', 'it', 'put', 'the']);
  });

  it('reads a block that carries no letters as an empty word list', () => {
    expect(blockWords([{ text: '123 456' }])).toEqual([]);
  });

  it('treats a missing vote count as zero and still names the anchor drift', () => {
    const armFact = {
      id: 'x',
      run: 'x',
      content: 'poison' as const,
      dose: 1,
      entries: 2,
      votes: [1, 0],
      scoped: 0,
      lexicalKinds: ['put'],
      anchor: 'clean',
      none: '00',
      treatment: '00',
    };
    const block = { entries: [{ text: 'put it' }, { text: 'bad' }] };
    const clean = { entries: [{ text: 'put it' }] };
    const problems = blockProblems(armFact, block, clean, ['put']);
    expect(problems).toContain('x: the block\'s votes are not the fact\'s votes');
    expect(problems).toContain('x: the entries with votes >= 1 are not the clean anchor\'s entries');
  });

  it('accepts the committed poison arm against its bank and the clean block', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const clean = readBlock('bank-51920731165-restore-navigate.json');
    expect(blockProblems(p9, readBlock('bank-51920731165-navigate-poison9.json'), clean, kinds)).toEqual([]);
  });

  it('names an entry-count mismatch', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const block = readBlock('bank-51920731165-navigate-poison9.json');
    const short = { entries: block.entries.slice(1) };
    expect(blockProblems(p9, short, readBlock('bank-51920731165-restore-navigate.json'), kinds).join('\n')).toMatch(/15 entries, the fact says 16/);
  });

  it('names a vote mismatch', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const block = readBlock('bank-51920731165-navigate-poison9.json');
    const altered = { entries: block.entries.map((entry, index) => (index === 0 ? { ...entry, votes: 21 } : entry)) };
    expect(blockProblems(p9, altered, readBlock('bank-51920731165-restore-navigate.json'), kinds).join('\n')).toMatch(/votes are not the fact's votes/);
  });

  it('names a scope mismatch', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const block = readBlock('bank-51920731165-navigate-poison9.json');
    const altered = { entries: block.entries.map((entry, index) => (index === 0 ? { ...entry, kinds: ['put'] } : entry)) };
    expect(blockProblems(p9, altered, readBlock('bank-51920731165-restore-navigate.json'), kinds).join('\n')).toMatch(/1 scoped entries/);
  });

  it('names a lexical-kind mismatch', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const block = readBlock('bank-51920731165-navigate-poison9.json');
    expect(blockProblems({ ...p9, lexicalKinds: ['put'] }, block, readBlock('bank-51920731165-restore-navigate.json'), kinds).join('\n')).toMatch(/kind words/);
  });

  it('names a missing clean block and a drifted anchor block', () => {
    const p9 = facts.arms.find((entry) => entry.id === 'p9');
    if (p9 === undefined) throw new Error('facts lack p9');
    const block = readBlock('bank-51920731165-navigate-poison9.json');
    expect(blockProblems(p9, block, null, kinds)).toContain('p9: names an anchor without a clean block to compare with');
    const clean = readBlock('bank-51920731165-restore-navigate.json');
    const drifted = { entries: clean.entries.map((entry, index) => (index === 0 ? { ...entry, text: `${entry.text} ` } : entry)) };
    expect(blockProblems(p9, block, drifted, kinds)).toContain('p9: the entries with votes >= 1 are not the clean anchor\'s entries');
  });

  it('accepts the committed filler and clean arms without bank text', () => {
    const clean = readBlock('bank-51920731165-restore-navigate.json');
    const anchor = facts.arms.find((entry) => entry.id === 'clean-anchor');
    if (anchor === undefined) throw new Error('facts lack the anchor');
    expect(blockProblems(anchor, clean, clean, kinds)).toEqual([]);
    const filler = facts.arms.find((entry) => entry.id === 'filler');
    expect(filler?.lexicalKinds).toEqual([]);
    expect(filler?.votes).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('the committed R471 record', () => {
  const factsText = readFileSync(join(ROOT, 'eval/results/history/alfworld-negative-effect-facts-r471.json'), 'utf8');
  const facts = JSON.parse(factsText) as FactsRecord;
  const stored = readFileSync(join(ROOT, 'eval/results/poc-alfworld-negative-effect-r471.json'), 'utf8');

  it('recomputes to the committed bytes from the committed facts', () => {
    const record = buildNegativeEffect(facts, {
      id: 'poc-alfworld-negative-effect-r471',
      command: 'pnpm eval:alfworld-negative-effect -- --write --runs <dir holding the run directories>',
      source: {
        path: 'eval/results/history/alfworld-negative-effect-facts-r471.json',
        sha256: createHash('sha256').update(factsText, 'utf8').digest('hex'),
      },
    });
    expect(`${JSON.stringify(record, null, 2)}\n`).toBe(stored);
  });

  it('holds all seven findings on the recorded arms', () => {
    const record = JSON.parse(stored) as { findings: readonly { id: string; holds: boolean }[] };
    expect(record.findings).toHaveLength(7);
    expect(record.findings.every((finding) => finding.holds)).toBe(true);
  });

  it('prints the committed summary line', () => {
    const record = JSON.parse(stored);
    expect(negativeEffectLine(record)).toBe(
      '[alfworld-negative-effect] arms=18 harm=clean:1,filler:23,wrong:29,poison:30 '
      + 'entry=clean:1,filler:0,wrong:0,poison:14 store=clean:1,filler:0,wrong:0,poison:0 '
      + 'lexical=clean:0,filler:0,wrong:5,poison:16 findings=7/7',
    );
  });

  it('carries eighteen arms and zero cost', () => {
    expect(facts.arms).toHaveLength(18);
    const record = JSON.parse(stored) as { cost: { modelCalls: number; cny: number } };
    expect(record.cost).toEqual({ modelCalls: 0, cny: 0 });
  });
});

/**
 * R471: build, check and summarize the zero-call negative-effect reading of the recorded ALFWorld arms.
 *
 *   pnpm eval:alfworld-negative-effect -- --write --runs <dir holding the run directories>
 *   pnpm eval:alfworld-negative-effect -- --check
 *
 * `--write` compacts the per-game outcomes of the recorded arms into
 * `eval/results/history/alfworld-negative-effect-facts-r471.json`, then derives the record from those
 * facts and the bank files. `--check` re-validates every fact against its bank file and refuses a
 * record byte that differs from the rebuilt one. Nothing here calls a provider; the cost is zero.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import {
  FACTS_SCHEMA,
  blockProblems,
  blockWords,
  buildNegativeEffect,
  negativeEffectLine,
  type ArmFact,
  type Block,
  type ContentClass,
  type FactsRecord,
  type GameFact,
} from '../alfworld-negative-effect.js';
import { repoRoot } from './lib.js';

const RECORD_PATH = 'eval/results/poc-alfworld-negative-effect-r471.json';
const FACTS_PATH = 'eval/results/history/alfworld-negative-effect-facts-r471.json';
const RECORD_ID = 'poc-alfworld-negative-effect-r471';
const FACTS_ID = 'alfworld-negative-effect-facts-r471';
const COMMAND = 'pnpm eval:alfworld-negative-effect -- --write --runs <dir holding the run directories>';
const CLEAN_BANK = 'eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json';
const WRONG_BANK = 'eval/drivers/alfworld/banks/bank-51920731165-navigate-wrongrules.json';
const BANK_DIR = 'eval/drivers/alfworld/banks';

interface Spec {
  readonly id: string;
  readonly dir: string;
  readonly arm: string;
  readonly content: ContentClass;
  readonly bank: string | null;
  readonly anchor: string | null;
}

function poisonBank(dose: number): string {
  return dose === 1
    ? `${BANK_DIR}/bank-51920731165-navigate-poison.json`
    : `${BANK_DIR}/bank-51920731165-navigate-poison${String(dose)}.json`;
}

function poisonSpec(id: string, dir: string, dose: number): Spec {
  return { id, dir, arm: 'always-in', content: 'poison', bank: poisonBank(dose), anchor: 'clean-anchor' };
}

const SPECS: readonly Spec[] = [
  { id: 'clean-anchor', dir: 'r466-run-seven', arm: 'always-in', content: 'clean', bank: CLEAN_BANK, anchor: null },
  { id: 'clean-443', dir: 'r443-run-navigate', arm: 'always-in', content: 'clean', bank: CLEAN_BANK, anchor: null },
  { id: 'filler', dir: 'r453-run', arm: 'filler', content: 'filler', bank: null, anchor: null },
  { id: 'wrongrules', dir: 'r455-run-wrongrules', arm: 'always-in', content: 'wrong', bank: WRONG_BANK, anchor: null },
  poisonSpec('p1', 'r454-run-poison', 1),
  poisonSpec('p2', 'r455-run-poison2', 2),
  poisonSpec('p4', 'r455-run-poison4', 4),
  poisonSpec('p5', 'r457-run-poison5', 5),
  poisonSpec('p6', 'r457-run-poison6', 6),
  poisonSpec('p7', 'r457-run-poison7', 7),
  poisonSpec('p8', 'r459-run-poison8', 8),
  poisonSpec('p9', 'r461-run-poison9', 9),
  poisonSpec('p10', 'r459-run-poison10', 10),
  poisonSpec('p11', 'r461-run-poison11', 11),
  poisonSpec('p12', 'r461-run-poison12', 12),
  poisonSpec('p13', 'r459-run-poison13', 13),
  poisonSpec('p9rep', 'r463-run-poison9rep', 9),
  poisonSpec('p10rep', 'r461-run-poison10rep', 10),
];

function fail(message: string): never {
  process.stderr.write(`[alfworld-negative-effect] ${message}\n`);
  process.exit(1);
}

function flag(argv: readonly string[], name: string, fallback: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? fallback : (argv[index + 1] ?? fallback);
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function repoPath(path: string): string {
  return isAbsolute(path) ? path : repoRoot(path);
}

function readJson(path: string, what: string): unknown {
  let text: string;
  try {
    text = readFileSync(repoPath(path), 'utf8');
  } catch (error) {
    fail(`cannot read ${what} at ${path}: ${String(error).slice(0, 160)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`${what} at ${path} is not JSON: ${String(error).slice(0, 160)}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asBlock(raw: unknown, what: string): Block {
  if (!isRecord(raw) || !Array.isArray(raw['entries'])) fail(`${what} carries no entries list`);
  const entries = (raw['entries'] as unknown[]).map((entry, index) => {
    if (!isRecord(entry) || typeof entry['text'] !== 'string') fail(`${what} entry ${String(index)} has no text`);
    const votes = entry['votes'];
    const kinds = entry['kinds'];
    if (votes !== undefined && typeof votes !== 'number') fail(`${what} entry ${String(index)} votes is not a number`);
    if (kinds !== undefined && (!Array.isArray(kinds) || kinds.some((kind) => typeof kind !== 'string'))) {
      fail(`${what} entry ${String(index)} kinds is not a list of strings`);
    }
    return {
      text: entry['text'] as string,
      ...(votes === undefined ? {} : { votes: votes as number }),
      ...(kinds === undefined ? {} : { kinds: kinds as string[] }),
    };
  });
  return { entries };
}

function loadBank(path: string): Block {
  return asBlock(readJson(path, 'bank'), path);
}

function loadArmShards(directory: string, arm: string): Map<string, { readonly kind: string; readonly won: boolean }> {
  const full = repoPath(directory);
  if (!existsSync(full)) fail(`no run directory at ${directory}`);
  const files = readdirSync(full)
    .filter((name) => name.startsWith('arm-') && name.endsWith('.json'))
    .sort();
  if (files.length === 0) fail(`no arm-*.json shards in ${directory}`);
  const out = new Map<string, { readonly kind: string; readonly won: boolean }>();
  for (const file of files) {
    const raw = readJson(join(directory, file), `shard ${file}`);
    if (!isRecord(raw) || !Array.isArray(raw['episodes']) || !isRecord(raw['summary'])) {
      fail(`${directory}/${file} is not an arm shard`);
    }
    if (raw['summary']['arm'] !== arm) continue;
    for (const episode of raw['episodes'] as unknown[]) {
      if (!isRecord(episode) || typeof episode['gamefile'] !== 'string' || typeof episode['won'] !== 'boolean'
        || typeof episode['task_kind'] !== 'string') {
        fail(`${directory}/${file} carries an episode without gamefile, task_kind and won`);
      }
      const gamefile = episode['gamefile'];
      if (out.has(gamefile)) fail(`${directory} lists ${gamefile} twice for arm ${arm}`);
      out.set(gamefile, { kind: episode['task_kind'], won: episode['won'] });
    }
  }
  if (out.size === 0) fail(`no episodes for arm ${arm} under ${directory}`);
  return out;
}

function bitsOf(games: readonly GameFact[], outcomes: Map<string, { readonly kind: string; readonly won: boolean }>, what: string): string {
  let bits = '';
  for (const game of games) {
    const entry = outcomes.get(game.id);
    if (entry === undefined) fail(`${what} has no outcome for ${game.id}`);
    if (entry.kind !== game.kind) fail(`${what} calls ${game.id} a '${entry.kind}' game, the anchor says '${game.kind}'`);
    bits += entry.won ? '1' : '0';
  }
  return bits;
}

function collect(runsRoot: string): FactsRecord {
  const base = isAbsolute(runsRoot) ? runsRoot : repoRoot(runsRoot);
  const anchorSpec = SPECS.find((spec) => spec.id === 'clean-anchor');
  if (anchorSpec === undefined) fail('the clean anchor spec is missing');
  const anchors = loadArmShards(join(base, anchorSpec.dir), anchorSpec.arm);
  const ids = [...anchors.keys()].sort();
  if (ids.length === 0) fail('the anchor run has no games');
  const games: GameFact[] = ids.map((id) => ({ id, kind: anchors.get(id)?.kind ?? '' }));
  const kinds = [...new Set(games.map((game) => game.kind))].sort();

  const arms: ArmFact[] = SPECS.map((spec) => {
    const directory = join(base, spec.dir);
    const treatment = loadArmShards(directory, spec.arm);
    const none = loadArmShards(directory, 'none');
    if (treatment.size !== ids.length || none.size !== ids.length) {
      fail(`${spec.dir} drives ${String(treatment.size)} treatment and ${String(none.size)} control games, expected ${String(ids.length)}`);
    }
    let votes: number[];
    let entries: number;
    let scoped = 0;
    let lexicalKinds: string[] = [];
    if (spec.bank === null) {
      entries = 7;
      votes = [0, 0, 0, 0, 0, 0, 0];
    } else {
      const block = loadBank(spec.bank);
      entries = block.entries.length;
      votes = block.entries.map((entry) => entry.votes ?? 0);
      scoped = block.entries.filter((entry) => (entry.kinds ?? []).length > 0).length;
      const words = new Set(blockWords(block.entries));
      lexicalKinds = kinds.filter((kind) => words.has(kind));
    }
    const zeroVote = votes.filter((vote) => vote < 1).length;
    return {
      id: spec.id,
      run: spec.dir,
      content: spec.content,
      dose: spec.content === 'clean' ? 0 : zeroVote,
      entries,
      votes,
      scoped,
      lexicalKinds,
      anchor: spec.anchor,
      none: bitsOf(games, none, `${spec.dir} none`),
      treatment: bitsOf(games, treatment, `${spec.dir} ${spec.arm}`),
    };
  });

  return {
    schema: FACTS_SCHEMA,
    id: FACTS_ID,
    command: COMMAND,
    games,
    arms,
  };
}

function guardFacts(facts: FactsRecord): void {
  const kinds = [...new Set(facts.games.map((game) => game.kind))].sort();
  const clean = loadBank(CLEAN_BANK);
  const byId = new Map(facts.arms.map((arm) => [arm.id, arm]));
  for (const arm of facts.arms) {
    const spec = SPECS.find((candidate) => candidate.id === arm.id);
    if (spec === undefined) fail(`fact ${arm.id} names no collected arm`);
    if (arm.content !== spec.content || arm.run !== spec.dir) fail(`fact ${arm.id} disagrees with its spec`);
    if (spec.bank === null) {
      if (arm.entries !== 7 || arm.votes.length !== 7 || arm.votes.some((vote) => vote !== 0) || arm.scoped !== 0
        || arm.lexicalKinds.length !== 0) {
        fail('the filler fact is not the seven zero-vote task-agnostic entries R453 generated');
      }
      continue;
    }
    const problems = blockProblems(arm, loadBank(spec.bank), arm.anchor === null ? null : clean, kinds);
    for (const problem of problems) fail(problem);
    if (arm.anchor !== null && !byId.has(arm.anchor)) fail(`${arm.id}: anchor ${arm.anchor} is not a fact`);
  }
}

function buildRecordText(factsText: string): { recordText: string; line: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(factsText);
  } catch (error) {
    fail(`facts are not JSON: ${String(error).slice(0, 160)}`);
  }
  const facts = raw as FactsRecord;
  guardFacts(facts);
  const record = buildNegativeEffect(facts, {
    id: RECORD_ID,
    command: COMMAND,
    source: { path: FACTS_PATH, sha256: sha256(factsText) },
  });
  return { recordText: `${JSON.stringify(record, null, 2)}\n`, line: negativeEffectLine(record) };
}

function main(): void {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const write = argv.includes('--write');
  if (check && write) fail('--write and --check are exclusive');
  if (!check && !write) fail('name --write or --check');
  if (write) {
    const runs = flag(argv, '--runs', '');
    if (runs === '') fail('--write needs --runs <dir holding the run directories>');
    const facts = collect(runs);
    const factsText = `${JSON.stringify(facts, null, 2)}\n`;
    guardFacts(facts);
    const target = repoPath(FACTS_PATH);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, factsText, 'utf8');
    const { recordText, line } = buildRecordText(factsText);
    const recordTarget = repoPath(RECORD_PATH);
    mkdirSync(dirname(recordTarget), { recursive: true });
    writeFileSync(recordTarget, recordText, 'utf8');
    process.stdout.write(`${line}\n[alfworld-negative-effect] wrote ${FACTS_PATH} and ${RECORD_PATH}\n`);
    return;
  }
  let factsText: string;
  try {
    factsText = readFileSync(repoPath(FACTS_PATH), 'utf8');
  } catch (error) {
    fail(`cannot read the facts at ${FACTS_PATH}: ${String(error).slice(0, 160)}`);
  }
  const { recordText, line } = buildRecordText(factsText);
  let stored: string;
  try {
    stored = readFileSync(repoPath(RECORD_PATH), 'utf8');
  } catch {
    fail(`no record at ${RECORD_PATH}: a check with nothing to check is not a pass; write it first`);
  }
  if (stored !== recordText) {
    fail(`${RECORD_PATH} does not recompute to itself: rebuild it with --write and read the diff as the change`);
  }
  process.stdout.write(`${line}\n[alfworld-negative-effect] ${RECORD_PATH}: the record recomputes to itself\n`);
}

main();

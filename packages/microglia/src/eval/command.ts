/**
 * The `microglia` command dispatcher: two offline subcommands over committed records.
 *
 * - `microglia eval [--record <name>]` reads a public-matrix record, re-audits every row and prints
 *   the three lanes' Harness Cards and paired intervals (`lane-eval.ts` owns the audit).
 * - `microglia backflow [--record <name>]` reads a backflow record, re-adjudicates the batch against
 *   the bidirectional case gate and contamination audit, and prints the interception rate with its
 *   Wilson interval and one line per candidate (`capture/backflow.ts` owns the gate, core layer).
 *
 * Neither command touches the network, a provider key or a model. The pure logic is covered in its
 * own module's suite; this file holds only argument parsing, file reading and line routing so the
 * exit code is the reading.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adjudicateBackflow, backflowLines } from '../capture/backflow.js';
import { evaluateLanes, laneEvalLines, type LaneEvalReport } from './lane-eval.js';
import type { PublicMatrixRecord } from './public-matrix.js';

export type CliIo = {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly resultDir: string;
};

export const MICROGLIA_CLI_USAGE = 'usage: microglia <eval|backflow> [--record <name>]';
export const DEFAULT_EVAL_RECORD = 'poc-public-matrix-r319';
export const DEFAULT_BACKFLOW_RECORD = 'poc-backflow-r318';

/** The `microglia` command: parse the subcommand, read one record, audit it, print the lines. */
export function runCli(argv: readonly string[], io: CliIo): number {
  const command = argv[0];
  if (command === '--help' || command === '-h') {
    io.out(MICROGLIA_CLI_USAGE);
    return 0;
  }
  if (command !== 'eval' && command !== 'backflow') {
    io.err(MICROGLIA_CLI_USAGE);
    return 1;
  }
  let name = command === 'eval' ? DEFAULT_EVAL_RECORD : DEFAULT_BACKFLOW_RECORD;
  const rest = argv.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] as string;
    if (arg === '--help' || arg === '-h') {
      io.out(MICROGLIA_CLI_USAGE);
      return 0;
    }
    if (arg === '--record') {
      const value = rest[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        io.err(`microglia ${command}: --record needs a name`);
        return 1;
      }
      name = value;
      index += 1;
      continue;
    }
    io.err(`microglia ${command}: unknown argument '${arg}'`);
    io.err(MICROGLIA_CLI_USAGE);
    return 1;
  }
  const path = join(io.resultDir, `${name}.json`);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    io.err(`microglia ${command}: no record at ${path}`);
    return 1;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    io.err(`microglia ${command}: '${path}' is not JSON`);
    return 1;
  }
  if (command === 'backflow') {
    try {
      const audit = adjudicateBackflow(parsed);
      for (const line of backflowLines(audit)) io.out(line);
      return 0;
    } catch (error) {
      io.err(`microglia backflow: ${(error as Error).message}`);
      return 1;
    }
  }
  try {
    const report: LaneEvalReport = evaluateLanes(parsed as PublicMatrixRecord);
    for (const line of laneEvalLines(report)) io.out(line);
    return 0;
  } catch (error) {
    io.err(`microglia eval: ${(error as Error).message}`);
    return 1;
  }
}

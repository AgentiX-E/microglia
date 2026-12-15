#!/usr/bin/env node
/**
 * The `microglia` command. Two offline subcommands live behind it: `eval` (the three-lane report:
 * Harness Cards and paired intervals from the committed public-matrix record) and `backflow` (the
 * bidirectional case gate and contamination audit over a committed backflow record). Neither touches
 * the network or a provider key. The parsing lives in `command.ts` and the audits in `lane-eval.ts`
 * and `capture/backflow.ts`; this file is only the process boundary.
 */
import { join } from 'node:path';
import { runCli } from './command.js';

const resultDir = process.env['POC_RESULT_DIR'] ?? join(process.cwd(), 'eval', 'results');
process.exitCode = runCli(process.argv.slice(2), {
  out: (line) => {
    process.stdout.write(`${line}\n`);
  },
  err: (line) => {
    process.stderr.write(`${line}\n`);
  },
  resultDir,
});

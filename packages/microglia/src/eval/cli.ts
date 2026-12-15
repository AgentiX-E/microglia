#!/usr/bin/env node
/**
 * The `microglia` command. Its single subcommand today is `eval`, the offline three-lane report:
 * Harness Cards and paired intervals from the committed public-matrix record, with no network and no
 * provider key. The logic lives in `lane-eval.ts` and is covered there; this file is only the
 * process boundary.
 */
import { join } from 'node:path';
import { runCli } from './lane-eval.js';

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

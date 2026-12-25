/**
 * R432: build or check the cortex retriever's per-game pack fixture for the ALFWorld held-out split.
 *
 *   pnpm eval:alfworld-cortex-packs -- --write
 *   pnpm eval:alfworld-cortex-packs -- --check
 *
 * Both inputs are committed artefacts (`banks/bank-experience-51799345180.json`,
 * `openings-51815599059.json`) and the computation calls no model: the fixture is a pure function of
 * their bytes. `--check` rebuilds it and refuses a stored file that differs, so a bank or an openings
 * file that moves without the fixture moving with it is a red gate rather than a stale prompt.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildCortexPacks, type PacksFixture } from '../alfworld-cortex-packs.js';
import { repoRoot } from './lib.js';

const BANK = 'eval/drivers/alfworld/banks/bank-experience-51799345180.json';
const OPENINGS = 'eval/drivers/alfworld/openings-51815599059.json';
const OUT = 'eval/drivers/alfworld/packs-cortex-51815599059.json';

function fail(message: string): never {
  process.stderr.write(`[alfworld-cortex-packs] ${message}\n`);
  process.exit(1);
}

function flag(argv: readonly string[], name: string, fallback: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? fallback : (argv[index + 1] ?? fallback);
}

function summary(fixture: PacksFixture): string {
  return (
    `[alfworld-cortex-packs] games=${String(fixture.stats.games)} with_entry=${String(fixture.stats.with_entry)} ` +
    `empty=${String(fixture.stats.empty)} selector=${fixture.selector} by_kind=${JSON.stringify(fixture.stats.by_kind)}`
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const bankPath = flag(argv, '--bank', BANK);
  const openingsPath = flag(argv, '--openings', OPENINGS);
  const outPath = flag(argv, '--out', OUT);
  let built: PacksFixture;
  try {
    built = await buildCortexPacks({
      bankText: readFileSync(repoRoot(bankPath), 'utf8'),
      openingsText: readFileSync(repoRoot(openingsPath), 'utf8'),
      bankPath,
      openingsPath,
    });
  } catch (error) {
    fail((error as Error).message);
  }
  const text = `${JSON.stringify(built, null, 2)}\n`;
  if (argv.includes('--check')) {
    let stored: string;
    try {
      stored = readFileSync(repoRoot(outPath), 'utf8');
    } catch {
      fail(`no fixture at ${outPath}: a check with nothing to check is not a pass; write the fixture first`);
    }
    if (stored !== text) {
      fail(`${outPath} does not recompute to itself: rebuild it with --write and read the diff as the change`);
    }
    process.stdout.write(`${summary(built)}\n[alfworld-cortex-packs] ${outPath}: the fixture recomputes to itself\n`);
    return;
  }
  if (argv.includes('--write')) {
    mkdirSync(dirname(repoRoot(outPath)), { recursive: true });
    writeFileSync(repoRoot(outPath), text, 'utf8');
    process.stdout.write(`${summary(built)}\n[alfworld-cortex-packs] wrote ${outPath}\n`);
    return;
  }
  process.stdout.write(`${summary(built)}\n`);
}

await main();

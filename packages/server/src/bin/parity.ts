/**
 * R304: `serverMatchesSdk`, computed and written as an artefact.
 *
 * The script is a fixture rather than code in this file, so that the same fifteen commands are what the
 * server's own parity test runs — one script, two readers, no way for the document to describe a
 * different sequence than the check executed.
 *
 *   tsx packages/server/src/bin/parity.ts            # write eval/results/poc-server-parity.json
 *   tsx packages/server/src/bin/parity.ts --check    # recompute and compare, exit 1 on drift
 *
 * Cost: zero. No model is called; the sequence is arithmetic over records that already existed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyParity, type ParityScript } from '../parity.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT = join(REPO, 'eval', 'results', 'poc-server-parity.json');
const SCRIPT = join(REPO, 'eval', 'fixtures', 'control-plane-script.json');

async function main(): Promise<void> {
  const script = JSON.parse(readFileSync(SCRIPT, 'utf8')) as ParityScript;
  const report = await verifyParity({ script });

  if (process.argv.includes('--check')) {
    // Recompute and compare rather than re-read: an artefact pinned only by a test is pinned to its
    // numbers, not to the code that produced them, and the two drift exactly when a route stops
    // forwarding what the plane answered.
    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as typeof report;
    if (JSON.stringify(committed) !== JSON.stringify(report)) {
      process.stderr.write('server parity drifted from the committed artefact\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('r304: serverMatchesSdk recomputes to itself\n');
    return;
  }

  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `receipts: ${String(report.receipts.identical_bytes)}/${String(report.receipts.compared)} byte-identical\n` +
      `state:    ${report.state.equal ? 'equal' : 'DIFFERENT'} ${report.state.direct}\n` +
      `effects:  ${Object.entries(report.effects)
        .map(([kind, count]) => `${kind}=${String(count)}`)
        .join(' ')}\n` +
      `serverMatchesSdk: ${String(report.serverMatchesSdk)}\n`,
  );
}

await main();

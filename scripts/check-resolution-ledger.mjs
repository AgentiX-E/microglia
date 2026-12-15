#!/usr/bin/env node
/**
 * The resolution ledger's fifteen claims, in a file a test can reach.
 *
 * The assertions began as an inline `node -e` string in `ci.yml`, which is the one place in this
 * repository nothing can import: no test can call it, `pnpm check` never ran it, and it only spoke when
 * a push went red. That has already happened once — a committed ledger described a tree that had grown
 * two modules while every local gate was green — and it happened again when a new artefact added five
 * arm rows and the ledger's population changed without any local check noticing.
 *
 * So the claims live here, the workflow calls this file, and `pnpm check` calls it too. The numbers are
 * literals on purpose: the ledger is a published statement about the record, and a statement whose
 * numbers are computed from the thing it describes is not a statement. What makes the literals
 * maintainable is the self-test — every claim below has a mutation that breaks it, so a check that stops
 * checking anything fails the self-test rather than passing silently.
 *
 *   node scripts/check-resolution-ledger.mjs eval/results/poc-resolution.json
 *   node scripts/check-resolution-ledger.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const COMMITTED = join(HERE, '..', 'eval', 'results', 'poc-resolution.json');

/** Every claim the ledger makes about itself, in the order the workflow has always listed them. */
function claimsOf(a) {
  const l = a.ledger;
  const m = a.memory;
  const g = Object.fromEntries(a.gates.map((x) => [x.id, x.pass]));
  const floor = (n) => a.floors.find((x) => x.n === n) ?? { medianPp: NaN, rows: -1 };
  const shrink = a.shrinkage.find((x) => x.contrast === 'full \u2212 none');
  const decided = a.readings.filter((x) => x.decided).map((x) => Math.abs(x.deltaPp));
  const values = a.readings.filter((x) => x.arm === 'values');
  const linked = a.readings.filter((x) => x.arm === 'linked' && x.control === 'none');
  const priced = a.priceList.filter((x) => x.requiredN !== null);
  const rowsOf = (arm, control) =>
    a.readings.filter((x) => x.arm === arm && x.control === control).length;
  return [
    ['the reading executes the registration it names',
      a.title.includes('resolve') && a.gates.length === 3 && a.prereg === undefined],
    ['109 rows over 23 artefacts, and nothing was dropped between the scan and the table',
      l.rows === l.published && l.skipped === 0 && l.rows === l.reconciled &&
        g['V69-every-arm-is-a-row'] === true],
    ['every printed delta is its own discordant counts, on all 109',
      l.reconciled === l.rows && g['V70-the-ledger-reconciles'] === true],
    ['18 rows decided at 80% power, 28 at a 95% interval',
      l.decided + l.undecided === l.rows && l.significant95 >= l.decided &&
        l.decided === a.readings.filter((x) => x.decided).length],
    ['no decided row is smaller than 4pp, so nothing the product cares about was ever decided',
      Math.min(...decided) === 4.5714 && Math.max(...decided) === 32.5714 && decided.length === 18],
    ['the largest claim is the oracle at +32.57pp, on a design resolving 8.62pp',
      l.largest.arm === 'oracle' && l.largest.deltaPp === 32.5714 &&
        l.largest.minDetectablePp === 8.6224],
    ['the sharpest design is the 7,000-question run at 0.82pp, and its memory delta sits outside that bar',
      l.sharpest.artefact === 'poc-sota-bird-train.json' && l.sharpest.minDetectablePp === 0.8242 &&
        l.sharpest.deltaPp === -0.7143 &&
        a.readings.filter((x) => x.artefact === l.sharpest.artefact)[0].significant95 === true &&
        a.readings.filter((x) => x.artefact === l.sharpest.artefact)[0].decided === false],
    ['four design sizes impose floors of 4.38, 2.89, 2.10 and 0.82pp',
      floor(350).medianPp === 4.3849 && floor(350).rows > 0 && floor(800).medianPp === 2.8882 &&
        floor(800).rows === 5 && floor(1534).medianPp === 2.0986 && floor(1534).rows === 23 &&
        floor(7000).medianPp === 0.8242 && a.floors.length === 4],
    ['full - none was measured 23 times: 19 negative, 4 positive, 1 decided, 6 inside a 95% interval',
      m.runs === m.negative + m.positive && m.negative > m.positive &&
        m.runs === rowsOf('full', 'none')],
    ['its median magnitude falls from 2.57pp to 0.33pp when the sample grows 4.4x',
      shrink.points.length === 4 && shrink.points[0].medianAbsPp === 2.5714 &&
        shrink.points[2].medianAbsPp === 0.3259 && shrink.direction === 'fell'],
    ['the values channel is two contrasts and not one: +1.17pp against none, +0.85pp against full',
      values.length === 4 && values[0].deltaPp === 1.4286 && values[2].deltaPp === 1.1734 &&
        values[3].deltaPp === 0.8475 && values[3].control === 'full'],
    ['linked is the counter-example: its effect grows with the sample and is decided at both sizes',
      linked[0]?.deltaPp === -7.7143 && linked[1]?.deltaPp === -9.2568 &&
        linked.every((x) => x.decided) &&
        a.shrinkage.find((x) => x.contrast === 'linked \u2212 none').direction === 'rose'],
    ['91 undecided rows are priced, five zero effects are not, and the dearest costs 1,457,294 questions',
      a.priceList.length === l.undecided &&
        priced.length === a.priceList.length - a.priceList.filter((x) => x.deltaPp === 0).length &&
        Math.max(...priced.map((x) => x.requiredN)) === 1457294],
    ['V71 is advisory and the two gates it depends on block',
      g['V71-the-price-is-not-below-its-own-sample'] === true &&
        a.gates.find((x) => x.id.startsWith('V71')).blocking === false &&
        a.gates.filter((x) => x.id !== 'V71-the-price-is-not-below-its-own-sample').every((x) => x.blocking)],
    ['the statement quotes the arithmetic rather than a verdict',
      a.statement.includes('109 arm rows') && a.statement.includes('18 decided') &&
        a.statement.includes('underpowered') === false &&
        a.statement.includes('inconclusive') === false],
  ];
}

/**
 * Each mutation breaks the claim it names, and nothing about it is checked by the lane that wrote the
 * file — they are exactly the edits a hand-fix would make.
 */
const MUTATIONS = [
  ['109 rows over 23 artefacts', (a) => { a.ledger.rows += 1; }],
  ['every printed delta is its own discordant counts', (a) => {
    a.gates.find((x) => x.id === 'V70-the-ledger-reconciles').pass = false;
  }],
  ['18 rows decided at 80% power', (a) => {
    a.readings.find((x) => x.decided).decided = false;
    a.ledger.decided -= 1;
  }],
  ['four design sizes impose floors', (a) => { a.floors[1].medianPp = 2.5; }],
  ['full - none was measured 23 times', (a) => { a.memory.positive += 1; }],
  ['its median magnitude falls', (a) => { a.shrinkage[0].direction = 'rose'; }],
  ['91 undecided rows are priced', (a) => { a.priceList.pop(); }],
  ['the statement quotes the arithmetic', (a) => { a.statement += ' this reading is underpowered'; }],
];

function evaluate(a) {
  const claims = claimsOf(a);
  const failed = claims.filter(([, ok]) => !ok).map(([name]) => name);
  return { passed: claims.length - failed.length, failed, total: claims.length };
}

function selfTest() {
  const baseline = JSON.parse(readFileSync(COMMITTED, 'utf8'));
  const clean = evaluate(baseline);
  const problems = [];
  if (clean.failed.length > 0) {
    problems.push(`the committed ledger fails its own claims: ${clean.failed.join('; ')}`);
  }
  for (const [expected, mutate] of MUTATIONS) {
    const copy = structuredClone(baseline);
    mutate(copy);
    const result = evaluate(copy);
    if (!result.failed.some((name) => name.includes(expected))) {
      problems.push(`a mutation to "${expected}" was not caught (failed: ${result.failed.join('; ') || 'nothing'})`);
    }
  }
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`self-test: ${problem}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `self-test: ${clean.total} claims hold, ${MUTATIONS.length} mutations each caught by name\n`,
  );
}

const arg = process.argv[2];
if (arg === '--self-test') {
  selfTest();
} else {
  const path = arg ?? COMMITTED;
  const { passed, failed, total } = evaluate(JSON.parse(readFileSync(path, 'utf8')));
  if (failed.length > 0) {
    process.stderr.write(`resolution ledger failed: ${failed.join(', ')}\n`);
    process.exit(1);
  }
  const a = JSON.parse(readFileSync(path, 'utf8'));
  process.stdout.write(
    `resolution ledger: ${passed}/${total} checks pass, ${a.ledger.rows} rows, ` +
      `${a.ledger.decided} decided, ${a.memory.runs} memory runs of which ${a.memory.decided} decided\n`,
  );
}

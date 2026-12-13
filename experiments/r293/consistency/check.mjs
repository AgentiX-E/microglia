#!/usr/bin/env node
/**
 * Cross-read consistency gate for the two canonical documents.
 *
 * `PRODUCT-WHITEPAPER.md` and `IMPLEMENTATION-PLAN.md` both quote the numbers this round's
 * experiments produced. A number in prose is a claim that nothing checks, which is exactly how the
 * earlier document defects shipped: a table describing a tree that had moved, a section number
 * reused after an edit. So every quantitative claim in those two documents is registered here
 * together with the artifact it must equal, and the check fails if either document drifts.
 *
 * Two classes of fact:
 *
 *   derived  — value is read from an artifact JSON and formatted here, so the document cannot
 *              disagree with the code path that produced it.
 *   recorded — a machine measurement (wall-clock throughput) whose exact value is not re-derivable
 *              from source. The artifact `validation/bench.json` is itself the recording; when it is
 *              present the documents must match it, and the documents must always match each other.
 *
 * Usage:
 *   node experiments/r293/consistency/check.mjs [--docs /path/to/microglia-docs] [--json]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ARTIFACTS = join(HERE, '..');
const argv = process.argv.slice(2);
const docsFlag = argv.indexOf('--docs');
// The documents live in a sibling checkout (`microglia-docs`), not in this repository, so the path is
// explicit: `--docs <path>`, or MICROGLIA_DOCS, or the conventional sibling directory.
const DOCS = docsFlag === -1 ? process.env.MICROGLIA_DOCS ?? join(HERE, '..', '..', '..', '..', 'microglia-docs') : argv[docsFlag + 1];
const asJson = argv.includes('--json');

const WHITEPAPER = 'PRODUCT-WHITEPAPER.md';
const PLAN = 'IMPLEMENTATION-PLAN.md';

// The repository audit forbids `console.log` in tracked code: a library that logs is a library that
// writes to a host's stdout. Scripts print through an explicit writer instead.
const print = (line = '') => process.stdout.write(`${line}\n`);
// A reader that closes early (`| head`) is not a failure of the experiment.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});

/** U+2212 is minus sign; the documents typeset negatives with it. Normalise, do not forgive. */
const normalise = (text) => text.replace(/\u2212/g, '-').replace(/\u00a0/g, ' ');

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

const harm = read(join(ARTIFACTS, 'harm', 'harm-gate.json'));
const pack = read(join(ARTIFACTS, 'packaging', 'packaging.json'));
const conf = read(join(ARTIFACTS, 'conformance', 'conformance.json'));
const composition = read(join(ARTIFACTS, '..', 'r294', 'memory-composition.json'));
const benchPath = join(ARTIFACTS, 'validation', 'bench.json');
const bench = existsSync(benchPath) ? read(benchPath) : null;

const thousands = (value) => value.toLocaleString('en-US');
const signedPp = (value) => `${value > 0 ? '+' : ''}${value.toFixed(3)}pp`;
// The composition table quotes two decimals; the dose table quotes three.
const signedPp2 = (value) => `${value > 0 ? '+' : ''}${value.toFixed(2)}pp`;
const interval = (pair) => `[${pair[0].toFixed(2)}, ${pair[1].toFixed(2)}]`;
const percent = (share) => `${(share * 100).toFixed(2)}%`;
const auc = (value) => value.toFixed(4);
const saved = (share) => (share * 100).toFixed(1);

const claims = [];
const claim = (text, where, source) => claims.push({ text, where, source });

// ---- harm replay (experiments/r293/harm/harm_gate.py) ------------------------------------------
const train = harm.corpora.train;
const dev = harm.corpora.dev;
claim(thousands(train.n), [WHITEPAPER], 'harm-gate.json corpora.train.n');
claim(thousands(dev.n), [WHITEPAPER], 'harm-gate.json corpora.dev.n');
claim(signedPp(train.net_delta_pp), [WHITEPAPER, PLAN], 'harm-gate.json corpora.train.net_delta_pp');
claim(signedPp(dev.net_delta_pp), [WHITEPAPER, PLAN], 'harm-gate.json corpora.dev.net_delta_pp');
claim(interval(harm.arms_train.always_inject.ci95), [WHITEPAPER], 'harm-gate.json arms_train.always_inject.ci95');
claim(interval(harm.arms_dev.always_inject.ci95), [WHITEPAPER, PLAN], 'harm-gate.json arms_dev.always_inject.ci95');
claim(signedPp(harm.arms_dev.oracle_abstain.net_delta_pp), [WHITEPAPER, PLAN], 'harm-gate.json arms_dev.oracle_abstain.net_delta_pp');
claim(interval(harm.arms_dev.oracle_abstain.ci95), [WHITEPAPER], 'harm-gate.json arms_dev.oracle_abstain.ci95');
claim(percent(harm.arms_dev.oracle_abstain.abstain_rate), [WHITEPAPER], 'harm-gate.json arms_dev.oracle_abstain.abstain_rate');
claim(signedPp(harm.arms_dev.selected_gate.net_delta_pp), [WHITEPAPER, PLAN], 'harm-gate.json arms_dev.selected_gate.net_delta_pp');
claim(percent(harm.arms_dev.selected_gate.abstain_rate), [WHITEPAPER], 'harm-gate.json arms_dev.selected_gate.abstain_rate');
claim(auc(harm.separability.auc_pack_chars), [WHITEPAPER], 'harm-gate.json separability.auc_pack_chars');
claim(auc(harm.separability.auc_injected_rules), [WHITEPAPER], 'harm-gate.json separability.auc_injected_rules');
claim(auc(harm.separability.auc_coverage), [WHITEPAPER], 'harm-gate.json separability.auc_coverage');
claim(percent(harm.separability.base_rate_train), [WHITEPAPER], 'harm-gate.json separability.base_rate_train');

// ---- packaging (experiments/r293/packaging/lab.mjs) --------------------------------------------
const barrel = pack.bundles['core barrel (.)'];
const kernel = pack.bundles['/kernel'];
const packBucket = pack.bundles['/apply (pack)'];
const memory = pack.bundles['/memory'];
const delivery = pack.bundles['/delivery'];
// ---- memory composition (experiments/r294/memory_composition.py) ------------------------------
const cells = composition.q4_cells;
claim(signedPp2(cells.aggregate_premise.train.net_pp), [WHITEPAPER], 'memory-composition.json aggregate_premise.train');
claim(signedPp2(cells.aggregate_premise.dev.net_pp), [WHITEPAPER], 'memory-composition.json aggregate_premise.dev');
claim(signedPp2(composition.q4_kind.aggregate.with.train.net_pp), [WHITEPAPER, PLAN], 'memory-composition.json aggregate.with.train');
claim(signedPp2(composition.q4_kind.aggregate.with.dev.net_pp), [WHITEPAPER, PLAN], 'memory-composition.json aggregate.with.dev');
claim(signedPp2(cells.non_aggregate_premise.train.net_pp), [WHITEPAPER, PLAN], 'memory-composition.json non_aggregate_premise.train');
claim(signedPp2(cells.non_aggregate_premise.dev.net_pp), [WHITEPAPER, PLAN], 'memory-composition.json non_aggregate_premise.dev');
claim(thousands(cells.non_aggregate_premise.dev.n), [WHITEPAPER], 'memory-composition.json non_aggregate_premise.dev.n');

claim(thousands(barrel.bytes), [WHITEPAPER, PLAN], 'packaging.json bundles[barrel].bytes');
claim(thousands(kernel.bytes), [WHITEPAPER], 'packaging.json bundles[/kernel].bytes');
claim(thousands(packBucket.bytes), [WHITEPAPER], 'packaging.json bundles[/apply].bytes');
claim(thousands(memory.bytes), [WHITEPAPER], 'packaging.json bundles[/memory].bytes');
claim(thousands(delivery.bytes), [WHITEPAPER, PLAN], 'packaging.json bundles[/delivery].bytes');
claim(saved(delivery.savedVsBarrel), [WHITEPAPER, PLAN], 'packaging.json bundles[/delivery].savedVsBarrel');
claim(saved(kernel.savedVsBarrel), [WHITEPAPER], 'packaging.json bundles[/kernel].savedVsBarrel');

// ---- cortex conformance (experiments/r293/conformance/conformance.mjs) -------------------------
claim(`${conf.summary.present}/${conf.summary.claimed}`, [WHITEPAPER, PLAN], 'conformance.json summary');
claim(thousands(conf.runtimeCoupling.sourceFilesScanned), [WHITEPAPER, PLAN], 'conformance.json runtimeCoupling.sourceFilesScanned');
// The zero-import claim is qualitative in prose ("0 runtime imports") and structurally asserted by
// conformance.mjs itself (importsOfCortex must be empty); a bare "0" would match any document.

// ---- validation bench (experiments/r293/validation/bench.mjs) ----------------------------------
if (bench !== null) {
  for (const row of bench.results) {
    const where = row.library === 'ajv' ? [WHITEPAPER, PLAN] : [WHITEPAPER];
    claim(thousands(row.opsPerSecond), where, `bench.json results[${row.library}].opsPerSecond`, 'recorded');
  }
} else {
  claim('4,385,618', [WHITEPAPER, PLAN], 'bench.json (absent: cross-document only)', 'recorded');
}

// ---- evaluate ---------------------------------------------------------------------------------
if (!existsSync(DOCS)) {
  console.error(`doc consistency: no documents at ${DOCS} (pass --docs <path>)`);
  process.exit(2);
}

const texts = new Map();
for (const name of [WHITEPAPER, PLAN]) {
  const path = join(DOCS, name);
  texts.set(name, normalise(readFileSync(path, 'utf8')));
}

const failures = [];
for (const item of claims) {
  for (const name of item.where) {
    if (!texts.get(name).includes(normalise(item.text))) {
      failures.push({ document: name, claim: item.text, source: item.source });
    }
  }
}

// Cross-document agreement is the point of the gate; report it explicitly for recorded facts.
const recordedDrift = [];
for (const item of claims.filter((entry) => entry.source.startsWith('bench.json'))) {
  const present = [WHITEPAPER, PLAN].filter((name) => texts.get(name).includes(normalise(item.text)));
  // A recorded value that both documents are supposed to carry must appear in both, or in neither.
  if (item.where.length === 2 && present.length === 1) {
    recordedDrift.push({ claim: item.text, present });
  }
}

if (asJson) {
  process.stdout.write(
    `${JSON.stringify(
      {
        schema: 'microglia/doc-consistency@1',
        documents: [WHITEPAPER, PLAN],
        claims: claims.length,
        assertions: claims.reduce((sum, item) => sum + item.where.length, 0),
        failures,
        recordedDrift,
      },
      null,
      2,
    )}\n`,
  );
} else {
  print(`doc consistency: ${claims.length} claims, ${claims.reduce((n, i) => n + i.where.length, 0)} assertions`);
  if (failures.length > 0) {
    for (const failure of failures) {
      print(`  ${failure.document}: missing "${failure.claim}"  <- ${failure.source}`);
    }
  } else {
    print('  every registered number reads the same in both documents and in its artifact');
  }
}

if (failures.length > 0 || recordedDrift.length > 0) process.exitCode = 1;

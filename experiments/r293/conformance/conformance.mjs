/**
 * R293 experiment D: does the Cortex the documents describe exist, name for name?
 *
 * The failure mode this guards against is a document that cites a function the memory layer does not
 * export. The check is static and exact: parse each Cortex entry's re-exports, then assert every
 * symbol the product contract names is present. The second half asks the reverse question — whether
 * microglia's source reaches Cortex at runtime, which the product claims it does not (the integration
 * is structural: a host injects the memory, the SDK never imports it).
 *
 * Run: node conformance.mjs [--json]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Cortex is not published to npm (the registry answers 404), so the census reads its sources from a
// checkout. Point `--cortex` (or CORTEX_PACKAGES) at that checkout's `packages/` directory.
const HERE = dirname(fileURLToPath(import.meta.url));
const argument = process.argv.indexOf('--cortex');
const cortexFlag = argument === -1 ? undefined : process.argv[argument + 1];
const CORTEX = resolve(cortexFlag ?? process.env.CORTEX_PACKAGES ?? '');
if (cortexFlag === undefined && process.env.CORTEX_PACKAGES === undefined) {
  console.error('conformance: pass --cortex <path to cortex checkout>/packages (or set CORTEX_PACKAGES)');
  process.exit(2);
}
const MICROGLIA = resolve(HERE, '..', '..', '..', 'packages');

// The repository audit forbids `console.log` in tracked code: a library that logs is a library that
// writes to a host's stdout. Scripts print through an explicit writer instead.
const print = (line = '') => process.stdout.write(`${line}\n`);
// A reader that closes early (`| head`) is not a failure of the experiment.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});

const ENTRIES = {
  'cortex-core': 'cortex-core/src/index.ts',
  'cortex-core/ontology': 'cortex-core/src/ontology/index.ts',
  'cortex-memory': 'cortex-memory/src/index.ts',
  'cortex-ai': 'cortex-ai/src/index.ts',
  'cortex-ai/agent': 'cortex-ai/src/agent/index.ts',
  'cortex-eval': 'cortex-eval/src/index.ts',
  'cortex-storage': 'cortex-storage/src/index.ts',
};

const CLAIMS = {
  'cortex-core': [
    'Storage',
    'StorageTransaction',
    'LLM',
    'EmbeddingModel',
    'MemoryValue',
    'Fact',
    'MemorySystem',
    'decideWrite',
    'decideRetrieval',
    'defaultValueFunction',
    'fitAbstentionCalibrator',
    'MemoryGraph',
    'EmbeddingMemo',
    'strategicEvict',
    'FederatedStorage',
    'ReadSideAssembler',
    'createMemory',
    'currentValue',
    'findContradictions',
    'isFactCurrentAt',
  ],
  'cortex-core/ontology': [
    'validateShapes',
    'readShapesGraph',
    'parseNTriples',
    'serializeNTriples',
    'runConformanceSuite',
    'compileOntology',
  ],
  'cortex-memory': [
    'CortexMemory',
    'DisclosureSession',
    'SearchIndex',
    'admitTurns',
    'admitSessions',
    'createOntologyGate',
    'createShapesGate',
    'classifyQuestionShape',
    'planEvidenceRoom',
    'planAbstentionRecovery',
    'governedRead',
    'CortexProductProvider',
  ],
  'cortex-ai': [
    'OpenAICompatibleLLM',
    'OpenAIEmbedding',
    'resolveLlmProfile',
    'retryableFetch',
    'createUsageTally',
    'createRetryStatsAggregate',
    'CachingEmbedding',
  ],
  'cortex-ai/agent': ['retrieveStepwise', 'composeAgentPrompt', 'indexRetrieval', 'probeMultiStep'],
  'cortex-eval': [
    'computeMetrics',
    'aggregate',
    'mcnemarPValue',
    'exactMcNemar',
    'cohensD',
    'runBenchmark',
    'runAblation',
    'compareRuns',
    'compareArmsInRun',
    'readWorkers',
    'replaySystem',
    'judgeScorer',
    'createLlmJudge',
    'buildJudgePrompt',
    'parseJudgeResponse',
    'planAudit',
    'summariseAudit',
    'nameScreen',
    'numericScreen',
    'scorerChannelStats',
    'loadLoCoMo',
    'loadLongMemEval',
    'createLongMemEvalMini',
    'fingerprintBytes',
    'selectDatasetInstances',
    'positionEffect',
    'evaluateWithScorerDetailed',
    'buildRecallCurve',
  ],
  'cortex-storage': [],
};

function exportedNames(file) {
  const src = readFileSync(file, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.replace(/^type\s+/, '').trim().split(/\s+as\s+/).pop();
      if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) names.add(cleaned);
    }
  }
  for (const m of src.matchAll(
    /export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.add(m[1]);
  }
  return names;
}

const surface = {};
for (const [entry, path] of Object.entries(ENTRIES)) {
  try {
    surface[entry] = [...exportedNames(join(CORTEX, path))];
  } catch {
    surface[entry] = null;
  }
}

const checks = [];
for (const [entry, symbols] of Object.entries(CLAIMS)) {
  const have = new Set(surface[entry] ?? []);
  const missing = symbols.filter((s) => !have.has(s));
  checks.push({ entry, claimed: symbols.length, present: symbols.length - missing.length, missing });
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (path.endsWith('.ts')) acc.push(path);
  }
  return acc;
}

const sources = walk(MICROGLIA);
const cortexImports = [];
for (const file of sources) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/from\s+['"](@agentix-e\/cortex[^'"]*)['"]/g)) {
    if (!file.includes('.test.')) cortexImports.push({ file: file.replace(MICROGLIA, 'packages'), specifier: m[1] });
  }
}

const totalClaimed = checks.reduce((n, c) => n + c.claimed, 0);
const totalPresent = checks.reduce((n, c) => n + c.present, 0);

const report = {
  schema: 'microglia/cortex-conformance@1',
  entries: Object.fromEntries(Object.entries(surface).map(([k, v]) => [k, v === null ? 'missing' : v.length])),
  claims: checks,
  summary: {
    claimed: totalClaimed,
    present: totalPresent,
    coverage: Number((totalPresent / totalClaimed).toFixed(4)),
    missing: checks.flatMap((c) => c.missing.map((s) => `${c.entry}:${s}`)),
  },
  runtimeCoupling: {
    sourceFilesScanned: sources.length,
    importsOfCortex: cortexImports,
    zero: cortexImports.length === 0,
  },
};

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  print(`entries: ${JSON.stringify(report.entries)}`);
  print(`claims: ${totalPresent}/${totalClaimed} present (${report.summary.coverage * 100}%)`);
  if (report.summary.missing.length) print(`missing: ${JSON.stringify(report.summary.missing)}`);
  print(`microglia sources scanned: ${sources.length}; cortex imports: ${cortexImports.length}`);
}

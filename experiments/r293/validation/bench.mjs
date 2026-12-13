/**
 * R293 experiment B: contract validation cost, three libraries, one schema shape.
 *
 * The shape is the product's own `EvalCase` contract: a regex-bounded id, an enum-typed scorer with
 * a 64-hex source hash, a nested signal object, and `additionalProperties: false` everywhere. Every
 * library validates the same alternating valid/invalid stream, precompiled, after a warm-up, for
 * three repeats; the median is reported. Invalid inputs are the interesting half: a validator that
 * is fast only on valid data measures the happy path, not the gate.
 *
 * Run: node bench.mjs   (or: node bench.mjs --json)
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { z } from 'zod';
import * as v from 'valibot';

const HERE = dirname(fileURLToPath(import.meta.url));
const ITERATIONS = 200_000;

// The repository audit forbids `console.log` in tracked code: a library that logs is a library that
// writes to a host's stdout. Scripts print through an explicit writer instead.
const print = (line = '') => process.stdout.write(`${line}\n`);
// A reader that closes early (`| head`) is not a failure of the experiment.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});
const REPEATS = 3;

const HEX64 = '^[0-9a-f]{64}$';
const ID = '^[a-z0-9-]+#[0-9]{4}$';

const sampleValid = {
  caseId: 'refund-suite#0001',
  input: { question: 'Where is my refund?' },
  expected: 'order #4821 refunded',
  strata: { task: 'refund.status', signal: 'edit' },
  scorer: { kind: 'exact', ref: 'official/exact', version: '1.0.0', sourceHash: 'a'.repeat(64) },
  timeoutMs: 3000,
  holdout: false,
  oracle: 'correct-patch',
  emptyPatch: null,
  sourceCandidateId: 'cand-7271e7a50eb24fa2',
};
const sampleInvalid = { ...sampleValid, caseId: 'not-an-id', scorer: { ...sampleValid.scorer, kind: 'vibes' } };

/* ---------- ajv ---------- */
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['caseId', 'input', 'strata', 'scorer', 'holdout'],
  properties: {
    caseId: { type: 'string', pattern: ID },
    input: { type: 'object', additionalProperties: true },
    expected: {},
    strata: {
      type: 'object',
      additionalProperties: false,
      required: ['task', 'signal'],
      properties: { task: { type: 'string', minLength: 1 }, signal: { enum: ['edit', 'rating'] } },
    },
    scorer: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'ref', 'version', 'sourceHash'],
      properties: {
        kind: { enum: ['exact', 'execution', 'terminal-state', 'rubric', 'judge', 'human-vote'] },
        ref: { type: 'string' },
        version: { type: 'string' },
        sourceHash: { type: 'string', pattern: HEX64 },
        judge: { type: 'object' },
      },
    },
    timeoutMs: { type: 'integer', minimum: 1 },
    holdout: { type: 'boolean' },
    oracle: {},
    emptyPatch: {},
    sourceCandidateId: { type: 'string' },
  },
};
const ajvFast = new Ajv({ allErrors: false, strict: false });
const ajvAll = new Ajv({ allErrors: true, strict: false });
const ajvValidate = ajvFast.compile(schema);
const ajvValidateAll = ajvAll.compile(schema);

/* ---------- zod ---------- */
const zodSchema = z.strictObject({
  caseId: z.string().regex(new RegExp(ID)),
  input: z.record(z.string(), z.unknown()),
  expected: z.unknown().optional(),
  strata: z.strictObject({ task: z.string().min(1), signal: z.enum(['edit', 'rating']) }),
  scorer: z.strictObject({
    kind: z.enum(['exact', 'execution', 'terminal-state', 'rubric', 'judge', 'human-vote']),
    ref: z.string(),
    version: z.string(),
    sourceHash: z.string().regex(new RegExp(HEX64)),
    judge: z.record(z.string(), z.unknown()).optional(),
  }),
  timeoutMs: z.number().int().min(1).optional(),
  holdout: z.boolean(),
  oracle: z.unknown().optional(),
  emptyPatch: z.unknown().optional(),
  sourceCandidateId: z.string().optional(),
});

/* ---------- valibot ---------- */
const valibotSchema = v.strictObject({
  caseId: v.pipe(v.string(), v.regex(new RegExp(ID))),
  input: v.record(v.string(), v.unknown()),
  expected: v.optional(v.unknown()),
  strata: v.strictObject({ task: v.pipe(v.string(), v.minLength(1)), signal: v.picklist(['edit', 'rating']) }),
  scorer: v.strictObject({
    kind: v.picklist(['exact', 'execution', 'terminal-state', 'rubric', 'judge', 'human-vote']),
    ref: v.string(),
    version: v.string(),
    sourceHash: v.pipe(v.string(), v.regex(new RegExp(HEX64))),
    judge: v.optional(v.record(v.string(), v.unknown())),
  }),
  timeoutMs: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  holdout: v.boolean(),
  oracle: v.optional(v.unknown()),
  emptyPatch: v.optional(v.unknown()),
  sourceCandidateId: v.optional(v.string()),
});

const runners = {
  'ajv-8.20.0': (doc) => ajvValidate(doc),
  'ajv-8.20.0-allErrors': (doc) => ajvValidateAll(doc),
  'zod-4.6.7': (doc) => zodSchema.safeParse(doc).success,
  'valibot-1.6.0': (doc) => v.safeParse(valibotSchema, doc).success,
};

/* The three libraries must agree on the verdict before any timing means anything. */
const verdicts = {};
for (const [name, run] of Object.entries(runners)) {
  verdicts[name] = { valid: run(sampleValid), invalid: run(sampleInvalid), extraKey: run({ ...sampleValid, leak: 1 }) };
}
const agree =
  Object.values(verdicts).every((r) => r.valid === true && r.invalid === false && r.extraKey === false);

function measure(run) {
  for (let i = 0; i < 20_000; i += 1) run(i % 2 === 0 ? sampleValid : sampleInvalid);
  const start = process.hrtime.bigint();
  for (let i = 0; i < ITERATIONS; i += 1) run(i % 2 === 0 ? sampleValid : sampleInvalid);
  const ns = Number(process.hrtime.bigint() - start);
  return (ITERATIONS / ns) * 1e9;
}

const results = [];
for (const [name, run] of Object.entries(runners)) {
  const samples = Array.from({ length: REPEATS }, () => measure(run)).sort((a, b) => a - b);
  results.push({ library: name, opsPerSecond: Math.round(samples[1]), min: Math.round(samples[0]), max: Math.round(samples[2]) });
}
results.sort((a, b) => b.opsPerSecond - a.opsPerSecond);
for (const r of results) r.relativeToFastest = Number((r.opsPerSecond / results[0].opsPerSecond).toFixed(4));

const report = {
  schema: 'microglia/validation-bench@1',
  node: process.version,
  versions: {
    ajv: JSON.parse(readFileSync(join(HERE, 'node_modules/ajv/package.json'), 'utf8')).version,
    zod: JSON.parse(readFileSync(join(HERE, 'node_modules/zod/package.json'), 'utf8')).version,
    valibot: JSON.parse(readFileSync(join(HERE, 'node_modules/valibot/package.json'), 'utf8')).version,
  },
  iterations: ITERATIONS,
  repeats: REPEATS,
  inputs: 'alternating valid/invalid, precompiled, 20k warm-up',
  agreementAcrossLibraries: agree,
  verdicts,
  results,
};

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  print(`node ${report.node}  ajv ${report.versions.ajv}  zod ${report.versions.zod}  valibot ${report.versions.valibot}`);
  print(`agreementAcrossLibraries=${agree}`);
  for (const r of results) {
    print(`${r.library.padEnd(24)} ${String(r.opsPerSecond).padStart(10)} ops/s  ${String(r.relativeToFastest).padStart(6)}x  [${r.min}..${r.max}]`);
  }
}

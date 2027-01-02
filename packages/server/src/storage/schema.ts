/**
 * The descriptor's JSON Schema, as data.
 *
 * The contract has two halves. The behavioural half — versions, cursor stability, idempotent
 * appends — can only be checked by running an adapter, so it lives in `conformance.ts`. The
 * structural half is a plain object: a name and four boolean flags. A host writing an adapter in
 * another language, or generating one from a configuration file, needs that shape in a format a
 * generic validator understands, which is what this document is.
 *
 * It describes the *descriptor* — `describeStorage(adapter)` — rather than the adapter itself,
 * because functions are not JSON. The conformance suite checks that the hand-written guards in
 * `guard.ts` and this schema agree about that descriptor: a schema nobody reads and a checker nobody
 * cross-checks drift apart quietly, and this repository has been bitten by that before.
 */
export const STORAGE_CONTRACT_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://agentix-e.github.io/microglia/schemas/storage-contract.json',
  title: 'Microglia storage contract descriptor',
  description:
    'The serialisable half of a storage adapter: its diagnostic name and the capabilities it advertises.',
  $ref: '#/$defs/descriptor',
  $defs: {
    descriptor: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'capabilities'],
      properties: {
        name: { type: 'string', minLength: 1 },
        capabilities: { $ref: '#/$defs/capabilities' },
      },
    },
    capabilities: {
      type: 'object',
      additionalProperties: false,
      required: ['transactions', 'rangeScan'],
      properties: {
        transactions: { type: 'boolean' },
        rangeScan: { type: 'boolean' },
        timeBuckets: { type: 'boolean' },
        textSearch: { type: 'boolean' },
      },
    },
    scope: {
      type: 'object',
      additionalProperties: false,
      required: ['tenant', 'app', 'namespace'],
      properties: {
        tenant: { type: 'string', minLength: 1 },
        app: { type: 'string', minLength: 1 },
        namespace: { type: 'string', minLength: 1 },
      },
    },
    logEntry: {
      type: 'object',
      additionalProperties: false,
      required: ['key', 'at', 'payload'],
      properties: {
        key: { type: 'string', minLength: 1 },
        at: { type: 'integer', minimum: 0 },
        payload: true,
      },
    },
  },
} as const;

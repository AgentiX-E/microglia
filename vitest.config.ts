import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // One library, one namespace, module subpaths. Longest key first: Vite rewrites
    // by prefix, so `.../memory` has to win over the package root and `.../memory/node`
    // over `.../memory`, or the rewrite produces a path that does not exist.
    alias: [
      { find: '@agentix-e/microglia/memory/node', replacement: here('./packages/microglia/src/memory/node.ts') },
      { find: '@agentix-e/microglia/memory', replacement: here('./packages/microglia/src/memory/index.ts') },
      { find: '@agentix-e/microglia/distill', replacement: here('./packages/microglia/src/distill/index.ts') },
      { find: '@agentix-e/microglia/apply', replacement: here('./packages/microglia/src/apply/index.ts') },
      { find: '@agentix-e/microglia/capture', replacement: here('./packages/microglia/src/capture/index.ts') },
      { find: '@agentix-e/microglia/transport', replacement: here('./packages/microglia/src/transport/index.ts') },
      { find: '@agentix-e/microglia/protocol', replacement: here('./packages/microglia/src/protocol/index.ts') },
      { find: '@agentix-e/microglia/evaluator', replacement: here('./packages/microglia/src/evaluator/index.ts') },
      { find: '@agentix-e/microglia/browser', replacement: here('./packages/microglia/src/browser/index.ts') },
      { find: '@agentix-e/microglia/sql', replacement: here('./packages/microglia/src/sql/index.ts') },
      { find: '@agentix-e/microglia/store', replacement: here('./packages/microglia/src/store/index.ts') },
      { find: '@agentix-e/microglia/control-plane', replacement: here('./packages/microglia/src/control-plane/index.ts') },
      { find: '@agentix-e/microglia/eval', replacement: here('./packages/microglia/src/eval/index.ts') },
      // The `-ui` and `-server` specifiers share the SDK's prefix, so they must come before the package root
      // or the rewrite turns `@agentix-e/microglia-ui/agui` into `packages/microglia/src/index.ts/agui`.
      { find: '@agentix-e/microglia-ui/agui', replacement: here('./packages/ui/src/agui.ts') },
      { find: '@agentix-e/microglia-ui/a2ui', replacement: here('./packages/ui/src/a2ui.ts') },
      { find: '@agentix-e/microglia-ui/catalog', replacement: here('./packages/ui/src/catalog.ts') },
      { find: '@agentix-e/microglia-ui/openui', replacement: here('./packages/ui/src/openui.ts') },
      { find: '@agentix-e/microglia-ui', replacement: here('./packages/ui/src/index.ts') },
      { find: '@agentix-e/microglia-server/storage', replacement: here('./packages/server/src/storage/index.ts') },
      { find: '@agentix-e/microglia-server/stores', replacement: here('./packages/server/src/stores/index.ts') },
      { find: '@agentix-e/microglia-server', replacement: here('./packages/server/src/index.ts') },
      { find: '@agentix-e/microglia', replacement: here('./packages/microglia/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    // A cap, not a tuning knob. Vitest defaults to one worker per core, and the pool's `onTaskUpdate`
    // heartbeat RPC times out when more than one worker reports progress during a loaded four-core CI
    // run — every test still passes, but the run exits 1 with "Unhandled Errors". A gate that fails for
    // a scheduling reason is a gate people re-run until it passes, which is a gate nobody reads. First
    // capped at 8 when 5,830 tests tripped it on a 32-core host; R280 (7,524 tests) capped it at 2 on a
    // four-core CI runner; R386 (11,212 tests, 547 files) tripped it again at 2, with all 547 files and
    // 11,209 tests green and only the heartbeat timeout failing the run. The cap is now 1: the only
    // concurrency at which no second worker can collide with the RPC, and the full suite still fits the
    // CI job timeout. The trade is wall-clock time, never coverage: every test and every gate still runs.
    maxWorkers: 1,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['packages/*/src/**/*.ts'],
      exclude: [
        '**/__tests__/**',
        '**/index.ts',
        '**/*.d.ts',
        // Declaration-only modules: they compile to an empty export and have no
        // branches to cover. Counting them would dilute the number, not measure it.
        '**/types.ts',
        '**/port.ts',
        '**/options.ts',
        '**/bench/**',
        // CLI entrypoints: top-level await that writes an artefact and exits. The
        // logic they call lives in the package and is covered there.
        '**/bin/**',
        // The package's command entrypoint (`src/cli.ts`) is a process boundary; all of its logic is
        // in `eval/lane-eval.ts`, which is covered to 100%.
        '**/cli.ts',
      ],
      thresholds: {
        // Every dimension is held to the same bar. A branch that cannot be
        // reached is removed or refactored, not exempted: the four that remain
        // are removed or documented beside the code they live in with the reason
        // each is unreachable, so the number is explained rather than tolerated.
        lines: 95,
        functions: 95,
        branches: 95,
        statements: 95,
      },
    },
  },
});

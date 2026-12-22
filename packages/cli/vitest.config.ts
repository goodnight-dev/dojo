import type { ViteUserConfig } from 'vitest/config';
import { defineConfig } from 'vitest/config';

// The package's test script runs Vitest in this directory, and a run from the
// repository root runs this config as one of its projects.
const config: ViteUserConfig = defineConfig({
  test: {
    // Every source file counts, tested or not. The thresholds are what the
    // tests covered when the gate came in, rounded down to a whole percent.
    // Raise them as the tests cover more; never lower them.
    coverage: {
      include: ['src/**/*.ts'],
      provider: 'v8',
      reporter: [['text', { skipFull: true }]],
      thresholds: { branches: 73, functions: 80, lines: 72, statements: 72 },
    },
    // A test that asserts nothing while it runs fails. A test of types alone
    // goes in a `*.test-d.ts` file, which `tsc` checks and Vitest does not run.
    expect: { requireAssertions: true },
    // Before each test, mocks are reset and spies restored to their real
    // implementations.
    mockReset: true,
    restoreMocks: true,
    // Files, and the tests in each, run in a random order, so that no test
    // relies on what another leaves behind. A run prints its seed, and
    // --sequence.seed replays that order.
    sequence: { shuffle: { files: true, tests: true } },
    // A test that writes to the console fails; the file says why.
    setupFiles: ['test/fail-on-console.ts'],
    // Before each test, stubbed environment variables and globals are put
    // back.
    unstubEnvs: true,
    unstubGlobals: true,
  },
});

export default config;

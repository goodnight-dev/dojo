import { configDefaults, defineConfig } from 'vitest/config';

// pnpm run test runs Vitest inside each package, but a run from the
// repository root collects test files from the whole tree. Leave out the
// local directories: .claude/ holds tool state, including git worktrees that
// are full checkouts of this repository; .planning/ holds planning notes;
// .tmp/ holds temporary output.
export default defineConfig({
  test: {
    exclude: [
      ...configDefaults.exclude,
      '**/.claude/**',
      '**/.planning/**',
      '**/.tmp/**',
    ],
  },
});

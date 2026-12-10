import { defineConfig } from 'vitest/config';

// pnpm run test runs Vitest inside each package, with the package's own
// config. A run from the repository root runs the same packages with the same
// configs, coverage aside: Vitest sets it for a whole run, so only a package's
// own run checks it against that package's thresholds. Naming the packages
// also keeps the run out of the local directories: .claude/ holds tool state,
// including git worktrees that are full checkouts of this repository;
// .planning/ holds planning notes; .tmp/ holds temporary output.
export default defineConfig({
  test: {
    projects: ['packages/*'],
  },
});

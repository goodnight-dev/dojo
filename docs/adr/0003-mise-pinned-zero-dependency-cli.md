# 0003. A mise-pinned, zero-dependency CLI

- Status: Accepted
- Date: 2026-11-27

## Context

Grading only means something if it is reproducible: the same solution
must be judged against the same interpreter versions on every machine
and in CI. Separately, the `dojo` CLI is the tool you reach for
constantly, so it should be trivial to run and cheap to trust.

## Decision

We will pin the runtimes and keep the CLI dependency-free:

- Runtime versions (node, python, perl) are pinned in `mise.toml`, the
  single source of truth. The grader resolves `mise env -J` at the
  repository root and spawns interpreters with that environment, so a
  temporary working directory still gets the pinned versions.
- The CLI has zero runtime dependencies. In development it runs from
  source on Node's native TypeScript (`node packages/cli/src/cli.ts`,
  no build step); `tsdown` builds the publishable binary.

## Consequences

Grading is reproducible across machines and CI, which installs the
same versions from `mise.toml`. The CLI runs with no install and no
build in development, and carries no third-party runtime supply-chain
surface. The costs: contributors need mise, and running from source
requires a Node version new enough to execute TypeScript directly.

## Alternatives considered

- **Document versions in the README.** Drifts from reality and is not
  enforced.
- **Docker for everything.** Reproducible, but a heavier inner loop
  for a tool meant to be run constantly.
- **A TypeScript runtime or bundler in development** (ts-node, tsx).
  Adds a dependency and a step to what Node now does natively.

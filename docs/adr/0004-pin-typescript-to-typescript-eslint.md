# 0004. Pin TypeScript to what typescript-eslint supports

- Status: Accepted
- Date: 2026-11-27

## Context

dojo's TypeScript lint story is type-aware and strict: it leans on
`typescript-eslint`'s `strictTypeChecked` rules, which require the
TypeScript compiler. `typescript-eslint` supports a bounded range of
TypeScript versions. As of November 2026 the latest TypeScript is 7
(the Go-based compiler), but the current `typescript-eslint` (8.74)
supports only `<6.1.0`. Adopting the newest TypeScript would mean
giving up type-aware linting.

## Decision

We will pin TypeScript to the newest version `typescript-eslint`
supports — `~6.0.3` today — and bump it only once `typescript-eslint`
adds support for the next TypeScript. Check the `typescript-eslint`
support matrix before upgrading TypeScript.

## Consequences

The lint story stays type-aware and strict, which is the point. In
exchange we forgo the latest TypeScript until the lint toolchain
catches up. Writing the pin down here keeps it from looking like
neglect: it is a deliberate trade-off, not a stale dependency.

## Alternatives considered

- **Upgrade to TypeScript 7 now.** Would drop type-aware linting until
  `typescript-eslint` supports 7, losing the strict lint story the
  project values.
- **Run two TypeScript versions**, one for the build and one for lint.
  Added complexity and a split source of truth for little gain.

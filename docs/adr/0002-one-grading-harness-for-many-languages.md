# 0002. One grading harness for many languages

- Status: Accepted
- Date: 2026-11-27

## Context

dojo is polyglot (TypeScript, Python, and Perl today, more later). A
kata is authored once and solved in several languages, and every
language's answer must be graded by the same standard. A separate
harness per language would duplicate effort, drift over time, and make
it hard to say an answer is "correct" in a way that means the same
thing across languages.

## Decision

We will grade every language with a single harness, built on two
ideas:

- **Kind.** Each kata declares a `kind` that defines how it is run and
  graded. `stdio` katas read input and write output, graded by
  byte-comparing stdout to golden files. `http` katas start a server
  and are graded by a shared suite. New grading styles are new kinds.
- **Convention.** Each language solution exposes a standard entrypoint
  (`solution.ts` / `solution.py` / `solution.pl`), which the
  scaffolder writes, so the harness runs and grades all of them the
  same way.

Interpreters are spawned on the mise-pinned toolchain (see
[0003](0003-mise-pinned-zero-dependency-cli.md)).

## Consequences

Adding a language is a runner entry plus a scaffold template; adding a
grading style is a new kind. Byte-exact stdout comparison is
language-agnostic and unambiguous. The costs: solutions must follow
the entrypoint convention, and `stdio` grading sees only stdout and
exit status, so a kata's finer constraints — such as the second IO
kata's "no argument → stderr and a non-zero exit" rule — need either a
matching case in the acceptance spec or a different kind.

## Alternatives considered

- **Per-language test frameworks as the grader** (Vitest, pytest,
  Test2). Idiomatic within a language, but "passing" would mean
  something different in each, and cross-language katas could not
  share one acceptance spec.
- **A grading plugin per language.** More code and more drift than a
  shared harness driven by kind and convention.

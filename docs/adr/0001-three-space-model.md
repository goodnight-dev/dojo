# 0001. The three-space model

- Status: Accepted
- Date: 2026-11-27

## Context

dojo is a tool for deliberate practice. Three different kinds of
artifact live in the repository: the authored prompts (shared across
languages), the throwaway attempts made while practicing, and the
canonical answers worth keeping. Each wants different handling.
Prompts are a stable source of truth. Attempts are disposable and
should be redoable from a blank slate as often as you like. Canonical
answers are committed, reviewed, and verified. Keeping all three in
one place would conflate "the problem", "my current attempt", and "the
reference solution", and would make a clean redo impossible.

## Decision

We will separate the repository into three spaces:

- `katas/` — authored prompts, fixtures, and acceptance specs. The
  source of truth; committed and shared by every language.
- `solutions/` — canonical, verified answers. Committed and checked in
  CI; a progress-independent answer key.
- `mat/` — the scratch training area where attempts are scaffolded and
  solved. Git-ignored, so redoing a kata starts from a clean slate.

A `promote` step copies a passing `mat/` attempt into `solutions/`.

## Consequences

Practice is repeatable: `mat/` can be wiped and a kata redone without
touching the prompt or the reference. `solutions/` is an answer key,
not a progress marker, so tooling that walks the curriculum ignores
it. Prompts are authored once and reused across languages. The cost is
a third directory and an explicit promote step to move a finished
attempt from scratch into the committed record.

## Alternatives considered

- **One `solutions/` directory, no scratch space.** Practicing would
  overwrite the reference, and a clean redo would mean deleting your
  own prior answer; it conflates practice with the answer key.
- **A branch or worktree per attempt.** Heavier to manage than a
  git-ignored directory, and it scatters practice across refs.

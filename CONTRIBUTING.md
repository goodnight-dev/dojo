# Contributing to dojo

Thanks for your interest in dojo. Contributions are welcome — new
katas, additional language solutions, and improvements to the CLI and
grading harness.

By participating you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Getting set up

dojo pins its runtimes with [mise](https://mise.jdx.dev) and manages
each language's tooling from a committed lockfile.

```sh
mise install                      # node, python, perl (see mise.toml)
pnpm install                      # TypeScript tooling and the CLI
uv sync                           # Ruff and mypy
cpan -T Carton && carton install  # perlcritic, perltidy (into local/)
eval "$(dojo activate)"           # put the pinned tools on your PATH
```

`dojo` runs straight from source — `pnpm dojo <args>` or
`node packages/cli/src/cli.ts <args>`. See the
[README](README.md#running-the-cli) for a `dojo` shell function and
tab completion.

## The practice loop

`dojo next` walks the curriculum and stops at the next kata to solve;
solve it in `mat/`, then `dojo grade <kata-id>`, then `dojo next`
again. The [README](README.md#the-practice-loop) has the full loop.

## Authoring a kata

A kata lives in `katas/<NN-chapter>/<NN-kata>/` and is authored once
for every language:

- `kata.md` — front matter (`title`, `kind`, `belt`, `topics`,
  `languages`, ...) and the required sections: Problem, Constraints,
  Examples, Acceptance Criteria.
- `acceptance.json` — the grading spec for the kata's `kind`: `cases`
  for `stdio`, with a `mode` when they take an input, and request and
  response `cases` for `http`.
- `fixtures/` — the input and golden-output files the cases reference,
  and the directory trees they start from or expect.

Validate it with `dojo validate <kata-id>` and preview it with
`dojo show <kata-id>`. Numbering both the chapter and the kata keeps
the tree in curriculum order.

The [authoring guide](docs/authoring.md) holds the conventions every
kata follows: belts, how a kata's program behaves as a command-line
tool, the rules that keep byte-exact grading fair across languages,
and every option an acceptance spec can set.

## Adding a solution

Solutions are grown in the scratch area and promoted once they pass:

1. `dojo new <kata-id>` scaffolds a `mat/` attempt per language.
2. Solve it under `mat/<kata-id>/<lang>/`.
3. `dojo grade <kata-id>` runs it against the acceptance spec on the
   pinned toolchain.
4. `dojo promote <kata-id>` copies a passing attempt into
   `solutions/`.

Aim for idiomatic, modern, readable code in each language — the
reference answers are meant to be read.

## Style and checks

Every language is held to a strict, modern bar, enforced on commit by
[lefthook](https://lefthook.dev):

- **TypeScript** — ESLint (type-aware, strict) and Prettier.
- **Python** — Ruff (lint and format) and mypy `--strict`.
- **Perl** — perlcritic and perltidy.

Run `dojo lint` and `dojo format` yourself, or `pnpm run check` for
the Prettier check and the TypeScript lint, typecheck, and tests;
lefthook also runs `pnpm run check` before every push. The scratch
area is held to the same bar as committed code: `dojo lint` checks the
attempts in `mat/`, as does ESLint in an editor. `pnpm run check`
leaves them out, since a CI checkout has none and an attempt in
progress should not block a push.

The workflows in `.github/workflows/` and Dependabot's config have no
hook. CI's `workflows` job checks them with actionlint, which also
runs shellcheck on the scripts in `run` steps, and with zizmor at its
strictest persona, `auditor`, which looks for security problems. To
run both by hand, with Docker running and the GitHub CLI signed in:

```sh
GH_TOKEN="$(gh auth token)" uvx zizmor@1.33.1 --persona auditor --strict-collection .
docker run --rm -v "$PWD:/repo:ro" -w /repo \
  rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667 -color
```

zizmor reads its settings from `.github/zizmor.yml`. Without a token
it skips its online audits, such as the one that checks each pinned
commit against the version in its comment. The commands use the
versions the job runs; change them here when it moves to new ones.

Every rule is an error, and a finding fails the check. Among them: no
function, sub, or module body over a cyclomatic complexity of 10; in
TypeScript, no block nested more than three deep and no callback more
than four; and, in TypeScript and Perl, no number but -1, 0, and 1
without a name (a constant, or the key of an object). When a rule is
wrong for one place, break it at that site alone:

- In TypeScript, an ESLint directive covers one line or one function,
  never a file, names the rule, and says why after `--`.
- Ruff and perlcritic cannot require a reason, so a comment beside the
  `# noqa: <code>` or `## no critic (<policy>)` says why.
- In a workflow, a zizmor finding is ignored on the line it reports,
  with `# zizmor: ignore[<audit>]` and the reason after it in the same
  comment, never in `.github/zizmor.yml`, where the reason would sit
  away from the line.
- Performance is a reason; such an override cites the benchmark.

Turning a rule off for the whole repository, or narrowing where it
applies, is the maintainer's decision, and its reason goes in the
config beside the rule.

TypeScript code awaits nothing inside a loop. Independent work runs at
once, with `Promise.all`; work whose order is the point, such as
grading one case at a time, goes through `inSequence` or
`allInSequence` in `packages/cli/src/sequence.ts`.

Tests run in a random order, and before each test every mock is reset
and every stubbed global and environment variable put back, so no test
relies on another. A run prints its seed; Vitest's `--sequence.seed`
replays that order. A test that writes to the console fails: the CLI
writes through `process.stdout` and `process.stderr`, so a test that
expects console output mocks the method it checks.

The tests also measure coverage, and the check fails when it falls
below the thresholds in `packages/cli/vitest.config.ts`. Those rise as
the tests cover more and are never lowered.

## Commits

Commits follow
[Conventional Commits](https://www.conventionalcommits.org) and are
checked by commitlint (for example `feat:`, `fix:`, `docs:`, `ci:`).
Keep each commit focused.

## Submitting changes

Work on a branch and open a pull request against `main`. CI runs a
lane per language, a grading job, and a check of the workflows (see
the [README](README.md#continuous-integration)); keep it green. The
pull request template lists the checks to confirm before you ask for
review.

Pull requests merge with a merge commit, the only method this
repository allows, so every commit on the branch lands on `main` as it
is: keep each one clean. A ruleset on `main` enforces the rest, with
no bypass:

- Every commit is signed, and GitHub shows it as **Verified** (see
  [Signing commits](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits)).
- The five CI jobs, `typescript`, `python`, `perl`, `grade`, and
  `workflows`, pass on a branch that is up to date with `main`.
- Every review thread is resolved.

GitHub requests a review from the maintainer, the code owner of every
path in `.github/CODEOWNERS`, when a pull request opens. The ruleset
does not require that review.

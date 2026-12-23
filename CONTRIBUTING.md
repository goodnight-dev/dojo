# Contributing to dojo

Thanks for your interest in dojo. Contributions are welcome — new
katas, additional language solutions, and improvements to the CLI and
grading harness.

By participating you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Getting set up

dojo pins its runtimes with [mise](https://mise.jdx.dev) and manages
each language's tooling from a committed lockfile, at the versions CI
installs (see [Pinned tools](#pinned-tools)). Run these in a shell
where mise is active, so that `perl` is the pinned one:

```sh
mise install                      # node, python, uv, perl (see mise.lock)
pnpm install                      # TypeScript tooling and the CLI
uv sync                           # Ruff and mypy
# Carton, at the versions in .github/carton.cpanfile, by a pinned cpm
mkdir -p .tmp
curl -fsSL --proto '=https' -o .tmp/cpm \
  https://raw.githubusercontent.com/skaji/cpm/bcd4a1072bea4b21f8424eca574b81f627ccd18b/cpm
echo '7375479d039ed1fc97e79e6a333b72e5536247d6fd52ca7e2aac16b0142da959  .tmp/cpm' |
  shasum -a 256 -c &&
  (cd .github && perl ../.tmp/cpm install --global --cpanfile carton.cpanfile)
carton install                    # perlcritic, perltidy (into local/)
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
- **JSON, Markdown, and the manifests** — ESLint and Prettier.
- **Python** — Ruff (lint and format) and mypy `--strict`.
- **Perl** — perlcritic and perltidy.

Run `dojo lint` and `dojo format` yourself, or `pnpm run check` for
the Prettier check, ESLint, the typecheck, knip, and the tests;
lefthook also runs `pnpm run check` before every push. The scratch
area is held to the same bar as committed code: `dojo lint` checks the
attempts in `mat/`, as does ESLint in an editor. `pnpm run check`
leaves them out, since a CI checkout has none and an attempt in
progress should not block a push.

The typecheck covers every TypeScript and JavaScript file. The root's
`tsconfig.json` takes in what no package's does: the TypeScript
solutions, and the JavaScript configs at the root, which tsc checks
under `checkJs` with the types their JSDoc comments give.

ESLint lints the JSON files, the Markdown, each `package.json`, and
`pnpm-workspace.yaml` with every rule of `@eslint/json`,
`@eslint/markdown`, `eslint-plugin-package-json`, and
`eslint-plugin-pnpm`, and with every unicorn rule for JSON and
Markdown; the config names each exception with its reason. So a
manifest takes its versions from the catalog in `pnpm-workspace.yaml`,
a fence names its language, and the workspace file keeps the install
guards. The fixtures under `katas/**/fixtures/` and
`packages/cli/test/fixtures/`, which grading and the tests read byte
for byte, are left out, as Prettier leaves them.

knip reports a file that nothing imports, an export that no other
module uses, a dependency that nothing needs or one used but not
listed, and an import cycle, with every issue type it has
(`knip.config.ts`). The grader runs each TypeScript solution's
`solution.ts`, which nothing imports, so the config names it as the
solution's entry. A hint about the config fails the run as a finding
does. CI runs knip in a job of its own.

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
TypeScript, no block nested more than three deep, no callback more
than four, no function with more than three parameters (one that needs
more takes an object, which counts as one), no parameter or declared
type that is not read-only all the way down (a list a function adds to
takes a type that offers only that, such as `ErrorList`), and no type
assertion but `as const`; in Python, no function with more than three
positional parameters (the rest are keyword-only, after `*`); and, in
TypeScript and Perl, no number but -1, 0, and 1 without a name (a
constant, or the key of an object). When a rule is wrong for one
place, break it at that site alone:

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

A TODO names the issue that tracks it, as in `TODO(#123)`; a bare one
fails the check in TypeScript and Python alike. ESLint applies this to
any comment line that mentions TODO, FIXME, or XXX, even in passing.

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

A test that asserts nothing while it runs fails too, so an `expect` in
a callback that never ran cannot pass unnoticed. A test that checks
only types goes in a `*.test-d.ts` file beside the others, which `tsc`
checks and Vitest does not run.

The tests also measure coverage, and the check fails when it falls
below the thresholds in `packages/cli/vitest.config.ts`. Those rise as
the tests cover more and are never lowered.

## Pinned tools

CI installs every tool at an exact version, from a lockfile or checked
by a hash, and the commands under [Getting set up](#getting-set-up)
install the same versions locally. A pin moves by hand, and only to a
release at least three days old, the window the lockfiles and
Dependabot keep:

- **mise**: the `version` of the six `mise-action` steps in
  `.github/workflows/ci.yml`, which move together. The action checks
  what it downloads against mise's signed release manifest. Match it
  locally with `mise self-update <version>`.
- **Node, Python, uv, and Perl**: `mise.toml` and `mise.lock`, which
  records each release with its download URL and checksum for macOS on
  Apple silicon and for CI's Linux. `mise lock --bump` moves Node,
  Python, and Perl to their newest releases old enough for the window
  (`minimum_release_age`). uv is an exact version: change it in
  `mise.toml`, then run `mise lock`. Then `mise install` installs the
  new releases.
- **pnpm**: `packageManager` in `package.json`, which
  `pnpm/action-setup` reads.
- **cpm**: `CPM_URL`, a commit of skaji/cpm, and its `CPM_SHA256`, in
  the `perl` and `grade` jobs and in the commands above, which all
  move together.
- **Carton**: `.github/carton.cpanfile`, with Carton and each
  distribution it needs at an exact version. To move it, install the
  new Carton into an empty directory, as in
  `perl .tmp/cpm install -L <dir> --home <dir> Carton@<version>`, and
  pin every distribution cpm installs there.
- **The packages**: `pnpm-lock.yaml` and `uv.lock`, which Dependabot
  moves each week, and `cpanfile.snapshot`, which `carton update`
  moves by hand, since Dependabot has no CPAN support.

## Commits

Every change starts from an issue: open one, or take one that is
already open, before the work begins. Work on a branch named
`<type>/<N>-<slug>`, where `<type>` is the Conventional Commits type
and `<N>` is the issue's number, such as `fix/50-closed-reader`.

Commits follow
[Conventional Commits](https://www.conventionalcommits.org) (for
example `feat:`, `fix:`, `docs:`, `ci:`), and each one ends with a
trailer that references its issue, in lowercase:

```text
refs: #50
```

A header is at most 72 characters, and a blank line separates it from
the body and the body from the trailer. The `commit-msg` hook checks
all of this with commitlint, and so does CI's `commits` job, for every
commit a pull request adds. Dependabot's own commits, merges, reverts,
and `fixup!` commits are exempt. commitlint reads any body line that
starts with a word and a colon as a trailer, so wrap such a line
another way. Keep each commit focused.

A pull request closes its issue: its description says `Closes #50`, or
`Fixes #50` for a bug, so the issue closes when the pull request
merges. A commit only references the issue.

## Submitting changes

Work on a branch and open a pull request against `main`. CI runs a
lane per language, a grading job, a check of the workflows, and, on a
pull request, a check of its commit messages (see the
[README](README.md#continuous-integration)); keep it green. The pull
request template lists the checks to confirm before you ask for
review.

Pull requests merge with a merge commit, the only method this
repository allows, so every commit on the branch lands on `main` as it
is: keep each one clean. A ruleset on `main` enforces the rest, with
no bypass:

- Every commit is signed, and GitHub shows it as **Verified** (see
  [Signing commits](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits)).
- The six CI jobs, `typescript`, `python`, `perl`, `grade`,
  `workflows`, and `commits`, pass on a branch that is up to date with
  `main`.
- Every review thread is resolved.

GitHub requests a review from the maintainer, the code owner of every
path in `.github/CODEOWNERS`, when a pull request opens. The ruleset
does not require that review.

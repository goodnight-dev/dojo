# dojo

A polyglot code-kata system. Prompts are authored once and solved in
multiple languages against a shared, language-agnostic grading
harness. The current languages are TypeScript, Python, and Perl.

The point is deliberate practice: author a kata, solve it from a blank
slate as many times as you like, and promote a passing attempt to a
canonical solution.

[![CI](https://github.com/goodnight-dev/dojo/actions/workflows/ci.yml/badge.svg)](https://github.com/goodnight-dev/dojo/actions/workflows/ci.yml)

## How it works

- **`katas/`** holds the authored prompts (the source of truth). Each
  kata owns its prompt, fixtures, acceptance suite, and optional
  service definitions, and is shared across every language.
- **`solutions/`** holds canonical, verified solutions. This is the
  committed record of completed katas.
- **`mat/`** is the scratch training area where attempts are
  scaffolded and solved. It is git-ignored; redoing a kata starts from
  a clean mat.

Two ideas let one harness grade several languages:

1. **Kind.** Every kata declares a `kind` that defines how it is run
   and graded. `stdio` katas read input and write output, graded by
   comparing output to golden files. `http` katas start a server and
   are graded by a shared suite.
2. **Convention.** Because the CLI scaffolds each solution, every
   language exposes a standard entrypoint, so the harness runs and
   grades all of them the same way.

A kata is identified by its path, for example `01-io/01-read-a-file`.
Chapters and katas are numbered so the layout sorts in curriculum
order; cross-cutting `topics` and a `belt` difficulty live in each
kata's front matter.

## Repository layout

```text
katas/      authored prompts, fixtures, acceptance suites
solutions/  canonical, verified solutions (committed)
mat/        scratch attempts (git-ignored)
packages/   workspace packages, including the dojo CLI
docs/       architecture decision records and kata catalog
```

## Toolchain

Runtime versions, and uv's, are pinned in `mise.toml`, at the exact
releases and checksums in `mise.lock`; install them with
`mise install`. If you do not have mise yet, see
<https://mise.jdx.dev>.

| Concern       | TypeScript            | Python          | Perl                      |
| ------------- | --------------------- | --------------- | ------------------------- |
| Dependencies  | [pnpm] workspace      | [uv]            | [cpanfile] + [Carton]     |
| Lint / format | [ESLint] + [Prettier] | [Ruff]          | [perlcritic] + [perltidy] |
| Types         | tsc (strict)          | [mypy] (strict) | —                         |
| Test          | [Vitest]              | [pytest]        | [Test2::Suite]            |

Shared tooling: [mise] for runtime versions, [Docker] Compose for kata
services, and commitlint with [lefthook] for commit hygiene.

### Dev tooling

Linters and formatters are pinned per language so every clone runs the
same versions:

- **TypeScript** — `pnpm install` (ESLint, Prettier, and tsc come from
  the committed lockfile).
- **Python** — `uv sync` installs Ruff and mypy into `.venv` from
  `uv.lock`; run them with `uv run` (for example `uv run ruff check`).
- **Perl** — install Carton once, at the versions CI uses, as
  [CONTRIBUTING](CONTRIBUTING.md#getting-set-up) shows, then
  `carton install` reads `cpanfile` and `cpanfile.snapshot` into
  `local/`; run tools with `carton exec` (for example
  `carton exec perlcritic`).

### Running the CLI

During development `dojo` runs straight from source on Node's native
TypeScript, with no build step: use `pnpm dojo <args>` from the repo
root, or `node packages/cli/src/cli.ts <args>`.

Shell completion, and anything else that calls `dojo` by name, needs a
real `dojo` command. The quickest way is a shell function pointing at
your clone:

```sh
dojo() { node /path/to/dojo/packages/cli/src/cli.ts "$@"; }
```

Use a function rather than an alias, so it resolves inside completion.
For a built binary instead, run `pnpm build` and `pnpm add -g .` from
`packages/cli/`. Every subcommand operates on the repository it is run
inside.

### The practice loop

Day to day, let the CLI walk you through the curriculum:

1. `dojo next` points at the next kata to work on. It walks katas in
   order and stops at the first unstarted one (scaffolding a fresh
   attempt in `mat/`) or the first started attempt that does not yet
   pass.
2. Solve it in `mat/<kata-id>`, then `dojo grade <kata-id>` to check
   it (run bare `dojo grade` to grade every attempt at once).
3. Run `dojo next` again to move on.

`solutions/` is a canonical answer key, not a progress marker, so the
loop ignores it; a kata is done for the day when its mat attempt
passes. Use `dojo next --skip` to scaffold the next untouched kata
without first finishing the current one, and `dojo promote <kata-id>`
to capture a passing attempt as the canonical solution.

To practice closed-book, `dojo show <kata-id> --closed` prints a kata
without its References and Stretch Goals, and
`dojo new <kata-id> --bare` gives each entrypoint only its header
comment, leaving the rest to memory, an http kata's server included.
`dojo new` never overwrites an attempt, so to redo a kata you have
passed, clear it first with `dojo clean <kata-id>`.

Grade results are cached under `.dojo/` (git-ignored), keyed on each
attempt's file times, so `dojo next` re-grades only attempts you have
changed. `dojo clean [kata-id]` removes mat attempts (one kata, or
all) and clears their cached results; because mat is scratch with no
recovery, it asks before deleting unless you pass `--force`.

### Activating the toolchain

`dojo grade` runs each attempt on the versions pinned in `mise.toml`
and `mise.lock`, resolved from the repository config regardless of
your working directory, so grading never depends on whichever `node`,
`python`, or `perl` is first on your PATH.

To point your own shell at the same pinned tools, activate mise:

```sh
eval "$(dojo activate)"
```

The shell is inferred from `$SHELL`; pass one explicitly if needed,
for example `dojo activate zsh`. It is a thin wrapper over
`mise activate`.

### Tab completion

Complete kata ids on the command line (`dojo grade 01` then Tab ->
`01-io/...`):

```sh
eval "$(dojo completions zsh)"
```

Supports zsh and bash (inferred from `$SHELL`, or pass one:
`dojo completions bash`); add the line to your shell rc to make it
stick. It completes the kata-id argument of `grade`, `show`,
`validate`, `new`, and `promote` by calling `dojo list --ids`.

[mise]: https://mise.jdx.dev
[pnpm]: https://pnpm.io
[uv]: https://docs.astral.sh/uv/
[cpanfile]: https://metacpan.org/pod/cpanfile
[Carton]: https://metacpan.org/pod/Carton
[ESLint]: https://eslint.org
[Prettier]: https://prettier.io
[Ruff]: https://docs.astral.sh/ruff/
[perlcritic]: https://metacpan.org/pod/Perl::Critic
[perltidy]: https://metacpan.org/pod/Perl::Tidy
[mypy]: https://mypy-lang.org
[Vitest]: https://vitest.dev
[pytest]: https://docs.pytest.org
[Test2::Suite]: https://metacpan.org/pod/Test2::Suite
[Docker]: https://docs.docker.com/compose/
[lefthook]: https://lefthook.dev

## Continuous integration

GitHub Actions runs seven jobs in parallel on every pull request, and
the first six on every push to `main` as well. One per language, knip,
and a grading job run on the runtimes pinned in `mise.toml` and
`mise.lock`; the sixth checks the workflow files, and the seventh the
commit messages:

- **typescript** installs the workspace, then runs Prettier, ESLint,
  tsc, Vitest with its coverage gate, the tests again on Node 24 (the
  oldest release the `engines` field allows), and the `tsdown` build.
- **knip** reports the files, exports, and dependencies that nothing
  uses, and import cycles, across the TypeScript workspace.
- **python** runs `ruff check`, `ruff format --check`, and
  `mypy --strict`.
- **perl** runs `perlcritic` and a `perltidy` check through [Carton].
- **grade** verifies the canonical answers with the same harness the
  practice loop uses (`dojo grade --solutions`), so every committed
  solution still passes its kata.
- **workflows** checks the workflow files and Dependabot's config with
  actionlint, which also runs shellcheck on the scripts in `run`
  steps, and with zizmor at its strictest persona, which looks for
  security problems.
- **commits** runs commitlint over every commit a pull request adds,
  with the config the `commit-msg` hook uses, so each commit needs its
  `refs: #N` trailer even when it was made without the hook.

The language jobs, knip, and the commits check hold the same bar as
the git hooks, so a clean local commit is a clean CI run. The
workflows check has no hook;
[CONTRIBUTING](CONTRIBUTING.md#style-and-checks) gives the commands
that run it by hand.

## Status

Working, and in active development. The CLI drives the whole authoring
and practice loop — author, scaffold, solve, grade, and promote —
across TypeScript, Python, and Perl on a mise-pinned toolchain. Two
grading kinds exist: `stdio`, which checks byte-exact output, exit
codes, and error conditions, and `http`, which starts the solution as
a server on an assigned port and checks each response's status,
headers, and body. A case can also set environment variables and its
own time limit, check help text for required pieces, and compare JSON
as values. It can start from a tree of files, check the tree a tool
leaves behind, and run a tool several times in the same directory. CI
runs a lint-and-type-check lane per language, a job that grades every
committed solution, and a check of the workflow files. The first I/O
katas are solved and promoted in all three languages. The command-line
(`02-cli`), text (`03-text`), find (`05-find`), and file operations
(`06-file-ops`) chapters are open, and the HTTP server chapter
(`11-serve`) starts with a hello-server kata; more katas are next.

## License

[MIT](LICENSE)

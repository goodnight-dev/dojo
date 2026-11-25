# dojo

A polyglot code-kata system. Prompts are authored once and solved in
multiple languages against a shared, language-agnostic grading
harness. The current languages are TypeScript, Python, and Perl.

The point is deliberate practice: author a kata, solve it from a blank
slate as many times as you like, and promote a passing attempt to a
canonical solution.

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

```
katas/      authored prompts, fixtures, acceptance suites
solutions/  canonical, verified solutions (committed)
mat/        scratch attempts (git-ignored)
packages/   workspace packages, including the dojo CLI
docs/       architecture decision records and kata catalog
```

## Toolchain

Runtime versions are pinned in `mise.toml`; install them with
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
- **Perl** — install Carton once with `cpan -T Carton`, then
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
For a built binary instead, run `pnpm build` and `pnpm link --global`
from `packages/cli/`. Every subcommand operates on the repository it
is run inside.

### Activating the toolchain

`dojo grade` runs each attempt on the versions pinned in `mise.toml`,
resolved from the repository config regardless of your working
directory, so grading never depends on whichever `node`, `python`, or
`perl` is first on your PATH.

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

## Status

Early scaffolding. The repository foundation and toolchain are in
place; the CLI and the first katas are under construction.

## License

[MIT](LICENSE)

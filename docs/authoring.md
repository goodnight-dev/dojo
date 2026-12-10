# Authoring katas

These conventions keep the katas consistent with one another and fair
to every language. The mechanics of adding a kata (its files,
`dojo validate`, `dojo show`) are in
[CONTRIBUTING](../CONTRIBUTING.md#authoring-a-kata).

## What the katas are for

The curriculum builds one skill: writing a quick command-line tool
from memory in TypeScript, Python, or Perl, with only the standard
library. Chapters follow how often a tool needs a skill: streams,
arguments, text, structured data, the filesystem, processes,
encodings, and the network. Each chapter is a run of short drills, one
operation each, that ends in a small, complete tool.

## Belts

A kata's `belt` says how big it is. Its `estimate` is how long a solve
in one language should take once the skill is familiar.

| Belt   | Shape                                                     | Estimate |
| ------ | --------------------------------------------------------- | -------- |
| white  | one standard-library operation                            | 10–15m   |
| yellow | an operation plus validation, error exits, or a few flags | 15–20m   |
| orange | a small algorithm or format detail                        | 20–30m   |
| green  | a complete small tool, usually a chapter's last kata      | 30–45m   |
| blue   | a tool with one hard concern, such as atomic changes      | 45–60m   |
| purple | a tool that draws on several chapters                     | 60–90m   |
| brown  | a format or protocol built from its specification         | 60–120m  |
| black  | a tool hardened against hostile input and resource limits | 90m+     |

## Standard library first

- Every kata is solvable with each language's standard library; for
  Perl, that means its core modules.
- A kata may sanction a third-party module only when a language has no
  reasonable standard-library answer. It names the module in `kata.md`
  and in the scaffolded manifest. `HTTP::Daemon` for Perl servers is
  the current example.
- No kata depends on symmetric encryption, which neither Python's
  standard library nor Perl's core modules provide. Hashing, HMAC, and
  key derivation are in scope.

## Tool conventions

From the `02-cli` chapter on, a kata's program behaves like a
well-mannered command-line tool:

- Results go to standard output; diagnostics and progress go to
  standard error.
- Exit `0` on success and `1` on failure (or, for a search, when
  nothing matched). Exit `2` on a usage error: an unknown option, or a
  missing or malformed argument.
- `-h` and `--help` print usage to standard output and exit `0`.
- `--` ends the options, and `-` stands for standard input. A tool
  that reads input takes file names, or reads standard input when
  given none.
- A tool that changes files offers `-n`/`--dry-run`, which prints the
  plan and changes nothing. It checks the whole plan before making the
  first change.
- Machine-readable output is canonical JSON (see below).

Error cases assert the exit status and an empty standard output, and
help cases the pieces of text the kata names (see
[Acceptance specs](#acceptance-specs)). The wording of error messages
is up to the solver.

## Determinism

The grader compares bytes, so a kata's expected output has to be
reachable from every language. The three languages differ in places
that are easy to miss:

- **Sorting.** Expected output sorts by byte order, which for UTF-8
  text is code-point order. JavaScript's default `sort()` compares
  UTF-16 code units instead, which puts characters beyond U+FFFF, such
  as emoji, before characters such as U+FF5E. Keep sorted fixtures in
  the Basic Multilingual Plane unless the difference is the point of
  the kata.
- **Rounding.** JavaScript's `toFixed` rounds an exact tie up (`0.125`
  becomes `0.13`); Python and Perl round it to even (`0.12`). Prefer
  integer arithmetic or rounding down, and keep exact ties out of
  fixtures.
- **JSON.** Canonical JSON has sorted keys, no whitespace, unescaped
  UTF-8, and integers only. The defaults differ: Python escapes
  non-ASCII text and writes `1.0` where JavaScript writes `1`, and
  Perl's `JSON::PP` pretty printer indents by three spaces. A kata
  states the exact format it expects. JavaScript objects also put
  integer-like keys (`"9"`, `"10"`) first, in numeric order, so avoid
  them unless the kata is about them.
- **Regular expressions.** Patterns stay within the syntax the three
  engines share: character classes, anchors, greedy and lazy
  quantifiers, groups, alternation, and named groups. `\w`, `\d`,
  `\b`, and case-insensitive matching treat non-ASCII text differently
  from language to language, so fixtures stay ASCII wherever those
  matter. Replacement syntax differs as well, so a kata that takes a
  replacement defines its own.
- **Text.** Output uses `\n` line endings, and every line of text
  output ends with one.
- **Time and paths.** Output never depends on the clock unless the
  kata passes the time in, and every graded process runs with
  `TZ=UTC`. Paths print relative to the root the tool was given,
  separated by `/`, and sorted, since the order of a directory listing
  differs between filesystems. macOS lists a directory in byte order,
  so a solution that forgets to sort can pass on a Mac and fail on
  Linux. A fixture tree's modification times are fixed (see
  [Trees](#trees)).
- **Letter case in names.** macOS and Windows treat names that differ
  only in case, such as `a.jpeg` and `a.JPEG`, as the same name by
  default. A fixture tree never holds two such names, and no case asks
  a tool to create one beside the other.

## Acceptance specs

`acceptance.json` tells the grader how to run a kata and what to
check. A `stdio` spec lists its `cases`. It can also set a `mode`
(`stdin`, `arg`, or `fixed`), which says how a case's `input` reaches
the solution and is required once any case has one, an `env` for every
case, and a `tree` for every case. A case can set:

| Key              | What it does                                                       |
| ---------------- | ------------------------------------------------------------------ |
| `name`           | Names the case in grade reports.                                   |
| `tree`           | The tree the case starts in, instead of the spec's.                |
| `input`          | A fixture, passed in the way the `mode` says.                      |
| `args`           | The exact arguments, instead of the mode's default.                |
| `env`            | Variables to set, or `null` to remove one, over the spec's `env`.  |
| `expect`         | A fixture that standard output must equal.                         |
| `compare`        | `"json"` compares `expect` as a JSON value instead of as bytes.    |
| `stdoutContains` | Text, or a list of texts, that standard output must contain.       |
| `exit`           | The exit status: a number, or `"nonzero"`. The default is `0`.     |
| `stderr`         | Text, or a list of texts, that standard error must contain.        |
| `timeoutMs`      | The case's time limit, at most `60000`. The default is 10 seconds. |
| `expectTree`     | The tree the run must leave behind in its directory.               |
| `ignore`         | Glob patterns of paths for `expectTree` to leave out.              |
| `steps`          | Runs made one after another in the same directory.                 |

An `http` spec lists `cases`, each a `request` and an `expect`, and
can set an `env` for the server, a `tree` for its working directory,
and a `readyTimeoutMs` for its start-up. A case's `timeoutMs` limits
its request (5 seconds by default), its `expect` can set
`compare: "json"` for the body, and its `expectTree` checks the
server's directory after the response.

The grader rejects a key it does not know, so a misspelled option
fails `dojo validate` rather than checking nothing.

Byte-exact output is the default, and most cases need nothing else.
Use the other checks only where comparing bytes would be unfair to one
of the languages:

- `stdoutContains` for help and usage text, which each language's
  option parser formats differently. Check for the pieces the kata
  asks for, such as the usage line and each long option.
- `compare: "json"` where serializers legitimately differ, as they do
  for floating-point numbers. Otherwise ask for canonical JSON.
- `env` with `null` for each variable a kata reads, in any case that
  expects it unset, so the grader's own environment cannot leak in.
- `timeoutMs` below the default only when time is the point, as when a
  kata checks that work runs in parallel. Leave room for a slow
  machine.
- `ignore` only for paths whose contents legitimately vary, such as a
  cache stamped with the time. Anything else a tool leaves behind is
  part of what it does.

### Trees

A case runs in a new, empty directory unless it has a tree. A `tree`
names a directory under `fixtures/`, which the grader copies into the
case's directory before the run, or is an inline manifest. The
solution gets relative paths into it, such as `.` or `docs/`, never
absolute ones.

Git cannot hold empty directories or modification times, keeps only
the executable bit of a mode, and a committed symbolic link trips any
tool that walks the repository. The repository also ignores some
names, such as `dist/`. A manifest beside the directory,
`fixtures/<dir>.meta.json`, adds all of these:

```json
{
  "tmp/": {},
  "old.log": { "mtime": "2024-01-15T00:00:00Z" },
  "bin/run.sh": { "contents": "#!/bin/sh\n", "mode": "755" },
  "latest.log": { "symlink": "old.log" }
}
```

A path that ends in `/` is a directory, created if the tree lacks it.
A string is a file's text, and an object can give a file's `contents`,
a link's `symlink` target, a `mode` as three octal digits, and an
`mtime` in UTC. An entry with only a `mode` or an `mtime` changes a
file already in the directory. A link's target is relative and stays
inside the tree, and a fixture directory that holds a committed link
is invalid. An inline `tree` in `acceptance.json` is a manifest that
stands alone.

Every copied tree is the same on every machine: files get mode `644`,
directories `755`, and every path the time 2000-01-01T00:00:00Z,
unless the manifest says otherwise. A kata about times declares the
times its cases depend on.

`expectTree` takes a tree in the same forms and compares the case's
directory with it after the run: the same paths, the same type at each
path, the same bytes in each file, and the same target for each link.
The grader reads the directory once the run ends, or for an `http`
case once the response arrives, so a solution finishes writing before
then: a path that disappears or changes type while the grader reads it
fails the case. A mode or a time is checked only where the expected
tree's manifest declares one, so declare a mode only for a file whose
mode the solution copies or sets. In `ignore` patterns, `*` and `?`
match within a path segment and `**` matches across segments.

`steps` runs the solution several times in one directory, for a tool
that keeps state between runs. Each step takes the keys of a single
run, `expectTree` and `ignore` among them, while the case keeps only
`name`, `tree`, `env`, and `steps`. The case fails at its first
failing step.

A tree holds data. Prettier skips `katas/**/fixtures/`, but the
language linters check every source file in the repository, so a tree
that needs Python, TypeScript, or Perl source declares those files in
its manifest instead of committing them.

## Writing the kata

- A drill covers one operation. Open the Problem with what the tool is
  for.
- Cases cover the main path, the edges (empty input, a missing final
  newline, non-ASCII text, binary data where it applies), and each
  error path.
- References point at each language's standard-library documentation.
  They help with the first solve; later solves should need none.
- Stretch Goals are ungraded extensions, often the seed of a later
  kata.
- `topics` come from this list: `io`, `files`, `streams`, `cli`,
  `text`, `regex`, `search`, `json`, `csv`, `config`, `rename`,
  `process`, `signals`, `bytes`, `encoding`, `hashing`, `http`,
  `clients`, `servers`, `concurrency`, `tcp`, `udp`, `sqlite`,
  `tools`.
- Chapter and kata numbers set the curriculum order. A number may be
  skipped, which reserves the slot for a kata written later.

## Checking a kata

Before proposing a kata, solve it in every language it lists. Work in
a scratch copy of the repository rather than in `mat/` or
`solutions/`, grade the solutions with `dojo grade`, and then discard
the copy. If a case can only be met in one of the languages through
contortions, rewrite the case.

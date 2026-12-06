---
title: Find Files by Name
kind: stdio
belt: yellow
topics: [files, search]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Where are the logs, which directories are called `test`, and what
lives near the top of this tree? Build `find-name`, a small `find`
that walks a directory and prints the paths whose names match a
pattern.

```text
find-name [--name GLOB | --iname GLOB] [--type f|d] [--max-depth N] ROOT
```

Every file and directory under ROOT is a candidate; ROOT itself is
not. Print each candidate that passes every test given, relative to
ROOT, one per line, sorted by byte order of the complete path, as in
the previous kata.

- `--name GLOB`: the last part of the path matches GLOB. `*` matches
  any run of characters, including none; `?` matches one character;
  `[abc]` matches one character from the set, `[a-z]` one from the
  range, and `[!abc]` one character not in the set. Every other
  character matches only itself. Wildcards match a leading `.` too, so
  `*.txt` matches `.notes.txt`.
- `--iname GLOB`: like `--name`, but ASCII letters match whatever
  their case.
- `--type f` keeps regular files only, and `--type d` directories
  only.
- `--max-depth N` keeps paths at most N levels below ROOT. ROOT's own
  entries are at depth 1, so `--max-depth 1` lists only what is
  directly inside it. N is a whole number, at least 1.

Symbolic links are never printed and never followed, whatever they
point to.

Exit `0` if at least one path was printed, and `1` if none was. If
ROOT does not exist or is not a directory, print a message to standard
error and exit `1`.

These are usage errors: no ROOT, more than one, an unknown option, an
option without its value, `--name` together with `--iname`, a `--type`
other than `f` or `d`, and a `--max-depth` that is not a whole number
of at least 1. For each, print a message to standard error and exit
`2`. Print nothing to standard output on any error.

## Constraints

- Use only the language's standard library, and its standard option
  parser.
- Patterns never hold a `[` without its closing `]`.
- Names are ASCII wherever case matters.

## Examples

Given this tree, where `link` is a symbolic link to `docs`:

```text
project/
├── .notes.txt
├── README.md
├── a.txt
├── docs/
│   ├── guide.md
│   └── old/
│       └── b.txt
└── link -> docs
```

```text
$ find-name --name '*.txt' project
.notes.txt
a.txt
docs/old/b.txt
$ find-name --type d project
docs
docs/old
$ find-name --iname 'readme*' --max-depth 1 project
README.md
$ find-name --max-depth 0 project
find-name: --max-depth must be a whole number of at least 1
```

The last command writes its message to standard error and exits `2`.

## Acceptance Criteria

Each case runs `find-name` in a directory holding a copy of the kata's
fixture tree, which includes empty directories and symbolic links. A
matching case must print the expected paths byte for byte and exit
`0`. A case with no match must exit `1`, and an error case must exit
with the stated status, both with nothing on standard output.

## Stretch Goals

- Accept `--name` more than once and print paths that match any of the
  patterns.
- Add `--type l` for symbolic links, still without following them.
- Add `--prune NAME`, which skips any directory called NAME and
  everything below it, the way `.git` and `node_modules` usually are.

## References

- [Node.js `fs.readdirSync`](https://nodejs.org/api/fs.html#fsreaddirsyncpath-options)
  and [`fs.Dirent`](https://nodejs.org/api/fs.html#class-fsdirent):
  `isSymbolicLink()`, `isDirectory()`, and `isFile()` describe an
  entry without following it.
- [Node.js `fs.lstatSync`](https://nodejs.org/api/fs.html#fslstatsyncpath-options),
  which reports a link itself rather than its target.
- [Python `fnmatch`](https://docs.python.org/3/library/fnmatch.html):
  `fnmatchcase` matches a name against a shell pattern.
- [Python `os.scandir`](https://docs.python.org/3/library/os.html#os.scandir):
  `DirEntry.is_dir(follow_symlinks=False)` and `is_symlink()`.
- [Perl `File::Find`](https://perldoc.perl.org/File::Find) and the
  [file test operators](https://perldoc.perl.org/functions/-X), where
  `-l` tests for a link and `-f` and `-d` follow one.
- [Perl `quotemeta`](https://perldoc.perl.org/functions/quotemeta),
  for turning literal text into part of a regular expression.

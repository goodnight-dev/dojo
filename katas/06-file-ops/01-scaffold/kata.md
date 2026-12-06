---
title: Scaffold a Project
kind: stdio
belt: white
topics: [files]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Every new project starts with the same chore: a few directories and
some empty files waiting to be filled in. Build `scaffold`, which
reads a list of paths on standard input and creates each one under a
root directory.

```text
scaffold ROOT
```

Each line of input is a path relative to ROOT. A path that ends in `/`
is a directory, and any other path is an empty file. Create ROOT and
every missing parent directory along the way, as `mkdir -p` does, and
skip empty lines. On success, print nothing.

Running `scaffold` again with the same list must change nothing. A
directory that already exists is fine, and a file that already exists
is left exactly as it was: the same contents and the same modification
time.

A path that could reach outside ROOT is refused: an absolute path, or
one with a `..` part. Check the whole list before creating anything.
If any path is refused, create nothing at all, not even ROOT: print a
message to standard error naming the path and exit `1`.

With no ROOT, or with more than one argument, print a message to
standard error and exit `2`. Print nothing to standard output on any
error.

## Constraints

- Use only the language's standard library.
- Paths are UTF-8 and may contain spaces, but never start or end with
  one.
- Nothing already in ROOT is in the way: no path in the list, or a
  parent of one, exists as a file where the list needs a directory, or
  as a directory where the list names a file. The list never
  contradicts itself that way either.

## Examples

Given this list in `layout.txt`:

```text
README.md
src/
src/lib/util.txt
tests/
```

```text
$ scaffold demo < layout.txt
$ scaffold demo < layout.txt
$ printf 'notes.txt\n../notes.txt\n' | scaffold demo
scaffold: refusing ../notes.txt: it would leave demo
```

The first command creates this tree, and the second changes nothing:

```text
demo/
├── README.md
├── src/
│   └── lib/
│       └── util.txt
└── tests/
```

The last command creates nothing, writes its message to standard
error, and exits `1`.

## Acceptance Criteria

Each case pipes a list to `scaffold` in a directory that is empty or
holds a small starting tree, then compares the whole directory with
the tree the case expects: every path, its type, and each file's
contents, plus the modification time of each file that was there
before the run. A successful case must print nothing and exit `0`. An
error case must exit with the stated status, print nothing to standard
output, and leave the directory as it was. One case runs `scaffold`
twice in the same directory.

## Stretch Goals

- Add `-v`/`--verbose`, which prints each path as it is created, and
  only the paths that were.
- Add `-n`/`--dry-run`, which prints what would be created and creates
  nothing.
- Let a line give a new file's first contents after a tab, such as a
  heading for `README.md`.

## References

- [Node.js `fs.mkdirSync`](https://nodejs.org/api/fs.html#fsmkdirsyncpath-options):
  `recursive` creates missing parents and accepts a directory that
  already exists.
- [Node.js `fs.openSync`](https://nodejs.org/api/fs.html#fsopensyncpath-flags-mode)
  and the
  [file system flags](https://nodejs.org/api/fs.html#file-system-flags),
  such as `a` and `wx`.
- [Node.js `path.isAbsolute`](https://nodejs.org/api/path.html#pathisabsolutepath)
  and [`path.join`](https://nodejs.org/api/path.html#pathjoinpaths).
- [Python `Path.mkdir`](https://docs.python.org/3/library/pathlib.html#pathlib.Path.mkdir):
  `parents` and `exist_ok`.
- [Python `open`](https://docs.python.org/3/library/functions.html#open)
  and its modes, such as `a` and `x`, and
  [`PurePath.parts`](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.parts).
- [Perl `File::Path`](https://perldoc.perl.org/File::Path):
  `make_path`.
- [Perl `open`](https://perldoc.perl.org/functions/open) and its
  modes, such as `>>`, and
  [`File::Spec`](https://perldoc.perl.org/File::Spec):
  `file_name_is_absolute` and `splitdir`.

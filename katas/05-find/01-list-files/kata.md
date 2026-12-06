---
title: List Every File
kind: stdio
belt: white
topics: [files, search]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Before you search a project, copy it, or archive it, you want the list
of files in it. Build `files`, which prints every regular file under a
directory, at any depth, one path per line.

```text
files ROOT
```

Print each path relative to ROOT, with `/` between its parts and
nothing in front of it: `docs/guide.md`, not `./docs/guide.md` or
`project/docs/guide.md`. Directories are not printed, so an empty
directory adds nothing. Hidden files and directories, whose names
start with `.`, are listed like any other.

Sort the whole list by byte order, comparing complete paths. `.` sorts
before `/`, so `docs.txt` comes before `docs/guide.md`, and uppercase
letters sort before lowercase ones.

With no ROOT, or with more than one argument, print a message to
standard error and exit `2`. If ROOT does not exist or is not a
directory, print a message to standard error and exit `1`. Either way,
print nothing to standard output.

## Constraints

- Use only the language's standard library.
- ROOT holds only regular files and directories. Symbolic links come
  in the next kata.
- File names are UTF-8, and may contain spaces. Print them as they
  are.

## Examples

Given this tree:

```text
project/
├── README.md
├── docs/
│   ├── guide.md
│   └── notes/
│       └── today.md
└── docs.txt
```

```text
$ files project
README.md
docs.txt
docs/guide.md
docs/notes/today.md
$ files project/docs/
guide.md
notes/today.md
$ files missing
files: missing: no such directory
```

The last command writes its message to standard error and exits `1`.

## Acceptance Criteria

Each case runs `files` in a directory that holds a copy of the kata's
fixture tree, so ROOT is a relative path such as `.` or `docs/`. A
listing case must print the expected paths byte for byte and exit `0`.
An error case must exit with the stated status and print nothing to
standard output.

## Stretch Goals

- Add `-0`, which ends each path with a NUL byte instead of a newline,
  as `find -print0` does, so that a name containing a newline cannot
  be mistaken for two paths.
- Accept several ROOTs and print each file with its ROOT in front, the
  way `find` prints paths.

## References

- [Node.js `fs.readdirSync`](https://nodejs.org/api/fs.html#fsreaddirsyncpath-options):
  `recursive` lists a whole tree, and `withFileTypes` returns
  `fs.Dirent` objects that know whether each entry is a file.
- [Node.js `fs.statSync`](https://nodejs.org/api/fs.html#fsstatsyncpath-options)
  and
  [`path.relative`](https://nodejs.org/api/path.html#pathrelativefrom-to).
- [Python `os.walk`](https://docs.python.org/3/library/os.html#os.walk)
  and
  [`os.path.relpath`](https://docs.python.org/3/library/os.path.html#os.path.relpath).
- [Python `pathlib.Path.walk`](https://docs.python.org/3/library/pathlib.html#pathlib.Path.walk)
  and
  [`Path.relative_to`](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.relative_to).
- [Perl `File::Find`](https://perldoc.perl.org/File::Find): `find`
  calls a function for every path under a directory; `no_chdir` keeps
  `$File::Find::name` usable as given.
- [Perl `File::Spec`](https://perldoc.perl.org/File::Spec): `abs2rel`
  makes a path relative to another.

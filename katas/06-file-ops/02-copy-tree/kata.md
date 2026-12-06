---
title: Copy a Directory Tree
kind: stdio
belt: yellow
topics: [files]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Before a risky change, you set a copy of the project aside. Build
`copy-tree`, which copies a directory and everything in it to a new
place, the way `cp -R` does.

```text
copy-tree SRC DST
```

SRC must be a directory, and DST must not exist yet. Afterwards, DST
holds the same directories, files, and symbolic links as SRC, at the
same paths:

- Each file's copy has the same bytes and the same permission bits, so
  a script stays executable and a private file stays private.
- Every directory is copied, empty ones too. Hidden files and
  directories are copied like any other.
- A symbolic link is copied as a link with the same target, exactly as
  written. It is never followed, even when it points to a directory.

Leave SRC as it was. On success, print nothing.

Refuse to copy a directory into itself: if DST is SRC or anywhere
inside it, the copy would never end. Decide that from the directories
the arguments name, not from how they are spelled: `./project/` and
`project` are the same directory, and `project-old` is not inside
`project`.

If SRC does not exist or is not a directory, if DST already exists, or
if DST is inside SRC, print a message to standard error, copy nothing,
and exit `1`. With other than two arguments, print a message to
standard error and exit `2`. Print nothing to standard output on any
error.

## Constraints

- Use only the language's standard library.
- DST's parent directory always exists.
- SRC holds only directories, regular files, and symbolic links, and
  neither SRC nor DST is reached through a link.
- Modification times are not checked: a copy may keep them or not.

## Examples

Given this tree, where `run.sh` is executable and `latest` is a
symbolic link to `docs`:

```text
project/
├── README.md
├── bin/
│   └── run.sh
├── docs/
│   └── guide.md
├── latest -> docs
└── tmp/
```

```text
$ copy-tree project backup
$ copy-tree project project/backup
copy-tree: cannot copy project into itself
$ copy-tree project backup
copy-tree: backup already exists
```

The first command prints nothing and makes `backup/` a copy of
`project/`: `run.sh` is still executable, the empty `tmp/` is there
too, and `latest` is a link to `docs`. The other two write their
messages to standard error, change nothing, and exit `1`.

## Acceptance Criteria

Each case runs `copy-tree` in a directory holding a copy of the kata's
fixture tree, then compares the whole directory with the tree the case
expects: every path, its type, each file's bytes, each link's target,
and the permission bits of the files whose modes matter. A copying
case must print nothing and exit `0`. An error case must exit with the
stated status, print nothing to standard output, and leave the
directory as it was.

## Stretch Goals

- Add `-p`, which keeps each copy's modification time as well, as
  `cp -p` does.
- Add `-L`, which follows links and copies what they point to.
- When DST is an existing directory, copy SRC into it, as `cp -R`
  does.

## References

- [Node.js `fs.cpSync`](https://nodejs.org/api/fs.html#fscpsyncsrc-dest-options):
  `recursive`, `errorOnExist`, and `verbatimSymlinks`.
- [Node.js `fs.readdirSync`](https://nodejs.org/api/fs.html#fsreaddirsyncpath-options),
  [`fs.copyFileSync`](https://nodejs.org/api/fs.html#fscopyfilesyncsrc-dest-mode),
  [`fs.readlinkSync`](https://nodejs.org/api/fs.html#fsreadlinksyncpath-options),
  and
  [`fs.symlinkSync`](https://nodejs.org/api/fs.html#fssymlinksynctarget-path-type).
- [Node.js `path.resolve`](https://nodejs.org/api/path.html#pathresolvepaths)
  and
  [`path.relative`](https://nodejs.org/api/path.html#pathrelativefrom-to).
- [Python `shutil.copytree`](https://docs.python.org/3/library/shutil.html#shutil.copytree):
  `symlinks` and `copy_function`, and
  [`shutil.copy2`](https://docs.python.org/3/library/shutil.html#shutil.copy2).
- [Python `Path.resolve`](https://docs.python.org/3/library/pathlib.html#pathlib.Path.resolve)
  and
  [`PurePath.is_relative_to`](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.is_relative_to).
- [Perl `File::Find`](https://perldoc.perl.org/File::Find) and
  [`File::Copy`](https://perldoc.perl.org/File::Copy): `copy` and
  `cp`.
- [Perl `readlink`](https://perldoc.perl.org/functions/readlink),
  [`symlink`](https://perldoc.perl.org/functions/symlink),
  [`chmod`](https://perldoc.perl.org/functions/chmod), and
  [`Cwd`](https://perldoc.perl.org/Cwd): `abs_path`.

---
title: Change File Extensions
kind: stdio
belt: yellow
topics: [files, rename]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

The camera writes `.JPEG`, the phone writes `.jpeg`, and the photo
gallery wants `.jpg`. Build `change-ext`, which renames the files in a
directory from one extension to another.

```text
change-ext [-n | --dry-run] OLD NEW DIR
```

A file's extension is the part of its name after the last `.`, unless
that `.` is the first character: `.jpeg` is a hidden file with no
extension, while `.thumb.jpeg` and `scan.v2.jpeg` both have the
extension `jpeg`.

Rename each regular file directly inside DIR whose extension is OLD,
in any mix of upper and lower case, so that its extension is NEW,
exactly as given: `change-ext jpeg jpg` turns `IMG_0001.JPEG` into
`IMG_0001.jpg`. Leave everything else alone: files in subdirectories,
and directories and symbolic links, whatever their names. Rename the
files rather than copying them, so that each keeps its contents,
permissions, and modification time.

Print a line for each rename: the old name, a space, `->`, a space,
and the new name, as in `beach.Jpeg -> beach.jpg`. Sort the lines by
byte order of the old names. With `-n` or `--dry-run`, print the same
lines but rename nothing. If nothing needs renaming, print nothing and
exit `0`.

Check every new name before renaming anything, in a dry run too: a
plain rename would silently replace a file that already has the name.
If a new name is already taken in DIR, by a file, a directory, or a
link, or two files would get the same new name, print a message to
standard error naming it, rename nothing, and exit `1`.

If DIR does not exist or is not a directory, print a message to
standard error and exit `1`. These are usage errors: other than three
operands, an unknown option, and an OLD or NEW that is not one or more
ASCII letters and digits, such as `.jpg`. For each, print a message to
standard error and exit `2`. Print nothing to standard output on any
error.

## Constraints

- Use only the language's standard library, and its standard option
  parser.
- No new name differs from another name in DIR only in letter case:
  filesystems disagree about whether those are the same name.

## Examples

Given this directory:

```text
photos/
├── .jpeg
├── IMG_0001.JPEG
├── album.jpeg/
│   └── cover.jpeg
├── beach.Jpeg
└── notes.txt
```

```text
$ change-ext --dry-run jpeg jpg photos
IMG_0001.JPEG -> IMG_0001.jpg
beach.Jpeg -> beach.jpg
$ change-ext jpeg jpg photos
IMG_0001.JPEG -> IMG_0001.jpg
beach.Jpeg -> beach.jpg
$ touch photos/beach.jpeg
$ change-ext jpeg jpg photos
change-ext: beach.jpg already exists; nothing renamed
```

The last command writes its message to standard error, renames
nothing, and exits `1`.

## Acceptance Criteria

Each case runs `change-ext` in a directory holding a copy of a fixture
tree, then compares the whole directory with the tree the case
expects, including the modification times of the renamed photos. A
case that renames, or would in a dry run, must print the expected
lines byte for byte and exit `0`. An error case must exit with the
stated status, print nothing to standard output, and leave every file
where it was.

## Stretch Goals

- Add `-r`, which works through subdirectories too.
- Accept several old extensions at once, such as `jpeg,jpe,jfif`.
- Add `--undo-script FILE`, which writes the `mv` commands that would
  put every name back.

## References

- [Node.js `fs.readdirSync`](https://nodejs.org/api/fs.html#fsreaddirsyncpath-options)
  and [`fs.Dirent`](https://nodejs.org/api/fs.html#class-fsdirent):
  `withFileTypes` and `isFile()`.
- [Node.js `fs.renameSync`](https://nodejs.org/api/fs.html#fsrenamesyncoldpath-newpath)
  and
  [`fs.lstatSync`](https://nodejs.org/api/fs.html#fslstatsyncpath-options).
- [Node.js `path.extname`](https://nodejs.org/api/path.html#pathextnamepath)
  and
  [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig).
- [Python `os.scandir`](https://docs.python.org/3/library/os.html#os.scandir):
  `DirEntry.is_file(follow_symlinks=False)`.
- [Python `os.rename`](https://docs.python.org/3/library/os.html#os.rename),
  [`os.path.lexists`](https://docs.python.org/3/library/os.path.html#os.path.lexists),
  and
  [`PurePath.suffix`](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.suffix).
- [Python `argparse`](https://docs.python.org/3/library/argparse.html).
- [Perl `opendir`](https://perldoc.perl.org/functions/opendir),
  [`readdir`](https://perldoc.perl.org/functions/readdir),
  [`rename`](https://perldoc.perl.org/functions/rename), and the
  [file test operators](https://perldoc.perl.org/functions/-X).
- [Perl `Getopt::Long`](https://perldoc.perl.org/Getopt::Long).

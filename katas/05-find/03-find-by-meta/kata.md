---
title: Find Files by Size and Age
kind: stdio
belt: orange
topics: [files, search]
languages: [typescript, python, perl]
services: []
estimate: 25m
source: null
---

## Problem

The disk is filling up. Which logs are big, which changed since the
last release, and which files and directories are empty and safe to
clear away? Build `find-meta`, which walks a directory and prints the
paths whose size, modification time, or emptiness pass the tests you
give it.

```text
find-meta [--min-size SIZE] [--newer-than DATE] [--empty] ROOT
```

Every regular file under ROOT is a candidate. Print each one that
passes every test given, relative to ROOT, one per line, sorted by
byte order of the complete path. With no tests, print every file.

- `--min-size SIZE`: at least SIZE bytes long. SIZE is one or more
  ASCII digits, optionally followed by `K` for kibibytes, so `1K` is
  1024 bytes, not 1000.
- `--newer-than DATE`: modified after the start of DATE, a calendar
  date written `YYYY-MM-DD` and read as midnight UTC. A file modified
  at exactly that moment is not newer.
- `--empty`: a file of zero bytes. With `--empty`, directories are
  candidates too: a directory passes when it has no entries at all,
  counting hidden ones. A directory never passes `--min-size`.

Symbolic links are never printed and never followed.

Exit `0` if at least one path was printed, and `1` if none was. If
ROOT does not exist or is not a directory, print a message to standard
error and exit `1`.

These are usage errors: no ROOT, more than one, an unknown option, an
option without its value, a SIZE or DATE in any other form, and a DATE
that is not a real calendar date, such as `2024-02-30`. For each,
print a message to standard error and exit `2`. Print nothing to
standard output on any error.

## Constraints

- Use only the language's standard library, and its standard option
  parser.
- DATE is always UTC, whatever the time zone of the machine running
  the tool.
- Every size and time in the tests is a whole number of bytes and of
  seconds.

## Examples

Given this tree, with each file's size and modification time (UTC):

```text
logs/
├── app.log       1024 bytes   2024-02-28 12:00:00
├── big.log       4096 bytes   2024-03-02 08:00:00
├── empty.log        0 bytes   2024-03-03 09:00:00
├── old.log        900 bytes   2023-11-30 23:59:59
└── tmp/          (empty)      2024-03-04 10:00:00
```

```text
$ find-meta --min-size 1K logs
app.log
big.log
$ find-meta --newer-than 2024-03-01 logs
big.log
empty.log
$ find-meta --empty logs
empty.log
tmp
$ find-meta --newer-than 2024-02-30 logs
find-meta: DATE must be a real date written YYYY-MM-DD: '2024-02-30'
```

The last command writes its message to standard error and exits `2`.

## Acceptance Criteria

Each case runs `find-meta` in a directory holding a copy of the kata's
fixture tree, whose files, links, and empty directories have fixed
sizes and modification times. A matching case must print the expected
paths byte for byte and exit `0`. A case with no match must exit `1`,
and an error case must exit with the stated status, both with nothing
on standard output. One case runs in a time zone other than UTC.

## Stretch Goals

- Add `--max-size SIZE` and `M` and `G` suffixes.
- Let DATE carry a time, as in `2024-03-01T12:00:00Z`.
- Add `--older-than DATE`, then a `--delete` that removes what
  matches, with a `--dry-run` that only prints what would go.

## References

- [Node.js `fs.lstatSync`](https://nodejs.org/api/fs.html#fslstatsyncpath-options)
  and [`fs.Stats`](https://nodejs.org/api/fs.html#class-fsstats):
  `size`, `mtimeMs`, and `isSymbolicLink()`.
- [JavaScript `Date.UTC`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC)
  and
  [`Date.parse`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse).
- [Python `os.lstat`](https://docs.python.org/3/library/os.html#os.lstat)
  and
  [`os.stat_result`](https://docs.python.org/3/library/os.html#os.stat_result):
  `st_size` and `st_mtime`.
- [Python `datetime`](https://docs.python.org/3/library/datetime.html#datetime.datetime.strptime):
  `strptime`, `timezone.utc`, and `timestamp()`.
- [Perl `lstat`](https://perldoc.perl.org/functions/lstat) and the
  [file test operators](https://perldoc.perl.org/functions/-X).
- [Perl `Time::Local`](https://perldoc.perl.org/Time::Local): `timegm`
  turns a UTC date into seconds since the epoch, and croaks on a day
  the month does not have.

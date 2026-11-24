---
title: Read a File from an Argument
kind: stdio
belt: white
topics: [io, files, cli]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Read the file whose path is given as the first command-line argument
and write its contents to standard output, unchanged.

## Constraints

- Use only the language's standard library.
- Preserve the input exactly.
- If no argument is given, write a short message to standard error and
  exit with a non-zero status.

## Examples

Running the program as `solution notes.txt` prints the contents of
`notes.txt`.

## Acceptance Criteria

For each case, the program is invoked with the fixture's path as its
first argument, and its standard output equals that file byte for
byte, exiting `0`.

## Stretch Goals

- Report a missing argument clearly, without a stack trace.

## References

- [`node:fs` `readFileSync`](https://nodejs.org/api/fs.html#fsreadfilesyncpath-options)
  (or
  [`node:fs/promises` `readFile`](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options))
  with
  [`process.argv`](https://nodejs.org/api/process.html#processargv).
- [Python `sys.argv`](https://docs.python.org/3/library/sys.html#sys.argv)
  with
  [`open`](https://docs.python.org/3/library/functions.html#open).
- [Perl `@ARGV`](https://perldoc.perl.org/perlvar) with
  [`open`](https://perldoc.perl.org/functions/open).
- Report a missing argument on standard error:
  [`process.stderr`](https://nodejs.org/api/process.html#processstderr),
  [`sys.stderr`](https://docs.python.org/3/library/sys.html#sys.stderr),
  or Perl's `warn`.

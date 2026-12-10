---
title: Read a File
kind: stdio
belt: white
topics: [io, files]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Open the file named `input.txt` in the current working directory and
write its contents to standard output, unchanged.

This is the foundation every later kata builds on: getting bytes off
disk and back out without altering them.

## Constraints

- Use only the language's standard library.
- Preserve the input exactly, including whether or not it ends in a
  newline.
- Do not print anything extra.

## Examples

Given an `input.txt` containing two lines, `hello` and `world`, the
program writes those same two lines to standard output.

## Acceptance Criteria

For each case, the program reads `input.txt` from its working
directory and its standard output equals that file byte for byte,
exiting `0`.

## Stretch Goals

- Handle a file with no trailing newline without adding one.
- Handle an empty file by producing no output.

## References

- [Node `node:fs` `readFileSync`](https://nodejs.org/api/fs.html#fsreadfilesyncpath-options):
  read the whole file in one call, or
  [Node `node:fs/promises` `readFile`](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options)
  for the async equivalent.
- [Node `process.exitCode`](https://nodejs.org/api/process.html#processexitcode-1):
  set the exit code without terminating the process immediately.
- [Node `process.stderr`](https://nodejs.org/api/process.html#processstderr):
  write bytes to standard error without adding a newline.
- [Node `process.stdout`](https://nodejs.org/api/process.html#processstdout):
  write bytes to standard output without adding a newline.
- [Python `open`](https://docs.python.org/3/library/functions.html#open),
  or
  [`pathlib.Path.read_bytes`](https://docs.python.org/3/library/pathlib.html#pathlib.Path.read_bytes)
  for a one-liner.
- [Python `sys.stdout`](https://docs.python.org/3.14/library/sys.html#sys.stdout):
  write bytes to standard output without adding a newline.
- [Perl `open`](https://perldoc.perl.org/functions/open): prefer the
  three-argument form.
- [Perl `binmode`](https://perldoc.perl.org/functions/binmode): set
  the filehandle to binary mode to avoid newline translation.
- [Perl `Carp`](https://perldoc.perl.org/Carp): use `croak` to report
  errors from the caller's perspective.

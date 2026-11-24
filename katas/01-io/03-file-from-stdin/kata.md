---
title: Read from Standard Input
kind: stdio
belt: white
topics: [io, streams]
languages: [typescript, python, perl]
services: []
estimate: 10m
source: null
---

## Problem

Read everything from standard input and write it to standard output,
unchanged. This is the classic `cat` with no arguments.

## Constraints

- Use only the language's standard library.
- Preserve the input exactly, including the final newline or its
  absence.
- Stream or buffer as you like, as long as the output matches.

## Examples

Running `printf 'hi' | solution` writes `hi`, with no trailing
newline, to standard output.

## Acceptance Criteria

For each case, the fixture is piped to standard input and the
program's standard output equals it byte for byte, exiting `0`.

## Stretch Goals

- Handle empty input by producing no output.

## References

- [`process.stdin`](https://nodejs.org/api/process.html#processstdin)
  and
  [`process.stdout`](https://nodejs.org/api/process.html#processstdout),
  or `readFileSync(0)` to slurp standard input.
- [Python `sys.stdin`](https://docs.python.org/3/library/sys.html#sys.stdin):
  read `sys.stdin.buffer` for a byte-exact copy.
- [Perl I/O operators](https://perldoc.perl.org/perlop) (`<STDIN>`,
  `<>`); set [`$/`](https://perldoc.perl.org/perlvar) to slurp.

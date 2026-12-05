---
title: Echo the Arguments
kind: stdio
belt: white
topics: [cli]
languages: [typescript, python, perl]
services: []
estimate: 10m
source: null
---

## Problem

Print each command-line argument on its own line, wrapped in square
brackets, in the order given. With no arguments, print nothing.

Every tool starts from its argument list. By the time the program
runs, the shell has already split the command line into separate
strings. This kata makes them visible, including the easy-to-miss
ones: empty strings, spaces, and arguments that look like options.

## Constraints

- Use only the language's standard library.
- Print every argument exactly as received. Do not interpret options:
  here `-n`, `--`, and `-` are ordinary arguments.
- For each argument, print `[`, the argument, `]`, and a newline.
  Print nothing else.

## Examples

Running `solution alpha '' 'two words'` prints:

```text
[alpha]
[]
[two words]
```

## Acceptance Criteria

For each case, the program runs with a fixed argument list, and its
standard output must equal the expected file byte for byte, exiting
`0`. The cases cover no arguments, an empty argument, arguments with
spaces or an embedded newline, option-like arguments, and non-ASCII
text.

## Stretch Goals

- Also print each argument's length in characters and in bytes. They
  differ for `café`.

## References

- [`process.argv`](https://nodejs.org/api/process.html#processargv):
  the first two entries are the runtime and the script.
- [Python `sys.argv`](https://docs.python.org/3/library/sys.html#sys.argv):
  the first entry is the script.
- [Perl `@ARGV`](https://perldoc.perl.org/perlvar): only the
  arguments; the script name is in `$0`.

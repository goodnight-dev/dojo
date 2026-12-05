---
title: Usage Errors and Help
kind: stdio
belt: yellow
topics: [cli]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Build `count`, a small `seq`: it prints the integers from FIRST up to
LAST, STEP apart, one per line.

```text
count [-f FIRST] [-s STEP] LAST
count -h
```

- `-f FIRST`, `--first FIRST`: where to start. Default `1`.
- `-s STEP`, `--step STEP`: the distance between numbers. Default `1`.
- `-h`, `--help`: print usage to standard output and exit `0`.

When FIRST is greater than LAST, print nothing.

The point of this kata is what happens when the command line is wrong.
These are usage errors: an unknown option, an option without its
value, a missing or extra argument, a value that is not an integer,
and a STEP of `0`. For each, print a message to standard error, print
nothing to standard output, and exit `2`.

An integer here is one or more ASCII digits and nothing else. `+5`,
`-5`, `1.5`, `1e3`, `1_000`, `12abc`, and the empty string are not
integers, even where your language's number parsing would accept them.

## Constraints

- Use only the language's standard library, and its standard option
  parser.
- The help text must contain a usage line that starts `usage: count`,
  and must name each long option: `--first`, `--step`, and `--help`.
  The rest of it is up to you.
- Every value stays below 2^31.

## Examples

```text
$ count 3
1
2
3
$ count -f 2 -s 3 11
2
5
8
11
$ count --step=0 5
count: STEP must be at least 1
$ count 1e3
count: LAST must be an integer: '1e3'
```

The last two commands write their messages to standard error and exit
`2`.

## Acceptance Criteria

Each case runs `count` with a fixed argument list. A case that counts
must print the expected lines byte for byte and exit `0`. A help case
must exit `0` with standard output containing `usage: count`,
`--first`, `--step`, and `--help`. A usage error must exit `2` with
empty standard output.

## Stretch Goals

- Add `-w`, `--equal-width`, which pads every number with leading
  zeros to the width of the widest, as `seq -w` does.
- Count down when STEP is negative. A negative value looks like an
  option, so find out how each parser treats `--step=-2`, `-s-2`, and
  `-s -2`.

## References

- [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig):
  with `strict` (the default), it throws on an unknown option or a
  missing value; the error's `code` says which.
- [Python `argparse`](https://docs.python.org/3/library/argparse.html#type):
  a `type=` function that raises `argparse.ArgumentTypeError` turns a
  bad value into a usage error, `prog='count'` names the program in
  its messages, and `parser.error()` exits `2`.
- [Perl `Getopt::Long`](https://perldoc.perl.org/Getopt::Long):
  `GetOptions` warns and returns false on an unknown option or a
  missing value; `Pod::Usage` or a plain `print` handles `--help`.

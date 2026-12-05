---
title: Parse Flags and Options
kind: stdio
belt: yellow
topics: [cli]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Build `greet`, which prints a greeting for each name on its command
line:

```text
greet [-g WORD] [-r N] [-s] [--] [NAME...]
```

For each NAME, in order, print `GREETING, NAME!` and a newline. With
no names, greet `world`.

- `-g WORD`, `--greeting WORD`: the greeting. Default `Hello`.
- `-r N`, `--repeat N`: print each name's line N times in a row.
  Default `1`.
- `-s`, `--shout`: print every line in upper case.

Parse the arguments with your language's standard option parser rather
than by hand. Every tool after this one starts the same way.

## Constraints

- Use only the language's standard library.
- Accept the option forms a command-line user expects:
  - a long option's value after a space or an `=`: `--greeting Hi`,
    `--greeting=Hi`;
  - a short option's value after a space or attached: `-r 3`, `-r3`;
  - short flags bundled together: `-sr2` is `-s -r 2`;
  - options before or after the names;
  - `--` to end the options, so a name may start with a dash;
  - a repeated option takes its last value.
- Arguments are always valid in this kata: N is a positive integer,
  and every option is one of the three above. Usage errors come later.
- Upper-casing only needs to handle ASCII.

## Examples

```text
$ greet
Hello, world!
$ greet --greeting=Hi -r2 Ana Bo
Hi, Ana!
Hi, Ana!
Hi, Bo!
Hi, Bo!
$ greet -s -- -dash
HELLO, -DASH!
```

## Acceptance Criteria

Each case runs `greet` with a fixed argument list. Its standard output
must equal the expected file byte for byte, and it must exit `0`.

## Stretch Goals

- Accept options between names, as in `greet Ana --shout Bo`. Python's
  `argparse` needs `parse_intermixed_args` for this.
- Read a default greeting from the `GREETING` environment variable,
  with the option taking precedence.

## References

- [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig):
  declare `options` with `type`, `short`, and `default`, and set
  `allowPositionals`.
- [Python `argparse`](https://docs.python.org/3/library/argparse.html):
  `add_argument` with `type=int`, `action='store_true'`, and
  `nargs='*'`.
- [Perl `Getopt::Long`](https://perldoc.perl.org/Getopt::Long):
  `GetOptions` with specs such as `'greeting|g=s'`, and
  `Getopt::Long::Configure('bundling')` for `-r3` and `-sr2`.

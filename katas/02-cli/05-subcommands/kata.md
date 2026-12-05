---
title: Subcommands
kind: stdio
belt: orange
topics: [cli]
languages: [typescript, python, perl]
services: []
estimate: 30m
source: null
---

## Problem

Build `units`, a converter with three subcommands. Each takes one or
more values and prints one result per line, in order:

```text
units size [--si] BYTES...
units bytes SIZE...
units duration SECONDS...
```

- `size` turns a byte count into a readable size. Below one unit
  (1024), print the count and `B`: `512B`. Otherwise use the largest
  of `K`, `M`, `G`, and `T` that keeps the value at 1 or more, show
  one decimal place, rounded down, and drop a trailing `.0`: `1536` is
  `1.5K` and `2048` is `2K`. With `--si`, a unit is 1000 instead
  of 1024.
- `bytes` reverses `size`, in powers of 1024. It reads a number with
  an optional decimal part and an optional unit letter (`B`, `K`, `M`,
  `G`, `T`), such as `512`, `1.5K`, or `2M`, and prints the whole
  number of bytes, rounded down.
- `duration` writes a number of seconds as days, hours, minutes, and
  seconds, leaving out the parts that are zero: `3725` is `1h2m5s`,
  `86400` is `1d`, and `0` is `0s`.

These are usage errors: no subcommand, an unknown subcommand, a
subcommand with no values, and a value that is not a valid number. For
each, print a message to standard error, print nothing to standard
output, and exit `2`, even when some of the values were valid.

## Constraints

- Use only the language's standard library.
- Rounding down keeps every language exact: integer division, or a
  truncated division by a power of two, gives the same answer
  everywhere.
- `size` and `duration` take whole numbers from 0 up to, but not
  including, 10^14. Unit letters are upper case.
- Check every value before printing any result.

## Examples

```text
$ units size 512 1536 1048576
512B
1.5K
1M
$ units size --si 1500
1.5K
$ units bytes 1.5K 2M
1536
2097152
$ units duration 59 3725 90061
59s
1h2m5s
1d1h1m1s
$ units volume 3
units: unknown subcommand 'volume'
```

The last command writes its message to standard error and exits `2`.

## Acceptance Criteria

Each case runs `units` with a fixed argument list. A successful case
must print the expected lines byte for byte and exit `0`. A usage
error must exit `2` with empty standard output.

## Stretch Goals

- Give each subcommand its own `--help`.
- Add `duration --parse`, which turns `1h2m5s` back into `3725`.

## References

- [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig):
  take the subcommand off the front of the arguments, then parse the
  rest with that subcommand's own options.
- [Python `argparse` subcommands](https://docs.python.org/3/library/argparse.html#subcommands):
  `add_subparsers(required=True)`, with one parser per subcommand.
- [Perl `Getopt::Long`](https://perldoc.perl.org/Getopt::Long):
  `GetOptionsFromArray` parses the arguments after the subcommand, and
  a hash of code references makes a dispatch table.

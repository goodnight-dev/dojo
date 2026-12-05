---
title: Cut Fields from Lines
kind: stdio
belt: yellow
topics: [text]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Print chosen fields from each line of standard input, like `cut` and
`awk '{ print $1, $3 }'` rolled into one:

```text
solution -f LIST [-d DELIM]
```

LIST is a comma-separated list of field numbers and ranges, counting
from 1: `2`, `1,3`, `2-4`, `-3` (fields 1 to 3), and `4-` (field 4 to
the last).

- Without `-d`, fields are separated by runs of spaces and tabs,
  leading and trailing blanks are ignored, and the chosen fields are
  printed joined by single spaces.
- With `-d DELIM`, fields are separated by that one character, empty
  fields count, and the chosen fields are printed joined by the same
  character.

## Constraints

- Use only the language's standard library.
- Print the chosen fields in their original order, each once, however
  LIST orders or repeats them: `-f 3,1` prints field 1, then field 3.
- Fields past the end of a line are skipped. A line with none of the
  chosen fields prints as an empty line.
- With `-d`, a line without the delimiter is a single field.
- A missing or malformed `-f` (`0`, `x`, `3-1`) is a usage error:
  print nothing and exit `2`.
- Some option parsers refuse a separate value that starts with a dash,
  as in `-f -3`, unless it is attached (`-f-3`), so no case passes one
  that way.

## Examples

`printf 'a,b,,d\n' | solution -d , -f 2-` prints `b,,d`, and
`printf '  web   80  tcp\n' | solution -f 3,1` prints `web tcp`.

## Acceptance Criteria

For each case, the fixture is piped to standard input and the program
runs with a fixed argument list. Its standard output must equal the
expected file byte for byte, and it must exit with the expected
status.

## Stretch Goals

- Add `--complement` to print every field except the chosen ones.
- Add `--output-delimiter STRING`.

## References

- [`String.prototype.split`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/split)
  takes a string or a regular expression; trim the line first for the
  blank-separated mode.
- [Python `str.split`](https://docs.python.org/3/library/stdtypes.html#str.split):
  with no argument it splits on runs of whitespace and drops leading
  and trailing blanks; with an argument it splits on exactly that
  string.
- [Perl `split`](https://perldoc.perl.org/functions/split):
  `split ' '` is the blank-separated special case. Read about its
  LIMIT argument, and about splitting on a character that is special
  in a pattern.

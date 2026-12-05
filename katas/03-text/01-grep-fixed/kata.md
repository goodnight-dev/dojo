---
title: Find Lines Containing a String
kind: stdio
belt: white
topics: [text, search]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Read text from standard input and print every line that contains the
string given as the first argument. This is `grep -F`: the string is
matched literally, so `.` and `*` mean themselves.

Exit `0` if at least one line was printed, and `1` if none was. With
no argument, print nothing and exit `2`.

## Constraints

- Use only the language's standard library.
- Matching is literal and case-sensitive: no regular expressions.
- Print the matching lines in input order, unchanged, each followed by
  a newline, even when the input's last line has none.
- An empty string matches every line.

## Examples

Given the lines `cat`, `concat`, and `dog`, `solution cat` prints
`cat` and `concat` and exits `0`, while `solution bird` prints nothing
and exits `1`.

## Acceptance Criteria

For each case, the fixture is piped to standard input and the program
runs with a fixed argument list. Its standard output must equal the
expected file byte for byte, and it must exit with the expected
status.

## Stretch Goals

- Add `-i` to ignore case.
- Read the files named after the string instead of standard input, and
  prefix each printed line with its file name.

## References

- [`String.prototype.includes`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/includes),
  with standard input read through
  [`node:readline`](https://nodejs.org/api/readline.html) or all at
  once with `readFileSync(0)`.
- [Python's `in` operator](https://docs.python.org/3/reference/expressions.html#membership-test-operations)
  on strings, iterating over
  [`sys.stdin`](https://docs.python.org/3/library/sys.html#sys.stdin)
  line by line.
- [Perl `index`](https://perldoc.perl.org/functions/index), reading
  lines with `<STDIN>`.

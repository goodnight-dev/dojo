---
title: Substitute with a Regular Expression
kind: stdio
belt: orange
topics: [text, regex]
languages: [typescript, python, perl]
services: []
estimate: 30m
source: null
---

## Problem

Build a small `sed 's/.../.../'`:

```text
solution [-g] [-i] [--literal] [--] PATTERN REPLACEMENT
```

Copy standard input to standard output, replacing the first match of
PATTERN on each line with REPLACEMENT, or every match with `-g`. `-i`
ignores case.

REPLACEMENT can refer to the match:

- `$0` is the whole match, and `$1` through `$9` are capture groups 1
  to 9. A group that took no part in the match is empty.
- `$$` is a literal `$`.
- Every other character is literal, including `\` and any `$` that
  does not start one of the forms above.

With `--literal`, PATTERN is plain text rather than a regular
expression, and REPLACEMENT is inserted exactly as given.

A missing argument, an unknown option, or a pattern that does not
compile is a usage error: print nothing and exit `2`.

## Constraints

- Use only the language's standard library.
- Each line is matched without its newline, so `$` anchors at the end
  of the line's text. Lines keep their newlines, and a last line
  without one stays without one.
- Patterns use the shared syntax from the previous kata, and the
  fixtures are ASCII.
- Each language's replacement strings have their own syntax for groups
  and escapes. REPLACEMENT uses the syntax above, so do not hand it to
  the regular-expression engine as it is.

## Examples

```text
$ printf 'Lovelace, Ada\n' | solution '^(\w+), (\w+)$' '$2 $1'
Ada Lovelace
$ printf 'cost: 5 and 10\n' | solution -g '[0-9]+' '$$$0'
cost: $5 and $10
```

## Acceptance Criteria

For each case, the fixture is piped to standard input and the program
runs with a fixed argument list. Its standard output must equal the
expected file byte for byte, and it must exit with the expected
status.

## Stretch Goals

- Accept `s/PATTERN/REPLACEMENT/FLAGS` as a single argument, as `sed`
  does, including an escaped `/` inside the pattern.
- Add `-n` to print only the lines where a substitution happened.

## References

- [`String.prototype.replace`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace)
  with a function as the replacement, and
  [`RegExp.escape`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/escape)
  for `--literal`.
- [Python `re.sub`](https://docs.python.org/3/library/re.html#re.sub)
  with a function and `count`, and
  [`re.escape`](https://docs.python.org/3/library/re.html#re.escape)
  for `--literal`.
- [Perl `s///`](https://perldoc.perl.org/perlop#Regexp-Quote-Like-Operators)
  with the `/e` modifier, which runs code for each match, and
  [`quotemeta`](https://perldoc.perl.org/functions/quotemeta) for
  `--literal`.

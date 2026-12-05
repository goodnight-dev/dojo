---
title: Search with a Regular Expression
kind: stdio
belt: yellow
topics: [text, regex, search]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Grow the search tool into `grep -E`, with the options people reach for
most:

```text
solution [-i] [-v] [-c] [-n] [-o] [--] PATTERN
```

Read standard input and print the lines that match PATTERN, a regular
expression.

- `-i` ignores case.
- `-v` selects the lines that do not match.
- `-c` prints only the number of selected lines.
- `-n` puts each line's number and a colon in front of it: `3:`.
- `-o` prints each match on its own line instead of the whole line;
  with `-n`, each match gets its line's number.

Exit `0` if any line was selected and `1` if none was. A missing
pattern, an unknown option, or a pattern that does not compile is a
usage error: print nothing and exit `2`.

## Constraints

- Use only the language's standard library.
- Patterns stay within the syntax the three engines share: character
  classes such as `[0-9]` and `\d`, anchors, quantifiers including
  `{n,m}`, groups, and alternation. The fixtures are ASCII.
- Short options may be bundled: `-in` is `-i -n`.
- `-c` prints the count even when it is zero, and then exits `1`.
- Line numbers count every input line, starting at 1.
- Every printed line ends with a newline.

## Examples

With a log on standard input, `solution -c ERROR` prints how many
lines contain `ERROR`, and `solution -on '[0-9]+ms'` prints every
duration, each prefixed with the number of the line it came from.

## Acceptance Criteria

For each case, the fixture is piped to standard input and the program
runs with a fixed argument list. Its standard output must equal the
expected file byte for byte, and it must exit with the expected
status.

## Stretch Goals

- Add `-w` to match whole words only.
- Make `-o` skip empty matches, as `grep -o` does for a pattern such
  as `a*`.

## References

- [JavaScript `RegExp`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp):
  build one with `new RegExp(pattern, flags)`, which throws on a bad
  pattern;
  [`matchAll`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/matchAll)
  needs the `g` flag.
- [Python `re`](https://docs.python.org/3/library/re.html):
  `re.compile` raises `re.error` on a bad pattern; then `search` and
  `finditer`.
- [Perl regular expressions](https://perldoc.perl.org/perlre): compile
  with `qr//` inside `eval` to catch a bad pattern; `m//g` in list
  context returns every match.

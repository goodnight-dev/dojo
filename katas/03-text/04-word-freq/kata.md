---
title: Count Word Frequencies
kind: stdio
belt: yellow
topics: [text]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Print the most frequent words in standard input, most frequent first:

```text
solution [-n N]
```

Print the top N words (default 10), one per line: the count, a space,
and the word. Order by count, highest first, and break ties
alphabetically. It is the `sort | uniq -c | sort -rn | head` pipeline
as one small program.

## Constraints

- Use only the language's standard library.
- A word is a run of ASCII letters, which may contain single
  apostrophes between letters: `don't` and `o'clock` are words, and in
  `'quoted'` the word is `quoted`. Every other character separates
  words, including digits and non-ASCII characters.
- Words are counted in lower case.
- Ties sort by the byte order of the word.
- With fewer than N distinct words, print them all. Empty input prints
  nothing.
- N must be a positive integer. Anything else is a usage error: print
  nothing and exit `2`.

## Examples

For the input `The cat saw the other cat. The end.`, the output is:

```text
3 the
2 cat
1 end
1 other
1 saw
```

## Acceptance Criteria

For each case, the fixture is piped to standard input and the program
runs with a fixed argument list. Its standard output must equal the
expected file byte for byte, and it must exit with the expected
status.

## Stretch Goals

- Count words in any script, not just ASCII (`café`, `naïve`), and
  compare how each language's regular expressions define a letter.
- Add `--stop FILE` to skip the words listed in a file.

## References

- [JavaScript `Map`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map)
  for counting, and
  [`Array.prototype.sort`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort)
  with a comparator.
- [Python `collections.Counter`](https://docs.python.org/3/library/collections.html#collections.Counter)
  for counting. `most_common` keeps tied words in the order they were
  first seen, so sort with
  [`sorted`](https://docs.python.org/3/library/functions.html#sorted)
  and a `key`.
- [Perl `sort`](https://perldoc.perl.org/functions/sort) with a block
  that compares counts with `<=>`, then words with `cmp`, and a hash
  for counting.

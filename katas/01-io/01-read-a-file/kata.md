---
title: Read a File
kind: stdio
belt: white
topics: [io, files]
languages: [typescript, python, perl]
services: []
estimate: 15m
source: null
---

## Problem

Open the file named `input.txt` in the current working directory and
write its contents to standard output, unchanged.

This is the foundation every later kata builds on: getting bytes off
disk and back out without altering them.

## Constraints

- Use only the language's standard library.
- Preserve the input exactly, including whether or not it ends in a
  newline.
- Do not print anything extra.

## Examples

Given an `input.txt` containing two lines, `hello` and `world`, the
program writes those same two lines to standard output.

## Acceptance Criteria

For each case, the program reads `input.txt` from its working
directory and its standard output equals that file byte for byte,
exiting `0`.

## Stretch Goals

- Handle a file with no trailing newline without adding one.
- Handle an empty file by producing no output.

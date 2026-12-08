import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Kata } from '../src/kata.ts';

import { gradeKata } from '../src/grade-kata.ts';
import { loadKata } from '../src/kata.ts';

const KATA_MD = `---
title: Valid Sample
kind: stdio
belt: white
topics: [io]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Read standard input and write it back unchanged.

## Constraints

Use only the standard library.

## Examples

Input \`hi\` produces output \`hi\`.

## Acceptance Criteria

Output equals input byte for byte.
`;

const ACCEPTANCE = JSON.stringify({
  cases: [{ expect: 'basic.out', input: 'basic.in', name: 'basic' }],
  mode: 'stdin',
});

const STDIN_SOLUTION =
  "import { readFileSync } from 'node:fs';\n" +
  'process.stdout.write(readFileSync(0));\n';

/**
 * The `--solutions` flag grades the canonical `solutions/` tree instead of the
 * gitignored `mat/` scratch; `gradeKata` picks the tree via `attemptsRoot`. Only
 * TypeScript is graded here so the test needs nothing beyond `node`.
 */
describe('gradeKata attemptsRoot (solutions vs mat)', () => {
  let root: string;
  let kata: Kata;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-grade-solutions-'));
    const kataDirectory = join(root, 'katas', '01-sample', '01-valid');
    await mkdir(join(kataDirectory, 'fixtures'), { recursive: true });
    await writeFile(join(kataDirectory, 'kata.md'), KATA_MD, 'utf8');
    await writeFile(join(kataDirectory, 'acceptance.json'), ACCEPTANCE, 'utf8');
    await writeFile(
      join(kataDirectory, 'fixtures', 'basic.in'),
      'hi\n',
      'utf8',
    );
    await writeFile(
      join(kataDirectory, 'fixtures', 'basic.out'),
      'hi\n',
      'utf8',
    );

    const result = await loadKata(join(root, 'katas'), '01-sample/01-valid');
    const loaded = result?.kata ?? null;
    if (loaded === null) {
      throw new Error('fixture kata failed to load');
    }
    kata = loaded;
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function writeTsAttempt(base: string): Promise<void> {
    const directory = join(root, base, '01-sample', '01-valid', 'typescript');
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'package.json'),
      '{"type":"module"}\n',
      'utf8',
    );
    await writeFile(join(directory, 'solution.ts'), STDIN_SOLUTION, 'utf8');
  }

  it('grades a canonical solution under the solutions dir', async () => {
    await writeTsAttempt('solutions');
    const lines: string[] = [];
    const summary = await gradeKata(
      kata,
      root,
      ['typescript'],
      undefined,
      (text) => {
        lines.push(text);
      },
      true,
      join(root, 'solutions'),
    );
    expect(summary).toEqual({ failed: 0, graded: 1 });
    expect(lines.join('')).toContain('PASS  basic');
  });

  it('defaults to the mat dir, ignoring the solutions tree', async () => {
    await writeTsAttempt('solutions');
    const lines: string[] = [];
    const summary = await gradeKata(
      kata,
      root,
      ['typescript'],
      undefined,
      (text) => {
        lines.push(text);
      },
      false,
    );
    expect(summary.graded).toBe(0);
  });
});

import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { carriesContent, copyPromotion } from '../src/promote.ts';

describe('carriesContent', () => {
  it('always keeps entrypoints and load-bearing config', () => {
    expect(carriesContent('solution.ts', '')).toBe(true);
    expect(carriesContent('solution.py', '')).toBe(true);
    expect(carriesContent('solution.pl', '')).toBe(true);
    expect(carriesContent('package.json', '{"type":"module"}')).toBe(true);
    expect(carriesContent('tsconfig.json', '{}')).toBe(true);
  });

  it('drops a cpanfile that declares no modules', () => {
    const scaffold =
      '# Declare dependencies here.\n# Core modules need no entry.\n';
    expect(carriesContent('cpanfile', scaffold)).toBe(false);
  });

  it('keeps a cpanfile with a requires line', () => {
    expect(carriesContent('cpanfile', "requires 'JSON::PP';\n")).toBe(true);
  });

  it('ignores a commented-out requires', () => {
    expect(carriesContent('cpanfile', "# requires 'JSON::PP';\n")).toBe(false);
  });

  it('drops a pyproject with empty dependencies', () => {
    const scaffold = '[project]\nname = "x"\ndependencies = []\n';
    expect(carriesContent('pyproject.toml', scaffold)).toBe(false);
  });

  it('keeps a pyproject that declares a dependency', () => {
    const withDep = '[project]\ndependencies = ["requests>=2"]\n';
    expect(carriesContent('pyproject.toml', withDep)).toBe(true);
  });

  it('keeps a pyproject with multi-line dependencies', () => {
    const withDep = '[project]\ndependencies = [\n  "requests",\n]\n';
    expect(carriesContent('pyproject.toml', withDep)).toBe(true);
  });

  it('keeps an unrecognized file rather than guessing', () => {
    expect(carriesContent('notes.md', 'anything')).toBe(true);
  });
});

describe('copyPromotion', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-promote-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('copies the entrypoint and drops an empty manifest', async () => {
    const src = join(root, 'perl');
    const dest = join(root, 'out', 'perl');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'solution.pl'), "say 'hi';\n", 'utf8');
    await writeFile(join(src, 'cpanfile'), '# no deps\n', 'utf8');

    const result = await copyPromotion(src, dest);

    expect(result.kept).toEqual(['solution.pl']);
    expect(result.dropped).toEqual(['cpanfile']);
    expect(await readdir(dest)).toEqual(['solution.pl']);
    expect(await readFile(join(dest, 'solution.pl'), 'utf8')).toBe(
      "say 'hi';\n",
    );
  });

  it('keeps load-bearing typescript config', async () => {
    const src = join(root, 'typescript');
    const dest = join(root, 'out', 'typescript');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'solution.ts'), 'export {};\n', 'utf8');
    await writeFile(join(src, 'package.json'), '{"type":"module"}\n', 'utf8');
    await writeFile(join(src, 'tsconfig.json'), '{}\n', 'utf8');

    const result = await copyPromotion(src, dest);

    expect([...result.kept].sort()).toEqual([
      'package.json',
      'solution.ts',
      'tsconfig.json',
    ]);
    expect(result.dropped).toEqual([]);
  });
});

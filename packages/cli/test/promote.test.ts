import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { byCodeUnit } from '../src/order.ts';
import { copyPromotion, doesCarryContent } from '../src/promote.ts';

describe('doesCarryContent', () => {
  it('always keeps entrypoints and load-bearing config', () => {
    expect(doesCarryContent('solution.ts', '')).toBe(true);
    expect(doesCarryContent('solution.py', '')).toBe(true);
    expect(doesCarryContent('solution.pl', '')).toBe(true);
    expect(doesCarryContent('package.json', '{"type":"module"}')).toBe(true);
    expect(doesCarryContent('tsconfig.json', '{}')).toBe(true);
  });

  it('drops a cpanfile that declares no modules', () => {
    const scaffold =
      '# Declare dependencies here.\n# Core modules need no entry.\n';
    expect(doesCarryContent('cpanfile', scaffold)).toBe(false);
  });

  it('keeps a cpanfile with a requires line', () => {
    expect(doesCarryContent('cpanfile', "requires 'JSON::PP';\n")).toBe(true);
  });

  it('ignores a commented-out requires', () => {
    expect(doesCarryContent('cpanfile', "# requires 'JSON::PP';\n")).toBe(
      false,
    );
  });

  it('drops a pyproject with empty dependencies', () => {
    const scaffold = '[project]\nname = "x"\ndependencies = []\n';
    expect(doesCarryContent('pyproject.toml', scaffold)).toBe(false);
  });

  it('keeps a pyproject that declares a dependency', () => {
    const withDependency = '[project]\ndependencies = ["requests>=2"]\n';
    expect(doesCarryContent('pyproject.toml', withDependency)).toBe(true);
  });

  it('keeps a pyproject with multi-line dependencies', () => {
    const withDependency = '[project]\ndependencies = [\n  "requests",\n]\n';
    expect(doesCarryContent('pyproject.toml', withDependency)).toBe(true);
  });

  it('keeps an unrecognized file rather than guessing', () => {
    expect(doesCarryContent('notes.md', 'anything')).toBe(true);
  });
});

describe('copyPromotion', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-promote-test-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  it('copies the entrypoint and drops an empty manifest', async () => {
    const source = path.join(root, 'perl');
    const destination = path.join(root, 'out', 'perl');
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, 'solution.pl'), "say 'hi';\n", 'utf8');
    await writeFile(path.join(source, 'cpanfile'), '# no deps\n', 'utf8');

    const result = await copyPromotion(source, destination);

    expect(result.kept).toStrictEqual(['solution.pl']);
    expect(result.dropped).toStrictEqual(['cpanfile']);
    await expect(readdir(destination)).resolves.toStrictEqual(['solution.pl']);
    await expect(
      readFile(path.join(destination, 'solution.pl'), 'utf8'),
    ).resolves.toBe("say 'hi';\n");
  });

  it('keeps load-bearing typescript config', async () => {
    const source = path.join(root, 'typescript');
    const destination = path.join(root, 'out', 'typescript');
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, 'solution.ts'), 'export {};\n', 'utf8');
    await writeFile(
      path.join(source, 'package.json'),
      '{"type":"module"}\n',
      'utf8',
    );
    await writeFile(path.join(source, 'tsconfig.json'), '{}\n', 'utf8');

    const result = await copyPromotion(source, destination);

    expect(result.kept.toSorted(byCodeUnit)).toStrictEqual([
      'package.json',
      'solution.ts',
      'tsconfig.json',
    ]);
    expect(result.dropped).toStrictEqual([]);
  });
});

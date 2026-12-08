import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rename,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_MTIME,
  checkFixtureTree,
  compareTree,
  loadTree,
  matchesGlob,
  materializeTree,
  parseManifest,
  readIgnore,
  readTreeSource,
  removeTree,
} from '../src/tree.ts';
import type { Tree } from '../src/tree.ts';

/** Seconds since the epoch for a UTC time. */
function utc(text: string): number {
  return Date.parse(text) / 1_000;
}

describe('readTreeSource', () => {
  it('names a fixture directory', () => {
    const errors: string[] = [];
    expect(readTreeSource('trees/root', '"tree"', errors)).toEqual({
      value: { fixture: 'trees/root' },
    });
    expect(errors).toEqual([]);
  });

  it.each(['', '../root', '/root', 'root/', 'a//b', './root'])(
    'rejects the fixture name %j',
    (name) => {
      const errors: string[] = [];
      expect(readTreeSource(name, '"tree"', errors)).toBeNull();
      expect(errors).toEqual([
        '"tree" must name a directory under fixtures/, such as "root"',
      ]);
    },
  );

  it('rejects a value that is neither a name nor a manifest', () => {
    const errors: string[] = [];
    expect(readTreeSource(['a'], '"tree"', errors)).toBeNull();
    expect(errors).toEqual([
      '"tree" must name a fixture directory or map paths to entries',
    ]);
  });

  it('parses an inline manifest into entries in path order', () => {
    const errors: string[] = [];
    const parsed = readTreeSource(
      {
        'z.txt': 'zed\n',
        'docs/': {},
        'bin/run.sh': { contents: '#!/bin/sh\n', mode: '755' },
        'old.txt': { contents: 'old\n', mtime: '2020-01-02T03:04:05Z' },
        link: { symlink: 'z.txt' },
      },
      '"tree"',
      errors,
    );
    expect(errors).toEqual([]);
    expect(parsed).toEqual({
      value: {
        inline: [
          {
            kind: 'file',
            path: 'bin/run.sh',
            contents: '#!/bin/sh\n',
            mode: 0o755,
          },
          { kind: 'dir', path: 'docs' },
          { kind: 'symlink', path: 'link', target: 'z.txt' },
          {
            kind: 'file',
            path: 'old.txt',
            contents: 'old\n',
            mtime: utc('2020-01-02T03:04:05Z'),
          },
          { kind: 'file', path: 'z.txt', contents: 'zed\n' },
        ],
      },
    });
  });
});

describe('parseManifest', () => {
  it.each([
    [{ '../x': 'a' }, 'has an invalid path "../x"'],
    [{ '/x': 'a' }, 'has an invalid path "/x"'],
    [{ 'a//b': 'a' }, 'has an invalid path "a//b"'],
    [{ 'a\\b': 'a' }, 'has an invalid path "a\\\\b"'],
    [{ 'd/': 'text' }, '"d/" is a directory, so it cannot have contents'],
    [{ 'd/': { contents: 'x' } }, 'cannot have "contents" or "symlink"'],
    [{ a: 3 }, '"a" must be a string or an object'],
    [{ a: { contents: 'x', size: 3 } }, '"a" has an unknown key "size"'],
    [{ a: { contents: 'x', mode: '999' } }, 'must be three octal digits'],
    [{ a: { contents: 'x', mode: 644 } }, 'must be three octal digits'],
    [{ a: { contents: 'x', mtime: '2024-02-30T00:00:00Z' } }, 'a UTC time'],
    [{ a: { contents: 'x', mtime: '2024-03-01 12:00:00' } }, 'a UTC time'],
    [{ a: { contents: 'x', mtime: '2024-03-01T12:00:00+01:00' } }, 'UTC'],
    [{ a: { contents: 1 } }, '"contents" and "symlink" must be strings'],
    [{ a: { contents: 'x', symlink: 'b' } }, 'cannot have both'],
    [{ a: { symlink: '../out' } }, 'stays inside the tree'],
    [{ 'd/a': { symlink: '../../out' } }, 'stays inside the tree'],
    [{ a: { symlink: '/etc/hosts' } }, 'stays inside the tree'],
    [{ a: { symlink: 'b', mode: '644' } }, 'is a link, so it cannot have'],
    [{ a: { mtime: '2024-03-01T00:00:00Z' } }, 'needs "contents" or "symlink"'],
    [{ a: 'x', 'a/': {} }, 'declares "a" twice'],
    [{ a: 'x', 'a/b': 'y' }, '"a" is not a directory, so it cannot hold "a/b"'],
  ])('rejects %j', (manifest, message) => {
    const errors: string[] = [];
    expect(parseManifest(manifest, 'tree', errors, false)).toBeNull();
    expect(errors.join('\n')).toContain(message);
  });

  it('accepts links that stay inside the tree, even dangling or looping', () => {
    const errors: string[] = [];
    const manifest = parseManifest(
      {
        'a/up': { symlink: '..' },
        'a/sibling': { symlink: '../b/missing.txt' },
        'a/self': { symlink: '.' },
      },
      'tree',
      errors,
      false,
    );
    expect(errors).toEqual([]);
    expect(manifest).toHaveLength(3);
  });

  it('lets a manifest beside a directory set the time of a file in it', () => {
    const errors: string[] = [];
    expect(
      parseManifest(
        { 'old.txt': { mtime: '2020-01-01T00:00:00Z', mode: '600' } },
        'root.meta.json',
        errors,
        true,
      ),
    ).toEqual([
      {
        kind: 'meta',
        path: 'old.txt',
        mode: 0o600,
        mtime: utc('2020-01-01T00:00:00Z'),
      },
    ]);
    expect(errors).toEqual([]);
  });

  it('rejects a metadata entry that sets nothing', () => {
    const errors: string[] = [];
    expect(
      parseManifest({ 'old.txt': {} }, 'root.meta.json', errors, true),
    ).toBeNull();
    expect(errors).toEqual([
      'root.meta.json "old.txt" sets nothing; give it a "mode" or an "mtime"',
    ]);
  });
});

describe('readIgnore', () => {
  it('takes a pattern or a list of them', () => {
    const errors: string[] = [];
    expect(readIgnore('*.log', '"ignore"', errors)).toEqual({
      value: ['*.log'],
    });
    expect(readIgnore(['.cache', '**/*.tmp'], '"ignore"', errors)).toEqual({
      value: ['.cache', '**/*.tmp'],
    });
    expect(errors).toEqual([]);
  });

  it.each([[[]], [['/abs']], [['dir/']], [['../up']], [5]])(
    'rejects %j',
    (value) => {
      const errors: string[] = [];
      expect(readIgnore(value, '"ignore"', errors)).toBeNull();
      expect(errors).toEqual([
        '"ignore" must be a glob pattern or a list of them, such as "**/*.log"',
      ]);
    },
  );
});

describe('matchesGlob', () => {
  it.each([
    ['*.log', 'app.log', true],
    ['*.log', 'logs/app.log', false],
    ['**/*.log', 'logs/app.log', true],
    ['**/*.log', 'app.log', true],
    ['*', '.hidden', true],
    ['*.log', '.app.log', true],
    ['.cache', '.cache', true],
    ['a/**', 'a', true],
    ['a/**', 'a/b/c', true],
    ['a/**/z', 'a/z', true],
    ['a/**/z', 'a/b/c/z', true],
    ['a?c', 'abc', true],
    ['a?c', 'abbc', false],
    ['a.c', 'abc', false],
    ['[ab]', '[ab]', true],
    ['[ab]', 'a', false],
    ['caf?.txt', 'café.txt', true],
  ])('%j matches %j: %s', (pattern, path, matches) => {
    expect(matchesGlob(pattern, path)).toBe(matches);
  });
});

describe('trees on disk', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-tree-'));
  });

  afterEach(async () => {
    await removeTree(root);
  });

  /** Write files under `dir`, making parent directories as needed. */
  async function write(
    dir: string,
    files: Readonly<Record<string, string>>,
  ): Promise<void> {
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), contents);
    }
  }

  /** A fixtures directory holding one fixture tree and its manifest. */
  async function fixtureTree(
    files: Readonly<Record<string, string>>,
    manifest?: unknown,
  ): Promise<string> {
    const fixturesDir = join(root, 'fixtures');
    await write(join(fixturesDir, 'tree'), files);
    if (manifest !== undefined) {
      await writeFile(
        join(fixturesDir, 'tree.meta.json'),
        JSON.stringify(manifest),
      );
    }
    return fixturesDir;
  }

  async function newDir(name: string): Promise<string> {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  describe('materializeTree', () => {
    it('copies a fixture directory and applies its manifest', async () => {
      const fixturesDir = await fixtureTree(
        { 'a.txt': 'alpha\n', 'docs/guide.md': '# Guide\n', 'run.sh': 'x' },
        {
          'empty/': {},
          'docs/': { mtime: '2024-03-01T00:00:00Z' },
          'a.txt': { mtime: '2020-01-02T03:04:05Z' },
          'run.sh': { mode: '755' },
          'dist/out.txt': 'built\n',
          'link.txt': { symlink: 'a.txt' },
        },
      );
      const dest = await newDir('case');
      await materializeTree(
        await loadTree(fixturesDir, { fixture: 'tree' }),
        dest,
      );

      expect(await readFile(join(dest, 'a.txt'), 'utf8')).toBe('alpha\n');
      expect(await readFile(join(dest, 'dist/out.txt'), 'utf8')).toBe(
        'built\n',
      );
      expect(await readlink(join(dest, 'link.txt'))).toBe('a.txt');
      expect((await stat(join(dest, 'empty'))).isDirectory()).toBe(true);

      const mode = async (path: string): Promise<number> =>
        (await lstat(join(dest, path))).mode & 0o777;
      expect(await mode('a.txt')).toBe(0o644);
      expect(await mode('docs')).toBe(0o755);
      expect(await mode('empty')).toBe(0o755);
      expect(await mode('run.sh')).toBe(0o755);

      const mtime = async (path: string): Promise<number> =>
        Math.floor((await lstat(join(dest, path))).mtimeMs / 1_000);
      expect(await mtime('a.txt')).toBe(utc('2020-01-02T03:04:05Z'));
      expect(await mtime('docs')).toBe(utc('2024-03-01T00:00:00Z'));
      expect(await mtime('docs/guide.md')).toBe(DEFAULT_MTIME);
      expect(await mtime('empty')).toBe(DEFAULT_MTIME);
      expect(await mtime('link.txt')).toBe(DEFAULT_MTIME);
      expect(await mtime('.')).toBe(DEFAULT_MTIME);
    });

    it('builds an inline tree', async () => {
      const errors: string[] = [];
      const source = readTreeSource(
        { 'notes/today.txt': 'hi\n', 'tmp/': { mode: '700' } },
        '"tree"',
        errors,
      )?.value;
      expect(source).toBeDefined();
      if (source === undefined) {
        return;
      }
      const dest = await newDir('case');
      await materializeTree(await loadTree(root, source), dest);
      expect(await readFile(join(dest, 'notes/today.txt'), 'utf8')).toBe(
        'hi\n',
      );
      expect((await lstat(join(dest, 'tmp'))).mode & 0o777).toBe(0o700);
    });
  });

  describe('compareTree', () => {
    /** The inline tree for a manifest. */
    function inline(manifest: Readonly<Record<string, unknown>>): Tree {
      const errors: string[] = [];
      const parsed = parseManifest(manifest, 'tree', errors, false);
      expect(errors).toEqual([]);
      return { dir: null, manifest: parsed ?? [] };
    }

    it('matches a tree with the same paths, types, bytes, and links', async () => {
      const dest = await newDir('case');
      await write(dest, { 'a.txt': 'alpha\n', 'docs/guide.md': '# Guide\n' });
      await mkdir(join(dest, 'empty'));
      await symlink('a.txt', join(dest, 'link'));
      expect(
        await compareTree(
          dest,
          inline({
            'a.txt': 'alpha\n',
            'docs/guide.md': '# Guide\n',
            'empty/': {},
            link: { symlink: 'a.txt' },
          }),
        ),
      ).toBeNull();
    });

    it('lists missing, extra, and changed paths, each directory once', async () => {
      const dest = await newDir('case');
      await write(dest, {
        'a.txt': 'alpha!\n',
        'build/x.o': 'x',
        'build/y.o': 'y',
        'out/file.txt': 'now a directory',
      });
      await symlink('b.txt', join(dest, 'link'));
      expect(
        await compareTree(
          dest,
          inline({
            'a.txt': 'alpha\n',
            'docs/guide.md': '# Guide\n',
            'docs/api.md': '# API\n',
            out: 'a file\n',
            link: { symlink: 'a.txt' },
          }),
        ),
      ).toBe(
        [
          'tree does not match (1 missing, 1 extra, 3 changed)',
          '  missing  docs/',
          '  extra    build/',
          '  changed  a.txt: contents differ at byte 5 (expected 6 bytes, got 7)',
          '  changed  link: expected a link to "a.txt", got "b.txt"',
          '  changed  out: expected a file, got a directory',
        ].join('\n'),
      );
    });

    it('compares a mode or a time only where the expected tree sets one', async () => {
      const dest = await newDir('case');
      await write(dest, { 'run.sh': 'x', 'old.txt': 'o', 'new.txt': 'n' });
      await chmod(join(dest, 'run.sh'), 0o644);
      await utimes(join(dest, 'old.txt'), 0, utc('2021-06-01T00:00:00Z'));
      expect(
        await compareTree(
          dest,
          inline({
            'run.sh': { contents: 'x', mode: '755' },
            'old.txt': { contents: 'o', mtime: '2020-01-01T00:00:00Z' },
            'new.txt': 'n',
          }),
        ),
      ).toBe(
        [
          'tree does not match (2 changed)',
          '  changed  old.txt: expected mtime 2020-01-01T00:00:00Z, got 2021-06-01T00:00:00Z',
          '  changed  run.sh: expected mode 755, got 644',
        ].join('\n'),
      );
    });

    it('leaves out ignored paths on both sides', async () => {
      const dest = await newDir('case');
      await write(dest, {
        'a.txt': 'alpha\n',
        '.cache/state.json': '{}',
        'logs/run.log': 'noise',
      });
      expect(
        await compareTree(
          dest,
          inline({ 'a.txt': 'alpha\n', 'notes.log': 'expected but ignored' }),
          ['.cache', '**/*.log'],
        ),
      ).toBe(['tree does not match (1 extra)', '  extra    logs/'].join('\n'));
    });

    it('stops listing after ten paths', async () => {
      const dest = await newDir('case');
      const files: Record<string, string> = {};
      for (let index = 0; index < 13; index += 1) {
        files[`f${String(index).padStart(2, '0')}.txt`] = 'x';
      }
      await write(dest, files);
      const report = await compareTree(dest, inline({}));
      expect(report?.split('\n')).toHaveLength(12);
      expect(report).toContain('tree does not match (13 extra)');
      expect(report?.endsWith('  … and 3 more')).toBe(true);
    });

    it('compares against a fixture directory and its manifest', async () => {
      const fixturesDir = await fixtureTree(
        { 'a.txt': 'alpha\n' },
        { 'empty/': {}, 'a.txt': { mtime: '2020-01-01T00:00:00Z' } },
      );
      const tree = await loadTree(fixturesDir, { fixture: 'tree' });
      const dest = await newDir('case');
      await materializeTree(tree, dest);
      expect(await compareTree(dest, tree)).toBeNull();
      await writeFile(join(dest, 'a.txt'), 'alpha\n');
      expect(await compareTree(dest, tree)).toContain(
        'a.txt: expected mtime 2020-01-01T00:00:00Z, got ',
      );
    });
  });

  describe('removeTree', () => {
    it('removes a tree whose directory shuts out its owner', async () => {
      const dest = await newDir('case');
      await write(dest, { 'locked/inner/a.txt': 'a' });
      await chmod(join(dest, 'locked/inner'), 0o000);
      await chmod(join(dest, 'locked'), 0o500);
      await removeTree(dest);
      await expect(lstat(dest)).rejects.toThrow();
    });

    it('removes a tree nested past the system path limit', async () => {
      const dest = await newDir('case');
      const name = 'd'.repeat(200);
      await write(dest, { [`${name}/bottom.txt`]: 'b' });
      // Nest the tree one level deeper each time by renaming at the top, so
      // that no call here needs a long path. It ends up over 6000 bytes deep.
      for (let level = 0; level < 30; level += 1) {
        await mkdir(join(dest, 'next'));
        await rename(join(dest, name), join(dest, 'next', name));
        await rename(join(dest, 'next'), join(dest, name));
      }
      await chmod(join(dest, name, name), 0o500);
      await removeTree(dest);
      await expect(lstat(dest)).rejects.toThrow();
    });
  });

  describe('checkFixtureTree', () => {
    async function check(fixturesDir: string): Promise<string[]> {
      const errors: string[] = [];
      await checkFixtureTree(fixturesDir, 'tree', errors);
      return errors;
    }

    it('accepts a directory of files with a manifest that fits it', async () => {
      const fixturesDir = await fixtureTree(
        { 'a.txt': 'a', 'docs/b.md': 'b' },
        { 'a.txt': { mtime: '2020-01-01T00:00:00Z' }, 'docs/': {}, 'c/': {} },
      );
      expect(await check(fixturesDir)).toEqual([]);
    });

    it('reports a missing tree, and a file where a tree should be', async () => {
      expect(await check(join(root, 'nowhere'))).toEqual([
        'missing fixture tree "tree"',
      ]);
      await write(root, { 'fixtures/tree': 'not a directory' });
      expect(await check(join(root, 'fixtures'))).toEqual([
        'fixture tree "tree" is not a directory',
      ]);
    });

    it('rejects a committed link', async () => {
      const fixturesDir = await fixtureTree({ 'a.txt': 'a' });
      await symlink('a.txt', join(fixturesDir, 'tree', 'link'));
      expect(await check(fixturesDir)).toEqual([
        'fixture tree "tree" holds a symbolic link, "link"; declare it in tree.meta.json instead',
      ]);
    });

    it('reports a manifest that is not JSON', async () => {
      const fixturesDir = await fixtureTree({ 'a.txt': 'a' });
      await writeFile(join(fixturesDir, 'tree.meta.json'), '{oops');
      const errors = await check(fixturesDir);
      expect(errors.join('\n')).toContain('tree.meta.json is not valid JSON');
    });

    it('reports manifest entries that do not fit the directory', async () => {
      const fixturesDir = await fixtureTree(
        { 'a.txt': 'a', 'docs/b.md': 'b' },
        {
          'a.txt/x': 'inside a file',
          'docs/b.md': 'already there',
          'docs/': { mtime: '2020-01-01T00:00:00Z' },
          'a.txt/': {},
          'gone.txt': { mtime: '2020-01-01T00:00:00Z' },
        },
      );
      expect(await check(fixturesDir)).toEqual(
        expect.arrayContaining([
          'tree.meta.json "a.txt/" is a file in the directory',
          'tree.meta.json "a.txt/x" is inside "a.txt", which is a file in the directory',
          'tree.meta.json "docs/b.md" is already in the directory',
          'tree.meta.json "gone.txt" is not a file in the directory',
        ]),
      );
    });

    it('asks for a trailing slash on a directory given only metadata', async () => {
      const fixturesDir = await fixtureTree(
        { 'docs/b.md': 'b' },
        { docs: { mtime: '2020-01-01T00:00:00Z' } },
      );
      expect(await check(fixturesDir)).toEqual([
        'tree.meta.json "docs" is a directory; end it with "/"',
      ]);
    });
  });
});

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
import path from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';

import { allInSequence } from '../src/sequence.ts';
import type { Tree } from '../src/tree.ts';
import {
  checkFixtureTree,
  compareTree,
  DEFAULT_MTIME,
  doesMatchGlob,
  loadTree,
  materializeTree,
  parseManifest,
  readIgnore,
  readTreeSource,
  removeTree,
} from '../src/tree.ts';

const MS_PER_SECOND = 1_000;
/** The permission bits of a mode, without the file type. */
const PERMISSION_BITS = 0o777;
const FILE_MODE = 0o644;
const DIRECTORY_MODE = 0o755;
const EXECUTABLE_MODE = 0o755;
/** Read, write, and search for the owner alone. */
const OWNER_ONLY = 0o700;
/** Read and search for the owner, so nothing inside can be removed. */
const READ_ONLY = 0o500;
/** A value that is not a list of patterns. */
const NOT_A_LIST = 5;

/** Seconds since the epoch for a UTC time. */
function utc(text: string): number {
  return Date.parse(text) / MS_PER_SECOND;
}

describe('readTreeSource', () => {
  it('names a fixture directory', () => {
    const errors: string[] = [];
    expect(readTreeSource('trees/root', '"tree"', errors)).toStrictEqual({
      value: { fixture: 'trees/root' },
    });
    expect(errors).toStrictEqual([]);
  });

  it.each(['', '../root', '/root', 'root/', 'a//b', './root'])(
    'rejects the fixture name %j',
    (name) => {
      const errors: string[] = [];
      expect(readTreeSource(name, '"tree"', errors)).toBeUndefined();
      expect(errors).toStrictEqual([
        '"tree" must name a directory under fixtures/, such as "root"',
      ]);
    },
  );

  it('rejects a value that is neither a name nor a manifest', () => {
    const errors: string[] = [];
    expect(readTreeSource(['a'], '"tree"', errors)).toBeUndefined();
    expect(errors).toStrictEqual([
      '"tree" must name a fixture directory or map paths to entries',
    ]);
  });

  it('parses an inline manifest into entries in path order', () => {
    const errors: string[] = [];
    const parsed = readTreeSource(
      {
        'bin/run.sh': { contents: '#!/bin/sh\n', mode: '755' },
        'docs/': {},
        link: { symlink: 'z.txt' },
        'old.txt': { contents: 'old\n', mtime: '2020-01-02T03:04:05Z' },
        'z.txt': 'zed\n',
      },
      '"tree"',
      errors,
    );
    expect(errors).toStrictEqual([]);
    expect(parsed).toStrictEqual({
      value: {
        inline: [
          {
            contents: '#!/bin/sh\n',
            kind: 'file',
            mode: 0o755,
            path: 'bin/run.sh',
          },
          { kind: 'dir', path: 'docs' },
          { kind: 'symlink', path: 'link', target: 'z.txt' },
          {
            contents: 'old\n',
            kind: 'file',
            mtime: utc('2020-01-02T03:04:05Z'),
            path: 'old.txt',
          },
          { contents: 'zed\n', kind: 'file', path: 'z.txt' },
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
    [{ a: { mode: '644', symlink: 'b' } }, 'is a link, so it cannot have'],
    [{ a: { mtime: '2024-03-01T00:00:00Z' } }, 'needs "contents" or "symlink"'],
    [{ a: 'x', 'a/': {} }, 'declares "a" twice'],
    [{ a: 'x', 'a/b': 'y' }, '"a" is not a directory, so it cannot hold "a/b"'],
  ])('rejects %j', (manifest, message) => {
    const errors: string[] = [];
    expect(
      parseManifest(manifest, { isMetaAllowed: false, what: 'tree' }, errors),
    ).toBeUndefined();
    expect(errors.join('\n')).toContain(message);
  });

  it('accepts links that stay inside the tree, even dangling or looping', () => {
    const errors: string[] = [];
    const links = {
      'a/self': { symlink: '.' },
      'a/sibling': { symlink: '../b/missing.txt' },
      'a/up': { symlink: '..' },
    };
    const manifest = parseManifest(
      links,
      { isMetaAllowed: false, what: 'tree' },
      errors,
    );
    expect(errors).toStrictEqual([]);
    expect(manifest).toHaveLength(Object.keys(links).length);
  });

  it('lets a manifest beside a directory set the time of a file in it', () => {
    const errors: string[] = [];
    expect(
      parseManifest(
        { 'old.txt': { mode: '600', mtime: '2020-01-01T00:00:00Z' } },
        { isMetaAllowed: true, what: 'root.meta.json' },
        errors,
      ),
    ).toStrictEqual([
      {
        kind: 'meta',
        mode: 0o600,
        mtime: utc('2020-01-01T00:00:00Z'),
        path: 'old.txt',
      },
    ]);
    expect(errors).toStrictEqual([]);
  });

  it('rejects a metadata entry that sets nothing', () => {
    const errors: string[] = [];
    expect(
      parseManifest(
        { 'old.txt': {} },
        { isMetaAllowed: true, what: 'root.meta.json' },
        errors,
      ),
    ).toBeUndefined();
    expect(errors).toStrictEqual([
      'root.meta.json "old.txt" sets nothing; give it a "mode" or an "mtime"',
    ]);
  });
});

describe('readIgnore', () => {
  it('takes a pattern or a list of them', () => {
    const errors: string[] = [];
    expect(readIgnore('*.log', '"ignore"', errors)).toStrictEqual({
      value: ['*.log'],
    });
    expect(
      readIgnore(['.cache', '**/*.tmp'], '"ignore"', errors),
    ).toStrictEqual({
      value: ['.cache', '**/*.tmp'],
    });
    expect(errors).toStrictEqual([]);
  });

  it.each([[[]], [['/abs']], [['dir/']], [['../up']], [NOT_A_LIST]])(
    'rejects %j',
    (value) => {
      const errors: string[] = [];
      expect(readIgnore(value, '"ignore"', errors)).toBeUndefined();
      expect(errors).toStrictEqual([
        '"ignore" must be a glob pattern or a list of them, such as "**/*.log"',
      ]);
    },
  );
});

describe('doesMatchGlob', () => {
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
  ])('%j matches %j: %s', (pattern, entryPath, matches) => {
    expect(doesMatchGlob(pattern, entryPath)).toBe(matches);
  });
});

async function check(fixturesDirectory: string): Promise<string[]> {
  const errors: string[] = [];
  await checkFixtureTree(fixturesDirectory, 'tree', errors);
  return errors;
}

/** The inline tree for a manifest. */
function inline(manifest: Readonly<Record<string, unknown>>): Tree {
  const errors: string[] = [];
  const parsed = parseManifest(
    manifest,
    { isMetaAllowed: false, what: 'tree' },
    errors,
  );
  expect(errors).toStrictEqual([]);
  return { dir: undefined, manifest: parsed ?? [] };
}

/** Write files under `directory`, making parent directories as needed. */
async function write(
  directory: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([filePath, contents]) => {
      await mkdir(path.dirname(path.join(directory, filePath)), {
        recursive: true,
      });
      await writeFile(path.join(directory, filePath), contents);
    }),
  );
}

describe('trees on disk', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-tree-'));
  });

  afterEach(async () => {
    await removeTree(root);
  });

  /** A fixtures directory holding one fixture tree and its manifest. */
  async function fixtureTree(
    files: Readonly<Record<string, string>>,
    manifest?: unknown,
  ): Promise<string> {
    const fixturesDirectory = path.join(root, 'fixtures');
    await write(path.join(fixturesDirectory, 'tree'), files);
    if (manifest !== undefined) {
      await writeFile(
        path.join(fixturesDirectory, 'tree.meta.json'),
        JSON.stringify(manifest),
      );
    }
    return fixturesDirectory;
  }

  async function caseDirectory(): Promise<string> {
    const directory = path.join(root, 'case');
    await mkdir(directory, { recursive: true });
    return directory;
  }

  describe('materializeTree', () => {
    it('copies a fixture directory and applies its manifest', async () => {
      const fixturesDirectory = await fixtureTree(
        { 'a.txt': 'alpha\n', 'docs/guide.md': '# Guide\n', 'run.sh': 'x' },
        {
          'a.txt': { mtime: '2020-01-02T03:04:05Z' },
          'dist/out.txt': 'built\n',
          'docs/': { mtime: '2024-03-01T00:00:00Z' },
          'empty/': {},
          'link.txt': { symlink: 'a.txt' },
          'run.sh': { mode: '755' },
        },
      );
      const destination = await caseDirectory();
      await materializeTree(
        await loadTree(fixturesDirectory, { fixture: 'tree' }),
        destination,
      );

      await expect(
        readFile(path.join(destination, 'a.txt'), 'utf8'),
      ).resolves.toBe('alpha\n');
      await expect(
        readFile(path.join(destination, 'dist/out.txt'), 'utf8'),
      ).resolves.toBe('built\n');
      await expect(readlink(path.join(destination, 'link.txt'))).resolves.toBe(
        'a.txt',
      );
      const empty = await stat(path.join(destination, 'empty'));
      expect(empty.isDirectory()).toBe(true);

      const mode = async (entryPath: string): Promise<number> => {
        const stats = await lstat(path.join(destination, entryPath));
        return stats.mode & PERMISSION_BITS;
      };
      await expect(mode('a.txt')).resolves.toBe(FILE_MODE);
      await expect(mode('docs')).resolves.toBe(DIRECTORY_MODE);
      await expect(mode('empty')).resolves.toBe(DIRECTORY_MODE);
      await expect(mode('run.sh')).resolves.toBe(EXECUTABLE_MODE);

      const mtime = async (entryPath: string): Promise<number> => {
        const stats = await lstat(path.join(destination, entryPath));
        return Math.floor(stats.mtimeMs / MS_PER_SECOND);
      };
      await expect(mtime('a.txt')).resolves.toBe(utc('2020-01-02T03:04:05Z'));
      await expect(mtime('docs')).resolves.toBe(utc('2024-03-01T00:00:00Z'));
      await expect(mtime('docs/guide.md')).resolves.toBe(DEFAULT_MTIME);
      await expect(mtime('empty')).resolves.toBe(DEFAULT_MTIME);
      await expect(mtime('link.txt')).resolves.toBe(DEFAULT_MTIME);
      await expect(mtime('.')).resolves.toBe(DEFAULT_MTIME);
    });

    it('builds an inline tree', async () => {
      const errors: string[] = [];
      const source = readTreeSource(
        { 'notes/today.txt': 'hi\n', 'tmp/': { mode: '700' } },
        '"tree"',
        errors,
      )?.value;
      assert(source !== undefined, 'expected the inline tree to be read');
      const destination = await caseDirectory();
      await materializeTree(await loadTree(root, source), destination);
      await expect(
        readFile(path.join(destination, 'notes/today.txt'), 'utf8'),
      ).resolves.toBe('hi\n');
      const temporary = await lstat(path.join(destination, 'tmp'));
      expect(temporary.mode & PERMISSION_BITS).toBe(OWNER_ONLY);
    });
  });

  describe('compareTree', () => {
    it('matches a tree with the same paths, types, bytes, and links', async () => {
      const destination = await caseDirectory();
      await write(destination, {
        'a.txt': 'alpha\n',
        'docs/guide.md': '# Guide\n',
      });
      await mkdir(path.join(destination, 'empty'));
      await symlink('a.txt', path.join(destination, 'link'));
      await expect(
        compareTree(
          destination,
          inline({
            'a.txt': 'alpha\n',
            'docs/guide.md': '# Guide\n',
            'empty/': {},
            link: { symlink: 'a.txt' },
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('lists missing, extra, and changed paths, each directory once', async () => {
      const destination = await caseDirectory();
      await write(destination, {
        'a.txt': 'alpha!\n',
        'build/x.o': 'x',
        'build/y.o': 'y',
        'out/file.txt': 'now a directory',
      });
      await symlink('b.txt', path.join(destination, 'link'));
      await expect(
        compareTree(
          destination,
          inline({
            'a.txt': 'alpha\n',
            'docs/api.md': '# API\n',
            'docs/guide.md': '# Guide\n',
            link: { symlink: 'a.txt' },
            out: 'a file\n',
          }),
        ),
      ).resolves.toBe(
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
      const destination = await caseDirectory();
      await write(destination, {
        'new.txt': 'n',
        'old.txt': 'o',
        'run.sh': 'x',
      });
      await chmod(path.join(destination, 'run.sh'), FILE_MODE);
      await utimes(
        path.join(destination, 'old.txt'),
        0,
        utc('2021-06-01T00:00:00Z'),
      );
      await expect(
        compareTree(
          destination,
          inline({
            'new.txt': 'n',
            'old.txt': { contents: 'o', mtime: '2020-01-01T00:00:00Z' },
            'run.sh': { contents: 'x', mode: '755' },
          }),
        ),
      ).resolves.toBe(
        [
          'tree does not match (2 changed)',
          '  changed  old.txt: expected mtime 2020-01-01T00:00:00Z, got 2021-06-01T00:00:00Z',
          '  changed  run.sh: expected mode 755, got 644',
        ].join('\n'),
      );
    });

    it('leaves out ignored paths on both sides', async () => {
      const destination = await caseDirectory();
      await write(destination, {
        '.cache/state.json': '{}',
        'a.txt': 'alpha\n',
        'logs/run.log': 'noise',
      });
      await expect(
        compareTree(
          destination,
          inline({ 'a.txt': 'alpha\n', 'notes.log': 'expected but ignored' }),
          ['.cache', '**/*.log'],
        ),
      ).resolves.toBe(
        ['tree does not match (1 extra)', '  extra    logs/'].join('\n'),
      );
    });

    it('stops listing after ten paths', async () => {
      const extraFiles = 13;
      const listedPaths = 10;
      const destination = await caseDirectory();
      const files: Record<string, string> = {};
      for (let index = 0; index < extraFiles; index += 1) {
        files[
          `f${String(index).padStart(String(extraFiles).length, '0')}.txt`
        ] = 'x';
      }
      await write(destination, files);
      const report = await compareTree(destination, inline({}));
      const [summary, ...rest] = report?.split('\n') ?? [];
      expect(summary).toBe(`tree does not match (${String(extraFiles)} extra)`);
      expect(rest.slice(0, -1)).toHaveLength(listedPaths);
      expect(rest.at(-1)).toBe(
        `  … and ${String(extraFiles - listedPaths)} more`,
      );
    });

    it('compares against a fixture directory and its manifest', async () => {
      const fixturesDirectory = await fixtureTree(
        { 'a.txt': 'alpha\n' },
        { 'a.txt': { mtime: '2020-01-01T00:00:00Z' }, 'empty/': {} },
      );
      const tree = await loadTree(fixturesDirectory, { fixture: 'tree' });
      const destination = await caseDirectory();
      await materializeTree(tree, destination);
      await expect(compareTree(destination, tree)).resolves.toBeUndefined();
      await writeFile(path.join(destination, 'a.txt'), 'alpha\n');
      await expect(compareTree(destination, tree)).resolves.toContain(
        'a.txt: expected mtime 2020-01-01T00:00:00Z, got ',
      );
    });
  });

  describe('removeTree', () => {
    it('removes a tree whose directory shuts out its owner', async () => {
      const destination = await caseDirectory();
      await write(destination, { 'locked/inner/a.txt': 'a' });
      await chmod(path.join(destination, 'locked/inner'), 0o000);
      await chmod(path.join(destination, 'locked'), READ_ONLY);
      await removeTree(destination);
      await expect(lstat(destination)).rejects.toThrow('ENOENT');
    });

    it('removes a tree nested past the system path limit', async () => {
      const destination = await caseDirectory();
      const nameLength = 200;
      const name = 'd'.repeat(nameLength);
      await write(destination, { [`${name}/bottom.txt`]: 'b' });
      // Nest the tree one level deeper each time by renaming at the top, so
      // that no call here needs a long path. It ends up over 6000 bytes deep.
      await allInSequence(Array.from({ length: 30 }), async () => {
        await mkdir(path.join(destination, 'next'));
        await rename(
          path.join(destination, name),
          path.join(destination, 'next', name),
        );
        await rename(
          path.join(destination, 'next'),
          path.join(destination, name),
        );
      });
      await chmod(path.join(destination, name, name), READ_ONLY);
      await removeTree(destination);
      await expect(lstat(destination)).rejects.toThrow('ENOENT');
    });
  });

  describe('checkFixtureTree', () => {
    it('accepts a directory of files with a manifest that fits it', async () => {
      const fixturesDirectory = await fixtureTree(
        { 'a.txt': 'a', 'docs/b.md': 'b' },
        { 'a.txt': { mtime: '2020-01-01T00:00:00Z' }, 'c/': {}, 'docs/': {} },
      );
      await expect(check(fixturesDirectory)).resolves.toStrictEqual([]);
    });

    it('reports a missing tree, and a file where a tree should be', async () => {
      await expect(check(path.join(root, 'nowhere'))).resolves.toStrictEqual([
        'missing fixture tree "tree"',
      ]);
      await write(root, { 'fixtures/tree': 'not a directory' });
      await expect(check(path.join(root, 'fixtures'))).resolves.toStrictEqual([
        'fixture tree "tree" is not a directory',
      ]);
    });

    it('rejects a committed link', async () => {
      const fixturesDirectory = await fixtureTree({ 'a.txt': 'a' });
      await symlink('a.txt', path.join(fixturesDirectory, 'tree', 'link'));
      await expect(check(fixturesDirectory)).resolves.toStrictEqual([
        'fixture tree "tree" holds a symbolic link, "link"; declare it in tree.meta.json instead',
      ]);
    });

    it('reports a manifest that is not JSON', async () => {
      const fixturesDirectory = await fixtureTree({ 'a.txt': 'a' });
      await writeFile(path.join(fixturesDirectory, 'tree.meta.json'), '{oops');
      const errors = await check(fixturesDirectory);
      expect(errors.join('\n')).toContain('tree.meta.json is not valid JSON');
    });

    it('reports manifest entries that do not fit the directory', async () => {
      const fixturesDirectory = await fixtureTree(
        { 'a.txt': 'a', 'docs/b.md': 'b' },
        {
          'a.txt/': {},
          'a.txt/x': 'inside a file',
          'docs/': { mtime: '2020-01-01T00:00:00Z' },
          'docs/b.md': 'already there',
          'gone.txt': { mtime: '2020-01-01T00:00:00Z' },
        },
      );
      await expect(check(fixturesDirectory)).resolves.toStrictEqual(
        expect.arrayContaining([
          'tree.meta.json "a.txt/" is a file in the directory',
          'tree.meta.json "a.txt/x" is inside "a.txt", which is a file in the directory',
          'tree.meta.json "docs/b.md" is already in the directory',
          'tree.meta.json "gone.txt" is not a file in the directory',
        ]),
      );
    });

    it('asks for a trailing slash on a directory given only metadata', async () => {
      const fixturesDirectory = await fixtureTree(
        { 'docs/b.md': 'b' },
        { docs: { mtime: '2020-01-01T00:00:00Z' } },
      );
      await expect(check(fixturesDirectory)).resolves.toStrictEqual([
        'tree.meta.json "docs" is a directory; end it with "/"',
      ]);
    });
  });
});

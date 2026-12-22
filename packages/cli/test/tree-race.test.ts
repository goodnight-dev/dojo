import { execFileSync } from 'node:child_process';
import type { PathLike } from 'node:fs';
import { renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type * as FileSystem from 'node:fs/promises';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Tree } from '../src/tree.ts';
import { compareTree, parseManifest, removeTree } from '../src/tree.ts';

/** When a race makes its change: just before the call on its path, or just after it returns. */
type Moment = 'after' | 'before';

/** Where a test's files live. */
interface Places {
  /** The file the walk lists, `a.txt` in the tree. */
  readonly file: string;
  /** A file outside the tree. */
  readonly secret: string;
  /** The directory compared. */
  readonly tree: string;
}

/** A change to one path, standing in for a process still writing the tree. */
interface Race {
  readonly change: () => void;
  readonly moment: Moment;
}

const MS_PER_SECOND = 1_000;
const FILE_MODE = 0o644;
/** Read and write for the owner alone. */
const OWNER_READ_WRITE = 0o600;
/** No permission for anyone, so the owner cannot open the file. */
const NO_ACCESS = 0o000;

// Each race waits on a path and is run once, around the first lstat or open
// of that path. The grader lists a tree before it reads anything in it, so
// the change lands after the walk, at a fixed point in the read.
const { raced, races } = vi.hoisted(() => {
  const pending = new Map<string, Race>();
  return {
    raced:
      <A extends readonly [PathLike, ...unknown[]], R>(
        call: (...callArguments: A) => Promise<R>,
      ) =>
      async (...callArguments: A): Promise<R> => {
        const key = String(callArguments[0]);
        const race = pending.get(key);
        pending.delete(key);
        if (race?.moment === 'before') {
          race.change();
        }
        const result = await call(...callArguments);
        if (race?.moment === 'after') {
          race.change();
        }
        return result;
      },
    races: pending,
  };
});

/* eslint-disable-next-line vitest/prefer-import-in-mock -- The typed form
   asks each stand-in to match the module's own type, and the one `raced`
   makes for `lstat` takes only the last of its three overloads. */
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FileSystem>();
  return { ...actual, lstat: raced(actual.lstat), open: raced(actual.open) };
});

/** What compareTree reports for a path that changed while it was read. */
function changed(shownPath: string): string {
  return `could not read the tree: ${JSON.stringify(shownPath)} changed during the read`;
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

/** Make `change` at `moment` around the grader's first call on `full`. */
function raceOn(full: string, moment: Moment, change: () => void): void {
  races.set(full, { change, moment });
}

/** Seconds since the epoch for a UTC time. */
function utc(text: string): number {
  return Date.parse(text) / MS_PER_SECOND;
}

describe('compareTree while the tree changes', () => {
  let places: Places;
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-tree-race-'));
    const tree = path.join(root, 'tree');
    places = {
      file: path.join(tree, 'a.txt'),
      secret: path.join(root, 'secret.txt'),
      tree,
    };
    await mkdir(tree);
    await writeFile(places.secret, 'secret\n');
  });

  afterEach(async () => {
    races.clear();
    await removeTree(root);
  });

  it.each([
    {
      change: ({ file, secret }: Places): void => {
        rmSync(file);
        symlinkSync(secret, file);
      },
      what: 'replaced by a link to a file outside the tree',
    },
    {
      change: ({ file }: Places): void => {
        rmSync(file);
        execFileSync('mkfifo', [file]);
      },
      what: 'replaced by a FIFO with no writer',
    },
    {
      change: ({ file }: Places): void => {
        rmSync(file);
      },
      what: 'removed',
    },
    {
      change: ({ tree }: Places): void => {
        rmSync(tree, { recursive: true });
        writeFileSync(tree, 'a file now\n');
      },
      what: 'whose directory became a file',
    },
  ])('fails a file $what before it is read', async ({ change }) => {
    await writeFile(places.file, 'alpha\n');
    raceOn(places.file, 'before', () => {
      change(places);
    });
    // The expected file holds what the link points to, so a grader that
    // followed the link would pass the case.
    await expect(
      compareTree(places.tree, inline({ 'a.txt': 'secret\n' })),
    ).resolves.toBe(changed('a.txt'));
  });

  it('reports a file replaced after it was opened with the bytes, mode, and time it had', async () => {
    const { file, tree } = places;
    const original = '2020-01-01T00:00:00Z';
    await writeFile(file, 'original\n');
    await chmod(file, OWNER_READ_WRITE);
    await utimes(file, utc(original), utc(original));
    const replacement = path.join(root, 'replacement.txt');
    const later = utc('2024-06-01T00:00:00Z');
    await writeFile(replacement, 'replacement\n');
    await chmod(replacement, FILE_MODE);
    await utimes(replacement, later, later);
    raceOn(file, 'after', () => {
      renameSync(replacement, file);
    });
    await expect(
      compareTree(
        tree,
        inline({
          'a.txt': { contents: 'original\n', mode: '600', mtime: original },
        }),
      ),
    ).resolves.toBeUndefined();
    // The file the grader opened was replaced while it read it.
    await expect(readFile(file, 'utf8')).resolves.toBe('replacement\n');
  });

  it('fails a directory replaced by a file before it is read', async () => {
    const directory = path.join(places.tree, 'd');
    await mkdir(directory);
    raceOn(directory, 'before', () => {
      rmSync(directory, { recursive: true });
      writeFileSync(directory, 'a file now\n');
    });
    await expect(compareTree(places.tree, inline({ 'd/': {} }))).resolves.toBe(
      changed('d/'),
    );
  });

  it('fails a link replaced by a file between its lstat and its readlink', async () => {
    const link = path.join(places.tree, 'link');
    await symlink('a.txt', link);
    raceOn(link, 'after', () => {
      rmSync(link);
      writeFileSync(link, 'a file now\n');
    });
    await expect(
      compareTree(places.tree, inline({ link: { symlink: 'a.txt' } })),
    ).resolves.toBe(changed('link'));
  });

  it('reports a file it may not read with its own error, not as a change', async () => {
    await writeFile(places.file, 'alpha\n');
    await chmod(places.file, NO_ACCESS);
    await expect(
      compareTree(places.tree, inline({ 'a.txt': 'alpha\n' })),
    ).resolves.toMatch(/^could not read the tree: EACCES: /v);
  });
});

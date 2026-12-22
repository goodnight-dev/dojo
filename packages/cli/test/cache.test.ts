import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { FileStamp, GradeCache } from '../src/cache.ts';
import {
  fingerprint,
  isFresh,
  parseCache,
  recordGrade,
  serializeCache,
  stampDirectory,
  withoutEntry,
} from '../src/cache.ts';
import { byCodeUnit } from '../src/order.ts';

const EPOCH = new Date(0);

describe('fingerprint', () => {
  const stamps: FileStamp[] = [
    { mtimeMs: 100, path: 'ts/solution.ts' },
    { mtimeMs: 200, path: 'py/solution.py' },
  ];

  it('does not depend on the order of the stamps', () => {
    expect(fingerprint(stamps)).toBe(fingerprint(stamps.toReversed()));
  });

  it('changes when a file mtime changes', () => {
    const touched: FileStamp[] = [
      { mtimeMs: 101, path: 'ts/solution.ts' },
      { mtimeMs: 200, path: 'py/solution.py' },
    ];
    expect(fingerprint(touched)).not.toBe(fingerprint(stamps));
  });

  it('changes when a path changes', () => {
    const renamed: FileStamp[] = [
      { mtimeMs: 100, path: 'ts/other.ts' },
      { mtimeMs: 200, path: 'py/solution.py' },
    ];
    expect(fingerprint(renamed)).not.toBe(fingerprint(stamps));
  });
});

describe('isFresh', () => {
  const cache: GradeCache = {
    'kata/graded': { fingerprint: 'abc', gradedAt: '', pass: true },
  };

  it('is false when there is no entry', () => {
    expect(isFresh(cache['kata/ungraded'], 'abc')).toBe(false);
  });

  it('is false when the fingerprint has changed', () => {
    expect(isFresh(cache['kata/graded'], 'xyz')).toBe(false);
  });

  it('is true when the fingerprint matches', () => {
    expect(isFresh(cache['kata/graded'], 'abc')).toBe(true);
  });
});

describe('recordGrade', () => {
  it('stores pass, fingerprint, and an ISO timestamp', () => {
    expect(
      recordGrade({}, '01-io/01-a', {
        didPass: true,
        fingerprint: 'fp',
        gradedAt: EPOCH,
      }),
    ).toStrictEqual({
      '01-io/01-a': {
        fingerprint: 'fp',
        gradedAt: '1970-01-01T00:00:00.000Z',
        pass: true,
      },
    });
  });

  it('replaces an existing entry without mutating the input', () => {
    const before = recordGrade({}, 'x', {
      didPass: false,
      fingerprint: 'old',
      gradedAt: EPOCH,
    });
    const after = recordGrade(before, 'x', {
      didPass: true,
      fingerprint: 'new',
      gradedAt: EPOCH,
    });
    expect(before['x']?.pass).toBe(false);
    expect(after['x']?.pass).toBe(true);
    expect(after['x']?.fingerprint).toBe('new');
  });
});

describe('withoutEntry', () => {
  it('drops the named entry without mutating the input', () => {
    const before = recordGrade(
      recordGrade({}, 'a', {
        didPass: true,
        fingerprint: 'fa',
        gradedAt: EPOCH,
      }),
      'b',
      { didPass: true, fingerprint: 'fb', gradedAt: EPOCH },
    );
    const after = withoutEntry(before, 'a');
    expect(Object.keys(before)).toStrictEqual(['a', 'b']);
    expect(Object.keys(after)).toStrictEqual(['b']);
  });

  it('returns the cache unchanged when the entry is absent', () => {
    const before = recordGrade({}, 'a', {
      didPass: true,
      fingerprint: 'fa',
      gradedAt: EPOCH,
    });
    expect(withoutEntry(before, 'missing')).toBe(before);
  });
});

describe('parseCache', () => {
  it('round-trips well-formed entries through serializeCache', () => {
    const cache = recordGrade({}, 'a', {
      didPass: true,
      fingerprint: 'fa',
      gradedAt: EPOCH,
    });
    expect(parseCache(serializeCache(cache))).toStrictEqual(cache);
  });

  it('drops entries with missing or mistyped fields', () => {
    const text = JSON.stringify({
      badPass: { fingerprint: 'f', gradedAt: 't', pass: 'yes' },
      noPass: { fingerprint: 'f', gradedAt: 't' },
      ok: { fingerprint: 'f', gradedAt: 't', pass: true },
    });
    expect(Object.keys(parseCache(text))).toStrictEqual(['ok']);
  });

  it('starts empty for malformed JSON, arrays, or null', () => {
    expect(parseCache('not json')).toStrictEqual({});
    expect(parseCache('[1,2,3]')).toStrictEqual({});
    expect(parseCache('null')).toStrictEqual({});
  });
});

describe('stampDirectory', () => {
  it('stamps every file with a path relative to the attempt dir', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'dojo-stamp-'));
    try {
      mkdirSync(path.join(directory, 'ts'));
      writeFileSync(path.join(directory, 'ts', 'solution.ts'), 'x');
      writeFileSync(path.join(directory, 'cpanfile'), 'y');
      expect(
        stampDirectory(directory)
          .map((stamp) => stamp.path)
          .toSorted(byCodeUnit),
      ).toStrictEqual(['cpanfile', 'ts/solution.ts']);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it('returns nothing for a missing directory', () => {
    const missing = path.join(tmpdir(), 'dojo-missing-xyz');
    expect(stampDirectory(missing)).toStrictEqual([]);
  });
});

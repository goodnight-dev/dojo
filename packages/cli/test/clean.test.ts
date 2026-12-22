import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanMat,
  didCleanAttempt,
  isAffirmative,
  listAttempts,
} from '../src/clean.ts';
import { byCodeUnit } from '../src/order.ts';

/** The mats `fakeMat` has made, removed after each test. */
const mats: string[] = [];

afterEach(() => {
  for (const mat of mats.splice(0)) {
    rmSync(mat, { force: true, recursive: true });
  }
});

function fakeMat(): string {
  const mat = mkdtempSync(path.join(tmpdir(), 'dojo-mat-'));
  mats.push(mat);
  writeFileSync(path.join(mat, '.gitkeep'), '');
  mkdirSync(path.join(mat, '01-io', '01-a', 'ts'), { recursive: true });
  writeFileSync(path.join(mat, '01-io', '01-a', 'ts', 'solution.ts'), 'x');
  mkdirSync(path.join(mat, '01-io', '02-b', 'py'), { recursive: true });
  writeFileSync(path.join(mat, '01-io', '02-b', 'py', 'solution.py'), 'y');
  return mat;
}

describe('isAffirmative', () => {
  it('accepts y and yes in any case', () => {
    for (const yes of ['y', 'Y', 'yes', 'YES', ' y ']) {
      expect(isAffirmative(yes)).toBe(true);
    }
  });

  it('rejects everything else', () => {
    for (const no of ['', 'n', 'no', 'yep', 'nope', 'sure']) {
      expect(isAffirmative(no)).toBe(false);
    }
  });
});

describe('listAttempts', () => {
  it('lists attempt ids and ignores .gitkeep', () => {
    expect(listAttempts(fakeMat()).toSorted(byCodeUnit)).toStrictEqual([
      '01-io/01-a',
      '01-io/02-b',
    ]);
  });

  it('returns nothing for a missing mat', () => {
    const missing = path.join(tmpdir(), 'dojo-no-mat-xyz');
    expect(listAttempts(missing)).toStrictEqual([]);
  });
});

describe('didCleanAttempt', () => {
  it('removes one attempt but keeps its siblings', () => {
    const mat = fakeMat();
    expect(didCleanAttempt(mat, '01-io/01-a')).toBe(true);
    expect(existsSync(path.join(mat, '01-io', '01-a'))).toBe(false);
    expect(existsSync(path.join(mat, '01-io', '02-b'))).toBe(true);
  });

  it('prunes the chapter directory once its last attempt is gone', () => {
    const mat = fakeMat();
    didCleanAttempt(mat, '01-io/01-a');
    didCleanAttempt(mat, '01-io/02-b');
    expect(existsSync(path.join(mat, '01-io'))).toBe(false);
    expect(existsSync(path.join(mat, '.gitkeep'))).toBe(true);
  });

  it('returns false when the attempt does not exist', () => {
    expect(didCleanAttempt(fakeMat(), '09-z/09-z')).toBe(false);
  });
});

describe('cleanMat', () => {
  it('removes every attempt but keeps the directory and .gitkeep', () => {
    const mat = fakeMat();
    cleanMat(mat);
    expect(listAttempts(mat)).toStrictEqual([]);
    expect(existsSync(mat)).toBe(true);
    expect(existsSync(path.join(mat, '.gitkeep'))).toBe(true);
  });
});

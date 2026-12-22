import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  attemptEnvironment,
  gradingEnvironment,
  withEnvironment,
} from '../src/environment.ts';

describe('gradingEnvironment', () => {
  it('pins TZ to UTC over the base environment', () => {
    const base: NodeJS.ProcessEnv = { PATH: '/bin', TZ: 'Asia/Tokyo' };
    expect(gradingEnvironment(base)).toStrictEqual({ PATH: '/bin', TZ: 'UTC' });
    expect(base['TZ']).toBe('Asia/Tokyo');
  });

  it('starts from the ambient environment when there is no base', () => {
    const environment = gradingEnvironment(undefined);
    expect(environment['PATH']).toBe(process.env['PATH']);
    expect(environment['TZ']).toBe('UTC');
  });
});

describe('withEnvironment', () => {
  it('sets and removes variables without touching the base', () => {
    const base: NodeJS.ProcessEnv = { CHANGE: '3', DROP: '2', KEEP: '1' };
    const environment = withEnvironment(base, {
      ADD: 'added',
      CHANGE: 'changed',

      // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
      DROP: null,
    });
    expect(environment).toStrictEqual({
      ADD: 'added',
      CHANGE: 'changed',
      KEEP: '1',
    });
    expect(base).toStrictEqual({ CHANGE: '3', DROP: '2', KEEP: '1' });
  });

  it('returns the base itself when there are no changes', () => {
    const base: NodeJS.ProcessEnv = { KEEP: '1' };
    expect(withEnvironment(base, undefined)).toBe(base);
  });

  it('ignores removing a variable that is not set', () => {
    // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
    expect(withEnvironment({ KEEP: '1' }, { MISSING: null })).toStrictEqual({
      KEEP: '1',
    });
  });
});

describe('attemptEnvironment', () => {
  it('leaves non-perl environments unchanged', () => {
    const base: NodeJS.ProcessEnv = { PORT: '1' };
    expect(attemptEnvironment('typescript', '/nowhere', base)).toBe(base);
  });

  it('leaves perl unchanged when no kata-local lib exists', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'dojo-perlenv-'));
    try {
      const base: NodeJS.ProcessEnv = { PORT: '1' };
      expect(attemptEnvironment('perl', directory, base)).toBe(base);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });

  it('prepends a kata-local perl lib to PERL5LIB', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'dojo-perlenv-'));
    try {
      const library = path.join(directory, 'local', 'lib', 'perl5');
      await mkdir(library, { recursive: true });
      const result = attemptEnvironment('perl', directory, {
        PERL5LIB: '/existing',
      });
      expect(result['PERL5LIB']).toBe(`${library}${path.delimiter}/existing`);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });
});

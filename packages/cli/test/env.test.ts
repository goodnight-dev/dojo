import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { attemptEnv, gradingEnv, withEnv } from '../src/env.ts';

describe('gradingEnv', () => {
  it('pins TZ to UTC over the base environment', () => {
    const base: NodeJS.ProcessEnv = { PATH: '/bin', TZ: 'Asia/Tokyo' };
    expect(gradingEnv(base)).toEqual({ PATH: '/bin', TZ: 'UTC' });
    expect(base.TZ).toBe('Asia/Tokyo');
  });

  it('starts from the ambient environment when there is no base', () => {
    const env = gradingEnv(undefined);
    expect(env.PATH).toBe(process.env.PATH);
    expect(env.TZ).toBe('UTC');
  });
});

describe('withEnv', () => {
  it('sets and removes variables without touching the base', () => {
    const base: NodeJS.ProcessEnv = { KEEP: '1', DROP: '2', CHANGE: '3' };
    const env = withEnv(base, { DROP: null, CHANGE: 'changed', ADD: 'added' });
    expect(env).toEqual({ KEEP: '1', CHANGE: 'changed', ADD: 'added' });
    expect(base).toEqual({ KEEP: '1', DROP: '2', CHANGE: '3' });
  });

  it('returns the base itself when there are no changes', () => {
    const base: NodeJS.ProcessEnv = { KEEP: '1' };
    expect(withEnv(base, undefined)).toBe(base);
  });

  it('ignores removing a variable that is not set', () => {
    expect(withEnv({ KEEP: '1' }, { MISSING: null })).toEqual({ KEEP: '1' });
  });
});

describe('attemptEnv', () => {
  it('leaves non-perl environments unchanged', () => {
    const base: NodeJS.ProcessEnv = { PORT: '1' };
    expect(attemptEnv('typescript', '/nowhere', base)).toBe(base);
  });

  it('leaves perl unchanged when no kata-local lib exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-perlenv-'));
    try {
      const base: NodeJS.ProcessEnv = { PORT: '1' };
      expect(attemptEnv('perl', dir, base)).toBe(base);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('prepends a kata-local perl lib to PERL5LIB', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-perlenv-'));
    try {
      const lib = join(dir, 'local', 'lib', 'perl5');
      await mkdir(lib, { recursive: true });
      const result = attemptEnv('perl', dir, { PERL5LIB: '/existing' });
      expect(result.PERL5LIB).toBe(`${lib}${delimiter}/existing`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

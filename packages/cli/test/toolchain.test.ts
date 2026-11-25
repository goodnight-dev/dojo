import { describe, expect, it } from 'vitest';

import { parseMiseEnv } from '../src/toolchain.ts';

describe('parseMiseEnv', () => {
  it('merges a mise env payload onto the current environment', () => {
    const env = parseMiseEnv('{"PATH":"/mise/bin:/usr/bin","FOO":"bar"}');
    expect(env).not.toBeNull();
    expect(env?.PATH).toBe('/mise/bin:/usr/bin');
    expect(env?.FOO).toBe('bar');
  });

  it('keeps existing variables that the payload does not set', () => {
    const env = parseMiseEnv('{"FOO":"bar"}');
    expect(env?.PATH).toBe(process.env.PATH);
  });

  it('returns null for a non-object payload', () => {
    expect(parseMiseEnv('"a string"')).toBeNull();
    expect(parseMiseEnv('42')).toBeNull();
  });

  it('returns null for invalid JSON', () => {
    expect(parseMiseEnv('not json')).toBeNull();
  });

  it('ignores non-string values', () => {
    const env = parseMiseEnv('{"DOJO_NONSTRING":123,"DOJO_OK":"ok"}');
    expect(env?.DOJO_OK).toBe('ok');
    expect(env?.DOJO_NONSTRING).toBeUndefined();
  });
});

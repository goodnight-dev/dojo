import { describe, expect, it } from 'vitest';

import { parseMiseEnvironment } from '../src/toolchain.ts';

describe('parseMiseEnvironment', () => {
  it('merges a mise env payload onto the current environment', () => {
    const environment = parseMiseEnvironment(
      '{"PATH":"/mise/bin:/usr/bin","FOO":"bar"}',
    );
    expect(environment).toBeDefined();
    expect(environment?.['PATH']).toBe('/mise/bin:/usr/bin');
    expect(environment?.['FOO']).toBe('bar');
  });

  it('keeps existing variables that the payload does not set', () => {
    const environment = parseMiseEnvironment('{"FOO":"bar"}');
    expect(environment?.['PATH']).toBe(process.env['PATH']);
  });

  it('returns undefined for a non-object payload', () => {
    expect(parseMiseEnvironment('"a string"')).toBeUndefined();
    expect(parseMiseEnvironment('42')).toBeUndefined();
  });

  it('returns undefined for invalid JSON', () => {
    expect(parseMiseEnvironment('not json')).toBeUndefined();
  });

  it('ignores non-string values', () => {
    const environment = parseMiseEnvironment(
      '{"DOJO_NONSTRING":123,"DOJO_OK":"ok"}',
    );
    expect(environment?.['DOJO_OK']).toBe('ok');
    expect(environment?.['DOJO_NONSTRING']).toBeUndefined();
  });
});

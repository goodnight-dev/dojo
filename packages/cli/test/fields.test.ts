import { describe, expect, it } from 'vitest';

import { isComplete, withoutUndefined } from '../src/fields.ts';

describe('isComplete', () => {
  it('is true only when every field has a value', () => {
    expect(isComplete({ a: 'x', b: false })).toBe(true);
    expect(isComplete({ a: 'x', b: undefined })).toBe(false);
  });
});

describe('withoutUndefined', () => {
  it('leaves out the undefined fields and keeps the rest', () => {
    const copy = withoutUndefined({ a: 'x', b: undefined, c: '' });
    expect(copy).toStrictEqual({ a: 'x', c: '' });
    expect('b' in copy).toBe(false);
  });
});

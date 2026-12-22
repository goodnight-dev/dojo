import { describe, expect, it } from 'vitest';

import { isComplete, isMember, withoutUndefined } from '../src/fields.ts';

describe('isComplete', () => {
  it('is true only when every field has a value', () => {
    expect(isComplete({ a: 'x', b: false })).toBe(true);
    expect(isComplete({ a: 'x', b: undefined })).toBe(false);
  });
});

describe('isMember', () => {
  it.each([
    { expected: true, value: 'b' },
    { expected: false, value: 'c' },
  ])(
    'is $expected for "$value" when a and b are allowed',
    ({ expected, value }) => {
      expect(isMember(['a', 'b'], value)).toBe(expected);
    },
  );
});

describe('withoutUndefined', () => {
  it('leaves out the undefined fields and keeps the rest', () => {
    const copy = withoutUndefined({ a: 'x', b: undefined, c: '' });
    expect(copy).toStrictEqual({ a: 'x', c: '' });
    expect('b' in copy).toBe(false);
  });
});

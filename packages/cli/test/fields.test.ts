import { describe, expect, expectTypeOf, it } from 'vitest';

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

  it('makes a field that may be undefined optional', () => {
    const fields: { a: string; b: string | undefined } = { a: 'x', b: 'y' };
    const copy = withoutUndefined(fields);
    expectTypeOf(copy).toEqualTypeOf<{ a: string } & { b?: string }>();
  });
});

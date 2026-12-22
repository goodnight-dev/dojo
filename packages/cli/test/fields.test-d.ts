import { describe, expectTypeOf, it } from 'vitest';

import { isMember, withoutUndefined } from '../src/fields.ts';

describe('isMember', () => {
  it('narrows a string to the allowed values', () => {
    expectTypeOf(isMember<'a' | 'b'>).toEqualTypeOf<
      (allowed: readonly ('a' | 'b')[], value: string) => value is 'a' | 'b'
    >();
  });
});

describe('withoutUndefined', () => {
  it('makes a field that may be undefined optional', () => {
    const fields: { a: string; b: string | undefined } = { a: 'x', b: 'y' };
    const copy = withoutUndefined(fields);
    expectTypeOf(copy).toEqualTypeOf<{ a: string } & { b?: string }>();
  });
});

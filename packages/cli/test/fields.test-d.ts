import { describe, expectTypeOf, it } from 'vitest';

import { withoutUndefined } from '../src/fields.ts';

describe('withoutUndefined', () => {
  it('makes a field that may be undefined optional', () => {
    const fields: { a: string; b: string | undefined } = { a: 'x', b: 'y' };
    const copy = withoutUndefined(fields);
    expectTypeOf(copy).toEqualTypeOf<{ a: string } & { b?: string }>();
  });
});

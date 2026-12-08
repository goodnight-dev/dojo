import { describe, expect, it } from 'vitest';

import { byCodeUnit } from '../src/order.ts';

describe('byCodeUnit', () => {
  it('sorts as Array#sort does without a comparator', () => {
    const words = ['b', 'B', 'a', 'é', 'e', '😀', '�', '10', '9', ''];
    const expected = [...words].sort();
    expect(words.toSorted(byCodeUnit)).toEqual(expected);
  });
});

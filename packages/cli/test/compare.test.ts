import { describe, expect, it } from 'vitest';

import { compareJson, compareOutput } from '../src/compare.ts';

function text(value: string): Buffer {
  return Buffer.from(value, 'utf8');
}

describe('compareOutput', () => {
  it('compares bytes by default', () => {
    expect(compareOutput(text('hi\n'), text('hi\n'))).toBeUndefined();
    expect(compareOutput(text('hi\n'), text('hi'))).toContain(
      'output mismatch',
    );
  });

  it('compares JSON values when asked', () => {
    expect(
      compareOutput(text('{"a":1}'), text('{ "a": 1.0 }\n'), 'json'),
    ).toBeUndefined();
    expect(compareOutput(text('{"a":1}'), text('{ "a": 1.0 }\n'))).toContain(
      'output mismatch',
    );
  });
});

describe('compareJson', () => {
  it('ignores key order, whitespace, escapes, and how numbers are written', () => {
    const expected = text(
      '{"name":"café","sizes":[1,2.5],"ok":true,"none":null}\n',
    );
    const actual = text(
      '{\n  "ok": true,\n  "none": null,\n  "sizes": [1.0, 2.50],\n' +
        '  "name": "caf\\u00e9"\n}',
    );
    expect(compareJson(expected, actual)).toBeUndefined();
  });

  it('points at the first value that differs', () => {
    expect(
      compareJson(
        text('{"items":[{"price":1.5}]}'),
        text('{"items":[{"price":1.25}]}'),
      ),
    ).toBe('JSON mismatch at $.items[0].price: expected 1.5, got 1.25');
  });

  it('reports a missing key and an unexpected one', () => {
    expect(compareJson(text('{"a":1,"b":2}'), text('{"a":1}'))).toBe(
      'JSON mismatch at $.b: missing',
    );
    expect(compareJson(text('{"a":1}'), text('{"a":1,"two words":2}'))).toBe(
      'JSON mismatch at $["two words"]: not expected',
    );
  });

  it('reports an array of the wrong length', () => {
    expect(compareJson(text('[1,2,3]'), text('[1,2]'))).toBe(
      'JSON mismatch at $: expected 3 items, got 2',
    );
  });

  it('tells types apart', () => {
    expect(compareJson(text('{"n":1}'), text('{"n":"1"}'))).toBe(
      'JSON mismatch at $.n: expected 1, got "1"',
    );
    expect(compareJson(text('[]'), text('{}'))).toBe(
      'JSON mismatch at $: expected [], got {}',
    );
  });

  it('fails output that is not JSON and shows it', () => {
    const detail = compareJson(text('{}'), text('nope'));
    expect(detail).toContain('output is not valid JSON');
    expect(detail).toContain('"nope"');
  });
});

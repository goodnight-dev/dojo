import { describe, expect, it } from 'vitest';

import { FrontmatterError, parseFrontmatter } from '../src/frontmatter.ts';

describe('parseFrontmatter', () => {
  it('parses scalars, arrays, and null', () => {
    const { body, data } = parseFrontmatter(
      [
        '---',
        'title: Read a File',
        'topics: [io, files]',
        'services: []',
        'source: null',
        '---',
        '',
        '## Problem',
        'Body text.',
      ].join('\n'),
    );
    expect(data['title']).toBe('Read a File');
    expect(data['topics']).toStrictEqual(['io', 'files']);
    expect(data['services']).toStrictEqual([]);
    expect(data['source']).toBeNull();
    expect(body).toBe('## Problem\nBody text.');
  });

  it('throws when the opening delimiter is missing', () => {
    expect(() => parseFrontmatter('title: x\n')).toThrow(FrontmatterError);
  });

  it('throws on a malformed line', () => {
    expect(() =>
      parseFrontmatter(['---', 'not-a-pair', '---'].join('\n')),
    ).toThrow(/key: value/v);
  });
});

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type { KataResult } from '../src/kata.ts';
import { discoverKatas, omitSections, parseSections } from '../src/kata.ts';

const fixturesDirectory = fileURLToPath(
  new URL('fixtures/katas', import.meta.url),
);

describe('discoverKatas', () => {
  it('loads a valid kata and reports invalid ones', async () => {
    const results = await discoverKatas(fixturesDirectory);
    const byId = new Map(
      results.map((result): [string, KataResult] => [result.id, result]),
    );

    const valid = byId.get('01-sample/01-valid');
    expect(valid?.kata?.meta.title).toBe('Valid Sample');
    expect(valid?.errors).toStrictEqual([]);

    const missing = byId.get('01-sample/02-missing-sections');
    expect(missing?.kata).toBeUndefined();
    expect(missing?.errors.join(' ')).toContain('Acceptance Criteria');

    const badMeta = byId.get('01-sample/03-bad-meta');
    expect(badMeta?.kata).toBeUndefined();
    expect(badMeta?.errors.join(' ')).toContain('kind');
  });
});

describe('parseSections', () => {
  it('reads each "## " heading, trimmed, and nothing else', () => {
    const body = [
      '## Problem',
      '##\tTabbed  ',
      '## Windows line\r',
      '## ',
      '### Deeper',
      '##Squeezed',
      'text ## inline',
    ].join('\n');
    expect(parseSections(body)).toStrictEqual([
      'Problem',
      'Tabbed',
      'Windows line',
      '',
    ]);
  });
});

describe('omitSections', () => {
  const body = [
    '',
    '## Problem',
    '',
    'Solve it.',
    '',
    '## Stretch Goals',
    '',
    '- More.',
    '',
    '## Examples',
    '',
    '```markdown',
    '## Not a heading',
    '```',
    '',
    '## References',
    '',
    '- [Docs](https://example.com)',
    '',
  ].join('\n');

  it('drops the named sections and keeps the rest as it was', () => {
    expect(omitSections(body, ['Stretch Goals', 'References'])).toBe(
      [
        '',
        '## Problem',
        '',
        'Solve it.',
        '',
        '## Examples',
        '',
        '```markdown',
        '## Not a heading',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('does not take a "## " line in a code block for a heading', () => {
    expect(omitSections(body, ['Not a heading'])).toBe(body);
  });

  it('ends a code block only at a fence as long as the one that opened it', () => {
    const nested = [
      '## Examples',
      '````text',
      '```',
      '## Inside',
      '````',
      '## References',
      '- [Docs](https://example.com)',
    ].join('\n');
    expect(omitSections(nested, ['Inside', 'References'])).toBe(
      ['## Examples', '````text', '```', '## Inside', '````'].join('\n'),
    );
  });

  it('leaves a body without the named sections alone', () => {
    expect(omitSections(body, ['Hints'])).toBe(body);
  });
});

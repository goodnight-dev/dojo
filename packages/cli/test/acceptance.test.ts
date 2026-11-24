import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { validateAcceptance } from '../src/acceptance.ts';

function dir(name: string): string {
  return fileURLToPath(
    new URL(`./fixtures/acceptance/${name}`, import.meta.url),
  );
}

describe('validateAcceptance', () => {
  it('accepts a well-formed spec with present fixtures', async () => {
    expect(await validateAcceptance(dir('good'))).toEqual([]);
  });

  it('reports a missing acceptance.json', async () => {
    const errors = await validateAcceptance(dir('does-not-exist'));
    expect(errors).toEqual(['missing acceptance.json']);
  });

  it('rejects an unknown mode', async () => {
    const errors = await validateAcceptance(dir('bad-mode'));
    expect(errors.join(' ')).toContain('mode');
  });

  it('rejects a case referencing a missing fixture', async () => {
    const errors = await validateAcceptance(dir('missing-fixture'));
    expect(errors.join(' ')).toContain('missing fixture');
  });
});

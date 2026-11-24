import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { discoverKatas } from '../src/kata.ts';
import type { KataResult } from '../src/kata.ts';

const fixturesDir = fileURLToPath(new URL('./fixtures/katas', import.meta.url));

describe('discoverKatas', () => {
  it('loads a valid kata and reports invalid ones', async () => {
    const results = await discoverKatas(fixturesDir);
    const byId = new Map(
      results.map((result): [string, KataResult] => [result.id, result]),
    );

    const valid = byId.get('01-sample/01-valid');
    expect(valid?.kata?.meta.title).toBe('Valid Sample');
    expect(valid?.errors).toEqual([]);

    const missing = byId.get('01-sample/02-missing-sections');
    expect(missing?.kata).toBeNull();
    expect(missing?.errors.join(' ')).toContain('Acceptance Criteria');

    const badMeta = byId.get('01-sample/03-bad-meta');
    expect(badMeta?.kata).toBeNull();
    expect(badMeta?.errors.join(' ')).toContain('kind');
  });
});

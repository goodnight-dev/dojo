import { describe, expect, it, vi } from 'vitest';

import { allInSequence, inSequence } from '../src/sequence.ts';

describe('allInSequence', () => {
  it('starts each step only after the one before it settles', async () => {
    const events: string[] = [];
    const step = async (name: string): Promise<string> => {
      events.push(`start ${name}`);
      await Promise.resolve();
      events.push(`end ${name}`);
      return name;
    };
    await expect(allInSequence(['a', 'b'], step)).resolves.toStrictEqual([
      'a',
      'b',
    ]);
    expect(events).toStrictEqual(['start a', 'end a', 'start b', 'end b']);
  });
});

describe('inSequence', () => {
  it('runs no step after the loop leaves', async () => {
    const step = vi
      .fn<(name: string) => Promise<string>>()
      .mockResolvedValueOnce('a');
    for await (const name of inSequence(['a', 'b', 'c'], step)) {
      if (name === 'a') {
        break;
      }
    }
    expect(step).toHaveBeenCalledExactlyOnceWith('a');
  });
});

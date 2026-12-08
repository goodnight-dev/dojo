import { describe, expect, it } from 'vitest';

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
    expect(await allInSequence(['a', 'b'], step)).toEqual(['a', 'b']);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b']);
  });
});

describe('inSequence', () => {
  it('runs no step after the loop leaves', async () => {
    const started: string[] = [];
    const step = (name: string): Promise<string> => {
      started.push(name);
      return Promise.resolve(name);
    };
    for await (const name of inSequence(['a', 'b', 'c'], step)) {
      if (name === 'a') {
        break;
      }
    }
    expect(started).toEqual(['a']);
  });
});

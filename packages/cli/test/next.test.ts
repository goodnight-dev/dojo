import { describe, expect, it, vi } from 'vitest';

import { firstUnstarted, selectNext } from '../src/next.ts';

const IDS = ['01-io/01-a', '01-io/02-b', '01-io/03-c'];

describe('selectNext', () => {
  it('scaffolds the first unstarted kata without grading anything', async () => {
    const passes = vi.fn(() => Promise.resolve(true));
    const outcome = await selectNext(IDS, () => false, passes);
    expect(outcome).toEqual({ kind: 'scaffold', id: '01-io/01-a' });
    expect(passes).not.toHaveBeenCalled();
  });

  it('skips passing katas and scaffolds the first unstarted one', async () => {
    const started = new Set(['01-io/01-a']);
    const passes = vi.fn(() => Promise.resolve(true));
    const outcome = await selectNext(IDS, (id) => started.has(id), passes);
    expect(outcome).toEqual({ kind: 'scaffold', id: '01-io/02-b' });
    expect(passes).toHaveBeenCalledTimes(1);
  });

  it('opens the first failing kata and stops, grading nothing past it', async () => {
    const passes = vi.fn((id: string) => Promise.resolve(id === '01-io/01-a'));
    const outcome = await selectNext(IDS, () => true, passes);
    expect(outcome).toEqual({ kind: 'open', id: '01-io/02-b' });
    expect(passes).toHaveBeenCalledTimes(2);
    expect(passes).not.toHaveBeenCalledWith('01-io/03-c');
  });

  it('reports done when every kata is started and passing', async () => {
    const passes = vi.fn(() => Promise.resolve(true));
    const outcome = await selectNext(IDS, () => true, passes);
    expect(outcome).toEqual({ kind: 'done' });
    expect(passes).toHaveBeenCalledTimes(3);
  });
});

describe('firstUnstarted', () => {
  it('returns the first kata with no mat attempt', () => {
    expect(firstUnstarted(IDS, new Set())).toBe('01-io/01-a');
    expect(firstUnstarted(IDS, new Set(['01-io/01-a']))).toBe('01-io/02-b');
  });

  it('returns null when every kata is started', () => {
    expect(firstUnstarted(IDS, new Set(IDS))).toBeNull();
  });
});

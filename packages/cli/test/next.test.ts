import { describe, expect, it, vi } from 'vitest';

import { firstUnstarted, selectNext } from '../src/next.ts';

const IDS = ['01-io/01-a', '01-io/02-b', '01-io/03-c'];

describe('selectNext', () => {
  type DoesPass = (id: string) => Promise<boolean>;

  it('scaffolds the first unstarted kata without grading anything', async () => {
    const doesPass = vi.fn<DoesPass>().mockResolvedValue(true);
    const outcome = await selectNext(IDS, () => false, doesPass);
    expect(outcome).toStrictEqual({ id: '01-io/01-a', kind: 'scaffold' });
    expect(doesPass).not.toHaveBeenCalled();
  });

  it('skips passing katas and scaffolds the first unstarted one', async () => {
    const started = new Set(['01-io/01-a']);
    const doesPass = vi.fn<DoesPass>().mockResolvedValue(true);
    const outcome = await selectNext(IDS, (id) => started.has(id), doesPass);
    expect(outcome).toStrictEqual({ id: '01-io/02-b', kind: 'scaffold' });
    expect(doesPass).toHaveBeenCalledTimes(1);
  });

  it('opens the first failing kata and stops, grading nothing past it', async () => {
    const doesPass = vi
      .fn<DoesPass>()
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    const outcome = await selectNext(IDS, () => true, doesPass);
    expect(outcome).toStrictEqual({ id: '01-io/02-b', kind: 'open' });
    expect(doesPass).toHaveBeenCalledTimes(IDS.indexOf('01-io/02-b') + 1);
    expect(doesPass).not.toHaveBeenCalledWith('01-io/03-c');
  });

  it('reports done when every kata is started and passing', async () => {
    const doesPass = vi.fn<DoesPass>().mockResolvedValue(true);
    const outcome = await selectNext(IDS, () => true, doesPass);
    expect(outcome).toStrictEqual({ kind: 'done' });
    expect(doesPass).toHaveBeenCalledTimes(IDS.length);
  });
});

describe('firstUnstarted', () => {
  it('returns the first kata with no mat attempt', () => {
    expect(firstUnstarted(IDS, new Set())).toBe('01-io/01-a');
    expect(firstUnstarted(IDS, new Set(['01-io/01-a']))).toBe('01-io/02-b');
  });

  it('returns undefined when every kata is started', () => {
    expect(firstUnstarted(IDS, new Set(IDS))).toBeUndefined();
  });
});

import { inSequence } from './sequence.ts';

export type NextOutcome =
  | { readonly id: string; readonly kind: 'open' }
  | { readonly id: string; readonly kind: 'scaffold' }
  | { readonly kind: 'done' };

/** The first kata not yet started (no mat attempt), used by `--skip`. */
export function firstUnstarted(
  ids: readonly string[],
  started: Readonly<ReadonlySet<string>>,
): string | undefined {
  for (const id of ids) {
    if (!started.has(id)) {
      return id;
    }
  }
  return undefined;
}

/**
 * Decide the next kata to work on. Walk katas in curriculum order and stop at
 * the first that is unstarted (scaffold it) or whose attempt does not pass
 * (open - keep working on it). Grading is lazy via `doesPass`, so katas past
 * your frontier are never graded. Returns `done` only when every kata is
 * started and passing. A canonical answer in `solutions/` is deliberately
 * ignored: it is a reference key, not a signal that today's practice is
 * finished.
 */
export async function selectNext(
  ids: readonly string[],
  isStarted: (id: string) => boolean,
  doesPass: (id: string) => Promise<boolean>,
): Promise<NextOutcome> {
  const outcomes = inSequence(
    ids,
    async (id): Promise<NextOutcome | undefined> => {
      if (!isStarted(id)) {
        return { id, kind: 'scaffold' };
      }
      return (await doesPass(id)) ? undefined : { id, kind: 'open' };
    },
  );
  for await (const outcome of outcomes) {
    if (outcome !== undefined) {
      return outcome;
    }
  }
  return { kind: 'done' };
}

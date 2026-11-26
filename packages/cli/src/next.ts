export type NextOutcome =
  | { readonly kind: 'scaffold'; readonly id: string }
  | { readonly kind: 'open'; readonly id: string }
  | { readonly kind: 'done' };

/**
 * Decide the next kata to work on. Walk katas in curriculum order and stop at
 * the first that is unstarted (scaffold it) or whose attempt does not pass
 * (open - keep working on it). Grading is lazy via `passes`, so katas past your
 * frontier are never graded. Returns `done` only when every kata is started and
 * passing. A canonical answer in `solutions/` is deliberately ignored: it is a
 * reference key, not a signal that today's practice is finished.
 */
export async function selectNext(
  ids: readonly string[],
  isStarted: (id: string) => boolean,
  passes: (id: string) => Promise<boolean>,
): Promise<NextOutcome> {
  for (const id of ids) {
    if (!isStarted(id)) {
      return { kind: 'scaffold', id };
    }
    if (!(await passes(id))) {
      return { kind: 'open', id };
    }
  }
  return { kind: 'done' };
}

/** The first kata not yet started (no mat attempt), used by `--skip`. */
export function firstUnstarted(
  ids: readonly string[],
  started: ReadonlySet<string>,
): string | null {
  for (const id of ids) {
    if (!started.has(id)) {
      return id;
    }
  }
  return null;
}

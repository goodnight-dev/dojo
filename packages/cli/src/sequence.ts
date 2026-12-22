/**
 * Call `step` on each item in turn, as `inSequence` does, and collect what
 * the calls return, in order.
 */
export async function allInSequence<T, R>(
  items: Readonly<Iterable<T>>,
  step: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  // eslint-disable-next-line unicorn/prefer-array-from-async -- TypeScript 6.0 declares Array.fromAsync only in its esnext library, which this project does not load.
  for await (const result of inSequence(items, step)) {
    results.push(result);
  }
  return results;
}

/**
 * Call `step` on each item in turn, each call starting only once the one
 * before it has settled, and yield what each call returns. Loop over it with
 * `for await` where the order of the work is the point: grading runs one case
 * at a time, and a case's steps share one directory. Leaving the loop early
 * leaves the remaining items alone.
 */
export async function* inSequence<T, R>(
  items: Readonly<Iterable<T>>,
  step: (item: T) => Promise<R>,
): AsyncGenerator<R, void, undefined> {
  for (const item of items) {
    // eslint-disable-next-line no-await-in-loop -- Starting each step only after the one before it settles is what this helper is for.
    yield await step(item);
  }
}

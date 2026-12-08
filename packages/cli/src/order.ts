/**
 * Compare two strings by UTF-16 code units, the order `Array#sort` uses
 * without a comparator, so a sort stays the same on every machine.
 */
export function byCodeUnit(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

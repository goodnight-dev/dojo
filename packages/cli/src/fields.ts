/** `T`, with each property whose value may be undefined made optional instead. */
export type OptionalWhereUndefined<T> = {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<
    T[K],
    undefined
  >;
} & {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
};

/**
 * Whether every field has a value. A parser returns undefined for a field it
 * could not read, so this is whether they all read; it narrows each field.
 */
export function isComplete<T extends object>(
  fields: T,
): fields is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(fields).every((value) => value !== undefined);
}

/**
 * Copy `fields`, leaving out each one whose value is undefined, so that an
 * optional property is either set or absent, never set to undefined.
 */
export function withoutUndefined<T extends object>(
  fields: T,
): OptionalWhereUndefined<T> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Object.fromEntries cannot keep the key types; the filter leaves out exactly the undefined values that the type makes optional.
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as OptionalWhereUndefined<T>;
}

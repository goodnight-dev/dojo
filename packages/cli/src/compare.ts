import { isRecord } from '@goodnight-dev/predicate';

import type { Compare } from './acceptance.ts';

/** How much of each side a byte mismatch shows. */
const PREVIEW_CHARS = 80;
/** How much of a JSON value a JSON mismatch shows. */
const VALUE_CHARS = 60;

/**
 * Compare expected output with actual output, as bytes (the default) or as
 * JSON values. Returns null when they match, or a description of how they
 * differ.
 */
export function compareOutput(
  expected: Buffer,
  actual: Buffer,
  compare: Compare = 'bytes',
): string | null {
  if (compare === 'json') {
    return compareJson(expected, actual);
  }
  return actual.equals(expected) ? null : describeDiff(expected, actual);
}

/** Describe a byte mismatch by the size and start of each side. */
export function describeDiff(expected: Buffer, actual: Buffer): string {
  return [
    'output mismatch',
    `  expected (${String(expected.length)} bytes): ${preview(expected)}`,
    `  actual   (${String(actual.length)} bytes): ${preview(actual)}`,
  ].join('\n');
}

/**
 * Compare two JSON documents as values, so object key order, whitespace, string
 * escapes, and how a number is written (`1` or `1.0`) do not matter. Returns
 * null when they are equal, or where the first difference is and what it is.
 */
export function compareJson(expected: Buffer, actual: Buffer): string | null {
  const want = parseJson(expected);
  if (!want.ok) {
    return `expected output is not valid JSON: ${want.error}`;
  }
  const got = parseJson(actual);
  if (!got.ok) {
    return [
      `output is not valid JSON: ${got.error}`,
      `  actual (${String(actual.length)} bytes): ${preview(actual)}`,
    ].join('\n');
  }
  const difference = valueDifference(want.value, got.value, '$');
  return difference === null ? null : `JSON mismatch at ${difference}`;
}

type JsonParse =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

function parseJson(buffer: Buffer): JsonParse {
  try {
    return { ok: true, value: JSON.parse(buffer.toString('utf8')) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Find the first place two JSON values differ, as a path from the root (`$`)
 * and what differs there. Returns null when the values are equal.
 */
function valueDifference(
  want: unknown,
  got: unknown,
  path: string,
): string | null {
  if (isArray(want)) {
    return isArray(got)
      ? arrayDifference(want, got, path)
      : mismatch(path, want, got);
  }
  if (isRecord(want)) {
    return isRecord(got)
      ? objectDifference(want, got, path)
      : mismatch(path, want, got);
  }
  // null, a boolean, a number, or a string. 0 and -0 count as equal.
  return want === got ? null : mismatch(path, want, got);
}

function arrayDifference(
  want: readonly unknown[],
  got: readonly unknown[],
  path: string,
): string | null {
  if (want.length !== got.length) {
    return `${path}: expected ${String(want.length)} items, got ${String(got.length)}`;
  }
  for (const [index, item] of want.entries()) {
    const difference = valueDifference(
      item,
      got[index],
      `${path}[${String(index)}]`,
    );
    if (difference !== null) {
      return difference;
    }
  }
  return null;
}

function objectDifference(
  want: Readonly<Record<string, unknown>>,
  got: Readonly<Record<string, unknown>>,
  path: string,
): string | null {
  for (const [key, value] of Object.entries(want)) {
    const at = memberPath(path, key);
    if (!Object.hasOwn(got, key)) {
      return `${at}: missing`;
    }
    const difference = valueDifference(value, got[key], at);
    if (difference !== null) {
      return difference;
    }
  }
  const extra = Object.keys(got).find((key) => !Object.hasOwn(want, key));
  return extra === undefined
    ? null
    : `${memberPath(path, extra)}: not expected`;
}

function mismatch(path: string, want: unknown, got: unknown): string {
  return `${path}: expected ${show(want)}, got ${show(got)}`;
}

function show(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > VALUE_CHARS ? `${text.slice(0, VALUE_CHARS)}…` : text;
}

/** `$.name` for a plain key, `$["two words"]` for anything else. */
function memberPath(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/u.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function preview(buffer: Buffer): string {
  const text = buffer.toString('utf8');
  const shown =
    text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text;
  return JSON.stringify(shown);
}

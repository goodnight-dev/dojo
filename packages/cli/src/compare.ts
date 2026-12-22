import { isRecord } from '@goodnight-dev/utils/predicate';

import type { Compare } from './acceptance.ts';
import { errorMessage } from './error-message.ts';

/** How much of each side a byte mismatch shows. */
const PREVIEW_CHARS = 80;
/** How much of a JSON value a JSON mismatch shows. */
const VALUE_CHARS = 60;

type JsonParse =
  | { readonly error: string; readonly ok: false }
  | { readonly ok: true; readonly value: unknown };

/**
 * Compare two JSON documents as values, so object key order, whitespace, string
 * escapes, and how a number is written (`1` or `1.0`) do not matter. Returns
 * undefined when they are equal, or where the first difference is and what it
 * is.
 */
export function compareJson(
  expected: Buffer,
  actual: Buffer,
): string | undefined {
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
  return difference === undefined
    ? undefined
    : `JSON mismatch at ${difference}`;
}

/**
 * Compare expected output with actual output, as bytes (the default) or as
 * JSON values. Returns undefined when they match, or a description of how they
 * differ.
 */
export function compareOutput(
  expected: Buffer,
  actual: Buffer,
  compare: Compare = 'bytes',
): string | undefined {
  if (compare === 'json') {
    return compareJson(expected, actual);
  }
  return actual.equals(expected) ? undefined : describeDiff(expected, actual);
}

/** Describe a byte mismatch by the size and start of each side. */
export function describeDiff(expected: Buffer, actual: Buffer): string {
  return [
    'output mismatch',
    `  expected (${String(expected.length)} bytes): ${preview(expected)}`,
    `  actual   (${String(actual.length)} bytes): ${preview(actual)}`,
  ].join('\n');
}

function arrayDifference(
  want: readonly unknown[],
  got: readonly unknown[],
  path: string,
): string | undefined {
  if (want.length !== got.length) {
    return `${path}: expected ${String(want.length)} items, got ${String(got.length)}`;
  }
  for (const [index, item] of want.entries()) {
    const difference = valueDifference(
      item,
      got[index],
      `${path}[${String(index)}]`,
    );
    if (difference !== undefined) {
      return difference;
    }
  }
  return undefined;
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** `$.name` for a plain key, `$["two words"]` for anything else. */
function memberPath(path: string, key: string): string {
  return /^[$A-Z_a-z][\w$]*$/v.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

function mismatch(path: string, want: unknown, got: unknown): string {
  return `${path}: expected ${show(want)}, got ${show(got)}`;
}

function objectDifference(
  want: Readonly<Record<string, unknown>>,
  got: Readonly<Record<string, unknown>>,
  path: string,
): string | undefined {
  for (const [key, value] of Object.entries(want)) {
    const at = memberPath(path, key);
    if (!Object.hasOwn(got, key)) {
      return `${at}: missing`;
    }
    const difference = valueDifference(value, got[key], at);
    if (difference !== undefined) {
      return difference;
    }
  }
  const extra = Object.keys(got).find((key) => !Object.hasOwn(want, key));
  return extra === undefined
    ? undefined
    : `${memberPath(path, extra)}: not expected`;
}

function parseJson(buffer: Buffer): JsonParse {
  try {
    return { ok: true, value: JSON.parse(buffer.toString('utf8')) };
  } catch (error) {
    return {
      error: errorMessage(error),
      ok: false,
    };
  }
}

function preview(buffer: Buffer): string {
  const text = buffer.toString('utf8');
  const shown =
    text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text;
  return JSON.stringify(shown);
}

function show(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > VALUE_CHARS ? `${text.slice(0, VALUE_CHARS)}…` : text;
}

/**
 * Find the first place two JSON values differ, as a path from the root (`$`)
 * and what differs there. Returns undefined when the values are equal.
 */
function valueDifference(
  want: unknown,
  got: unknown,
  path: string,
): string | undefined {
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
  return want === got ? undefined : mismatch(path, want, got);
}

import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@goodnight-dev/predicate';

export const MODES = ['stdin', 'arg', 'fixed'] as const;
export type Mode = (typeof MODES)[number];

export interface AcceptanceCase {
  readonly name: string;
  readonly input?: string;
  readonly args?: readonly string[];
  readonly expect?: string;
  readonly exit?: number | 'nonzero';
  readonly stderr?: string;
}

export interface Acceptance {
  readonly mode: Mode;
  readonly cases: readonly AcceptanceCase[];
}

export interface AcceptanceResult {
  readonly acceptance: Acceptance | null;
  readonly errors: readonly string[];
}

/**
 * Parse a stdio kata's acceptance.json. Returns the parsed spec (null when
 * its structure is invalid) alongside any error messages, including cases
 * whose referenced fixtures are missing.
 */
export async function loadAcceptance(
  kataDir: string,
): Promise<AcceptanceResult> {
  const raw = await readFileOrNull(join(kataDir, 'acceptance.json'));
  if (raw === null) {
    return { acceptance: null, errors: ['missing acceptance.json'] };
  }

  const parsed = parseJsonSafely(raw);
  if (parsed.error !== undefined) {
    return {
      acceptance: null,
      errors: [`acceptance.json is not valid JSON: ${parsed.error}`],
    };
  }
  if (!isRecord(parsed.value)) {
    return {
      acceptance: null,
      errors: ['acceptance.json must be a JSON object'],
    };
  }

  const spec = parsed.value;
  const errors: string[] = [];
  const mode = readMode(spec.mode, errors);
  const cases = readCases(spec.cases, errors);

  if (cases !== null) {
    for (const entry of cases) {
      const fixtures = [entry.input, entry.expect].filter(
        (file): file is string => file !== undefined,
      );
      for (const file of fixtures) {
        if (!(await fileExists(join(kataDir, 'fixtures', file)))) {
          errors.push(`case "${entry.name}": missing fixture "${file}"`);
        }
      }
    }
  }

  const acceptance = mode !== null && cases !== null ? { mode, cases } : null;
  return { acceptance, errors };
}

/**
 * Validate acceptance.json and confirm every referenced fixture exists.
 * Returns a list of error messages (empty when valid).
 */
export async function validateAcceptance(kataDir: string): Promise<string[]> {
  return [...(await loadAcceptance(kataDir)).errors];
}

function readMode(value: unknown, errors: string[]): Mode | null {
  if (typeof value !== 'string' || !isMode(value)) {
    errors.push(`"mode" must be one of: ${MODES.join(', ')}`);
    return null;
  }
  return value;
}

function readCases(
  value: unknown,
  errors: string[],
): readonly AcceptanceCase[] | null {
  if (!isUnknownArray(value)) {
    errors.push('"cases" must be an array');
    return null;
  }
  if (value.length === 0) {
    errors.push('"cases" must not be empty');
    return null;
  }
  const cases: AcceptanceCase[] = [];
  for (const [index, raw] of value.entries()) {
    const parsed = readCase(raw, index, errors);
    if (parsed !== null) {
      cases.push(parsed);
    }
  }
  return cases.length === value.length ? cases : null;
}

function readCase(
  value: unknown,
  index: number,
  errors: string[],
): AcceptanceCase | null {
  if (!isRecord(value)) {
    errors.push(`case ${String(index)} must be an object`);
    return null;
  }
  const { name, input, args, expect, exit, stderr } = value;
  const label =
    typeof name === 'string' ? `case "${name}"` : `case ${String(index)}`;

  if (typeof name !== 'string' || name === '') {
    errors.push(`${label} must have a non-empty string "name"`);
    return null;
  }
  if (
    !isOptionalString(input) ||
    !isOptionalString(expect) ||
    !isOptionalString(stderr)
  ) {
    errors.push(`${label} "input", "expect", and "stderr" must be strings`);
    return null;
  }
  if (args !== undefined && !isStringArray(args)) {
    errors.push(`${label} "args" must be an array of strings`);
    return null;
  }
  if (exit !== undefined && !isExit(exit)) {
    errors.push(`${label} "exit" must be a number or "nonzero"`);
    return null;
  }
  return {
    name,
    ...(input !== undefined ? { input } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(expect !== undefined ? { expect } : {}),
    ...(exit !== undefined ? { exit } : {}),
    ...(stderr !== undefined ? { stderr } : {}),
  };
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    isUnknownArray(value) && value.every((item) => typeof item === 'string')
  );
}

function isExit(value: unknown): value is number | 'nonzero' {
  return typeof value === 'number' || value === 'nonzero';
}

function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function parseJsonSafely(raw: string): { value: unknown; error?: string } {
  try {
    return { value: JSON.parse(raw) };
  } catch (error) {
    return {
      value: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readFileOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const MODES = ['stdin', 'arg', 'fixed'] as const;
export type Mode = (typeof MODES)[number];

export interface AcceptanceCase {
  readonly name: string;
  readonly input: string;
  readonly expect: string;
}

export interface Acceptance {
  readonly mode: Mode;
  readonly cases: readonly AcceptanceCase[];
}

/**
 * Validate a stdio kata's acceptance.json and confirm every referenced
 * fixture exists. Returns a list of error messages (empty when valid).
 */
export async function validateAcceptance(kataDir: string): Promise<string[]> {
  const raw = await readFileOrNull(join(kataDir, 'acceptance.json'));
  if (raw === null) {
    return ['missing acceptance.json'];
  }

  const parsed = parseJsonSafely(raw);
  if (parsed.error !== undefined) {
    return [`acceptance.json is not valid JSON: ${parsed.error}`];
  }
  if (!isRecord(parsed.value)) {
    return ['acceptance.json must be a JSON object'];
  }

  const spec = parsed.value;
  const errors: string[] = [];
  readMode(spec.mode, errors);
  const cases = readCases(spec.cases, errors);

  for (const entry of cases) {
    for (const file of [entry.input, entry.expect]) {
      if (!(await fileExists(join(kataDir, 'fixtures', file)))) {
        errors.push(`case "${entry.name}": missing fixture "${file}"`);
      }
    }
  }

  return errors;
}

function readMode(value: unknown, errors: string[]): void {
  if (typeof value !== 'string' || !isMode(value)) {
    errors.push(`"mode" must be one of: ${MODES.join(', ')}`);
  }
}

function readCases(
  value: unknown,
  errors: string[],
): readonly AcceptanceCase[] {
  if (!isUnknownArray(value)) {
    errors.push('"cases" must be an array');
    return [];
  }
  if (value.length === 0) {
    errors.push('"cases" must not be empty');
    return [];
  }
  const cases: AcceptanceCase[] = [];
  value.forEach((raw, index) => {
    const parsed = readCase(raw, index, errors);
    if (parsed !== null) {
      cases.push(parsed);
    }
  });
  return cases;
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
  const { name, input, expect } = value;
  if (
    typeof name !== 'string' ||
    typeof input !== 'string' ||
    typeof expect !== 'string'
  ) {
    errors.push(
      `case ${String(index)} must have string "name", "input", and "expect"`,
    );
    return null;
  }
  return { name, input, expect };
}

function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

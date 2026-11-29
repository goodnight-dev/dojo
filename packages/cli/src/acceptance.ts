import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@goodnight-dev/predicate';

import type { Kind } from './kata.ts';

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

/** One request/response case for an `http` kata. */
export interface HttpCase {
  readonly name: string;
  readonly request: HttpRequest;
  readonly expect: HttpExpect;
}

export interface HttpRequest {
  readonly method?: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly bodyFixture?: string;
}

export interface HttpExpect {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly bodyFixture?: string;
}

export interface HttpAcceptance {
  readonly cases: readonly HttpCase[];
  readonly readyTimeoutMs?: number;
}

export interface HttpAcceptanceResult {
  readonly acceptance: HttpAcceptance | null;
  readonly errors: readonly string[];
}

/** A kata's acceptance spec tagged with the kind it was parsed for. */
export type LoadedAcceptance =
  | { readonly kind: 'stdio'; readonly spec: Acceptance }
  | { readonly kind: 'http'; readonly spec: HttpAcceptance };

export interface LoadedAcceptanceResult {
  readonly acceptance: LoadedAcceptance | null;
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
 * Validate acceptance.json for a kata of the given kind and confirm every
 * referenced fixture exists. Returns a list of error messages (empty when
 * valid).
 */
export async function validateAcceptance(
  kataDir: string,
  kind: Kind = 'stdio',
): Promise<string[]> {
  return [...(await loadAcceptanceByKind(kataDir, kind)).errors];
}

/**
 * Load the acceptance spec with the parser for `kind`, tagging the result so
 * callers can dispatch grading without re-reading the kata's kind.
 */
export async function loadAcceptanceByKind(
  kataDir: string,
  kind: Kind,
): Promise<LoadedAcceptanceResult> {
  if (kind === 'http') {
    const { acceptance, errors } = await loadHttpAcceptance(kataDir);
    return {
      acceptance: acceptance !== null ? { kind, spec: acceptance } : null,
      errors,
    };
  }
  const { acceptance, errors } = await loadAcceptance(kataDir);
  return {
    acceptance:
      acceptance !== null ? { kind: 'stdio', spec: acceptance } : null,
    errors,
  };
}

/**
 * Parse an http kata's acceptance.json: a list of request/response cases and an
 * optional readiness timeout. Returns the parsed spec (null when its structure
 * is invalid) alongside any error messages, including cases whose referenced
 * body fixtures are missing.
 */
export async function loadHttpAcceptance(
  kataDir: string,
): Promise<HttpAcceptanceResult> {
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

  let readyTimeoutMs: number | undefined;
  if (spec.readyTimeoutMs !== undefined) {
    if (typeof spec.readyTimeoutMs === 'number' && spec.readyTimeoutMs > 0) {
      readyTimeoutMs = spec.readyTimeoutMs;
    } else {
      errors.push('"readyTimeoutMs" must be a positive number');
    }
  }

  const cases = readHttpCases(spec.cases, errors);
  if (cases !== null) {
    for (const entry of cases) {
      const fixtures = [
        entry.request.bodyFixture,
        entry.expect.bodyFixture,
      ].filter((file): file is string => file !== undefined);
      for (const file of fixtures) {
        if (!(await fileExists(join(kataDir, 'fixtures', file)))) {
          errors.push(`case "${entry.name}": missing fixture "${file}"`);
        }
      }
    }
  }

  const acceptance =
    cases !== null
      ? { cases, ...(readyTimeoutMs !== undefined ? { readyTimeoutMs } : {}) }
      : null;
  return { acceptance, errors };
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

function readHttpCases(
  value: unknown,
  errors: string[],
): readonly HttpCase[] | null {
  if (!isUnknownArray(value)) {
    errors.push('"cases" must be an array');
    return null;
  }
  if (value.length === 0) {
    errors.push('"cases" must not be empty');
    return null;
  }
  const cases: HttpCase[] = [];
  for (const [index, raw] of value.entries()) {
    const parsed = readHttpCase(raw, index, errors);
    if (parsed !== null) {
      cases.push(parsed);
    }
  }
  return cases.length === value.length ? cases : null;
}

function readHttpCase(
  value: unknown,
  index: number,
  errors: string[],
): HttpCase | null {
  if (!isRecord(value)) {
    errors.push(`case ${String(index)} must be an object`);
    return null;
  }
  const { name, request, expect } = value;
  const label =
    typeof name === 'string' ? `case "${name}"` : `case ${String(index)}`;

  if (typeof name !== 'string' || name === '') {
    errors.push(`${label} must have a non-empty string "name"`);
    return null;
  }
  const parsedRequest = readHttpRequest(request, label, errors);
  const parsedExpect = readHttpExpect(expect, label, errors);
  if (parsedRequest === null || parsedExpect === null) {
    return null;
  }
  return { name, request: parsedRequest, expect: parsedExpect };
}

function readHttpRequest(
  value: unknown,
  label: string,
  errors: string[],
): HttpRequest | null {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "request"`);
    return null;
  }
  const { method, path, headers, body, bodyFixture } = value;
  if (typeof path !== 'string' || !path.startsWith('/')) {
    errors.push(`${label} "request.path" must be a string starting with "/"`);
    return null;
  }
  if (method !== undefined && (typeof method !== 'string' || method === '')) {
    errors.push(`${label} "request.method" must be a non-empty string`);
    return null;
  }
  const parsedHeaders = readHeaders(
    headers,
    `${label} "request.headers"`,
    errors,
  );
  if (parsedHeaders === null) {
    return null;
  }
  if (!isOptionalString(body) || !isOptionalString(bodyFixture)) {
    errors.push(
      `${label} "request.body" and "request.bodyFixture" must be strings`,
    );
    return null;
  }
  if (body !== undefined && bodyFixture !== undefined) {
    errors.push(`${label} "request" cannot set both "body" and "bodyFixture"`);
    return null;
  }
  return {
    path,
    ...(method !== undefined ? { method } : {}),
    ...(parsedHeaders.value !== undefined
      ? { headers: parsedHeaders.value }
      : {}),
    ...(body !== undefined ? { body } : {}),
    ...(bodyFixture !== undefined ? { bodyFixture } : {}),
  };
}

function readHttpExpect(
  value: unknown,
  label: string,
  errors: string[],
): HttpExpect | null {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "expect"`);
    return null;
  }
  const { status, headers, body, bodyFixture } = value;
  if (
    status !== undefined &&
    (typeof status !== 'number' || !Number.isInteger(status))
  ) {
    errors.push(`${label} "expect.status" must be an integer`);
    return null;
  }
  const parsedHeaders = readHeaders(
    headers,
    `${label} "expect.headers"`,
    errors,
  );
  if (parsedHeaders === null) {
    return null;
  }
  if (!isOptionalString(body) || !isOptionalString(bodyFixture)) {
    errors.push(
      `${label} "expect.body" and "expect.bodyFixture" must be strings`,
    );
    return null;
  }
  if (body !== undefined && bodyFixture !== undefined) {
    errors.push(`${label} "expect" cannot set both "body" and "bodyFixture"`);
    return null;
  }
  return {
    ...(status !== undefined ? { status } : {}),
    ...(parsedHeaders.value !== undefined
      ? { headers: parsedHeaders.value }
      : {}),
    ...(body !== undefined ? { body } : {}),
    ...(bodyFixture !== undefined ? { bodyFixture } : {}),
  };
}

interface HeadersParse {
  readonly value: Readonly<Record<string, string>> | undefined;
}

/** Parse an optional string→string headers object. null signals invalid. */
function readHeaders(
  value: unknown,
  label: string,
  errors: string[],
): HeadersParse | null {
  if (value === undefined) {
    return { value: undefined };
  }
  if (!isStringRecord(value)) {
    errors.push(`${label} must be an object of strings`);
    return null;
  }
  return { value };
}

function isStringRecord(
  value: unknown,
): value is Readonly<Record<string, string>> {
  return (
    isRecord(value) && Object.values(value).every((v) => typeof v === 'string')
  );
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

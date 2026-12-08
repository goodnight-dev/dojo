import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@goodnight-dev/predicate';

import type { Kind } from './kata.ts';
import { checkFixtureTree, readIgnore, readTreeSource } from './tree.ts';
import type { TreeSource } from './tree.ts';

export const MODES = ['stdin', 'arg', 'fixed'] as const;
export type Mode = (typeof MODES)[number];

/** How expected output is compared with actual output. */
export const COMPARES = ['bytes', 'json'] as const;
export type Compare = (typeof COMPARES)[number];

/** The longest time limit a case may set, in milliseconds. */
export const MAX_TIMEOUT_MS = 60_000;

/**
 * Changes to a graded process's environment: a string sets a variable, and
 * null removes it.
 */
export type EnvChanges = Readonly<Record<string, string | null>>;

/** One run of a solution: how it is invoked and what it must do. */
export interface Step {
  readonly input?: string;
  readonly args?: readonly string[];
  readonly env?: EnvChanges;
  readonly expect?: string;
  readonly compare?: Compare;
  readonly stdoutContains?: readonly string[];
  readonly exit?: number | 'nonzero';
  readonly stderr?: readonly string[];
  readonly timeoutMs?: number;
  readonly expectTree?: TreeSource;
  readonly ignore?: readonly string[];
}

/**
 * A graded case: one run, set by its own keys, or `steps` run one after
 * another in the same directory. A case's `tree` replaces the spec's.
 */
export interface AcceptanceCase extends Step {
  readonly name: string;
  readonly tree?: TreeSource;
  readonly steps?: readonly Step[];
}

export interface Acceptance {
  readonly mode?: Mode;
  readonly env?: EnvChanges;
  readonly tree?: TreeSource;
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
  readonly timeoutMs?: number;
  readonly expectTree?: TreeSource;
  readonly ignore?: readonly string[];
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
  readonly compare?: Compare;
}

export interface HttpAcceptance {
  readonly cases: readonly HttpCase[];
  readonly env?: EnvChanges;
  readonly tree?: TreeSource;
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

// The keys each part of a spec may use. Anything else is an error, so a
// misspelled option fails validation instead of silently checking nothing.
const SPEC_KEYS = ['mode', 'env', 'tree', 'cases'];
const STEP_KEYS = [
  'input',
  'args',
  'env',
  'expect',
  'compare',
  'stdoutContains',
  'exit',
  'stderr',
  'timeoutMs',
  'expectTree',
  'ignore',
];
const CASE_KEYS = ['name', 'tree', 'steps', ...STEP_KEYS];
/** The keys a case that lists `steps` keeps; the rest belong in its steps. */
const STEPS_CASE_KEYS = ['name', 'tree', 'env', 'steps'];
const HTTP_SPEC_KEYS = ['cases', 'env', 'tree', 'readyTimeoutMs'];
const HTTP_CASE_KEYS = [
  'name',
  'request',
  'expect',
  'timeoutMs',
  'expectTree',
  'ignore',
];
const HTTP_REQUEST_KEYS = ['method', 'path', 'headers', 'body', 'bodyFixture'];
const HTTP_EXPECT_KEYS = [
  'status',
  'headers',
  'body',
  'bodyFixture',
  'compare',
];

/** The grader sets these itself, so a spec may not. */
const HTTP_RESERVED_ENV = ['PORT'];

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** An optional field's parsed value; the parsers return null when invalid. */
interface Optional<T> {
  readonly value: T | undefined;
}

/**
 * Parse a stdio kata's acceptance.json. Returns the parsed spec (null when
 * its structure is invalid) alongside any error messages, including cases
 * whose referenced fixtures are missing.
 */
export async function loadAcceptance(
  kataDir: string,
): Promise<AcceptanceResult> {
  const { spec, errors } = await readSpec(kataDir);
  if (spec === null) {
    return { acceptance: null, errors };
  }

  const known = hasOnlyKeys(spec, SPEC_KEYS, 'acceptance.json', errors);
  const mode = readMode(spec.mode, errors);
  const env = readEnv(spec.env, '"env"', errors);
  const tree = readTreeSource(spec.tree, '"tree"', errors);
  const cases = readCases(spec.cases, errors);

  // A mode says how a case's input reaches the solution, so only a spec with
  // an input needs one.
  const modeMissing =
    mode !== null && mode.value === undefined && (cases ?? []).some(hasInput);
  if (modeMissing) {
    errors.push(
      `a case has an "input", so "mode" must be one of: ${MODES.join(', ')}`,
    );
  }
  await checkCaseFixtures(kataDir, tree?.value, cases ?? [], errors);

  const acceptance =
    known &&
    !modeMissing &&
    mode !== null &&
    env !== null &&
    tree !== null &&
    cases !== null
      ? {
          ...(mode.value !== undefined ? { mode: mode.value } : {}),
          ...(env.value !== undefined ? { env: env.value } : {}),
          ...(tree.value !== undefined ? { tree: tree.value } : {}),
          cases,
        }
      : null;
  return { acceptance, errors };
}

function hasInput(entry: AcceptanceCase): boolean {
  return (entry.steps ?? [entry]).some((step) => step.input !== undefined);
}

/**
 * Confirm that every fixture the cases name exists: inputs, expected output,
 * and fixture trees, each tree checked once.
 */
async function checkCaseFixtures(
  kataDir: string,
  specTree: TreeSource | undefined,
  cases: readonly AcceptanceCase[],
  errors: string[],
): Promise<void> {
  const trees = new Set<string>();
  const noteTree = (source: TreeSource | undefined): void => {
    if (source !== undefined && 'fixture' in source) {
      trees.add(source.fixture);
    }
  };
  noteTree(specTree);
  for (const entry of cases) {
    noteTree(entry.tree);
    for (const step of entry.steps ?? [entry]) {
      if (step.input !== undefined) {
        await checkFixture(kataDir, entry.name, step.input, false, errors);
      }
      if (step.expect !== undefined) {
        const json = step.compare === 'json';
        await checkFixture(kataDir, entry.name, step.expect, json, errors);
      }
      noteTree(step.expectTree);
    }
  }
  await checkTrees(kataDir, trees, errors);
}

async function checkTrees(
  kataDir: string,
  trees: ReadonlySet<string>,
  errors: string[],
): Promise<void> {
  for (const name of trees) {
    await checkFixtureTree(join(kataDir, 'fixtures'), name, errors);
  }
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
 * Parse an http kata's acceptance.json: a list of request/response cases, the
 * server's environment, and an optional readiness timeout. Returns the parsed
 * spec (null when its structure is invalid) alongside any error messages,
 * including cases whose referenced body fixtures are missing.
 */
export async function loadHttpAcceptance(
  kataDir: string,
): Promise<HttpAcceptanceResult> {
  const { spec, errors } = await readSpec(kataDir);
  if (spec === null) {
    return { acceptance: null, errors };
  }

  const known = hasOnlyKeys(spec, HTTP_SPEC_KEYS, 'acceptance.json', errors);

  let readyTimeoutMs: number | undefined;
  if (spec.readyTimeoutMs !== undefined) {
    if (typeof spec.readyTimeoutMs === 'number' && spec.readyTimeoutMs > 0) {
      readyTimeoutMs = spec.readyTimeoutMs;
    } else {
      errors.push('"readyTimeoutMs" must be a positive number');
    }
  }

  const env = readEnv(spec.env, '"env"', errors, HTTP_RESERVED_ENV);
  const tree = readTreeSource(spec.tree, '"tree"', errors);
  const cases = readHttpCases(spec.cases, errors);
  const trees = new Set<string>();
  for (const source of [tree?.value, ...(cases ?? []).map(caseTree)]) {
    if (source !== undefined && 'fixture' in source) {
      trees.add(source.fixture);
    }
  }
  await checkTrees(kataDir, trees, errors);
  if (cases !== null) {
    for (const entry of cases) {
      const { request, expect } = entry;
      if (request.bodyFixture !== undefined) {
        await checkFixture(
          kataDir,
          entry.name,
          request.bodyFixture,
          false,
          errors,
        );
      }
      if (expect.bodyFixture !== undefined) {
        const json = expect.compare === 'json';
        await checkFixture(
          kataDir,
          entry.name,
          expect.bodyFixture,
          json,
          errors,
        );
      }
    }
  }

  const acceptance =
    known && env !== null && tree !== null && cases !== null
      ? {
          cases,
          ...(env.value !== undefined ? { env: env.value } : {}),
          ...(tree.value !== undefined ? { tree: tree.value } : {}),
          ...(readyTimeoutMs !== undefined ? { readyTimeoutMs } : {}),
        }
      : null;
  return { acceptance, errors };
}

function caseTree(entry: HttpCase): TreeSource | undefined {
  return entry.expectTree;
}

interface SpecRead {
  readonly spec: Readonly<Record<string, unknown>> | null;
  readonly errors: string[];
}

/** Read acceptance.json and check that it holds a JSON object. */
async function readSpec(kataDir: string): Promise<SpecRead> {
  const raw = await readFileOrNull(join(kataDir, 'acceptance.json'));
  if (raw === null) {
    return { spec: null, errors: ['missing acceptance.json'] };
  }
  const parsed = parseJsonSafely(raw);
  if (parsed.error !== undefined) {
    return {
      spec: null,
      errors: [`acceptance.json is not valid JSON: ${parsed.error}`],
    };
  }
  if (!isRecord(parsed.value)) {
    return { spec: null, errors: ['acceptance.json must be a JSON object'] };
  }
  return { spec: parsed.value, errors: [] };
}

/** Confirm a case's fixture exists and, when compared as JSON, parses. */
async function checkFixture(
  kataDir: string,
  caseName: string,
  file: string,
  json: boolean,
  errors: string[],
): Promise<void> {
  const path = join(kataDir, 'fixtures', file);
  if (!(await fileExists(path))) {
    errors.push(`case "${caseName}": missing fixture "${file}"`);
    return;
  }
  if (!json) {
    return;
  }
  const parsed = parseJsonSafely(await readFile(path, 'utf8'));
  if (parsed.error !== undefined) {
    errors.push(
      `case "${caseName}": fixture "${file}" is not valid JSON: ${parsed.error}`,
    );
  }
}

function readMode(value: unknown, errors: string[]): Optional<Mode> | null {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isMode(value)) {
    return { value };
  }
  errors.push(`"mode" must be one of: ${MODES.join(', ')}`);
  return null;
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
  const { name } = value;
  const label =
    typeof name === 'string' ? `case "${name}"` : `case ${String(index)}`;

  if (typeof name !== 'string' || name === '') {
    errors.push(`${label} must have a non-empty string "name"`);
    return null;
  }
  if (!hasOnlyKeys(value, CASE_KEYS, label, errors)) {
    return null;
  }
  const tree = readTreeSource(value.tree, `${label} "tree"`, errors);
  if (value.steps === undefined) {
    const run = readStep(value, label, errors);
    if (tree === null || run === null) {
      return null;
    }
    return {
      name,
      ...(tree.value !== undefined ? { tree: tree.value } : {}),
      ...run,
    };
  }
  const stray = Object.keys(value).filter(
    (key) => !STEPS_CASE_KEYS.includes(key),
  );
  for (const key of stray) {
    errors.push(`${label} has "steps", so "${key}" belongs in a step`);
  }
  const env = readEnv(value.env, `${label} "env"`, errors);
  const steps = readSteps(value.steps, label, errors);
  if (stray.length > 0 || tree === null || env === null || steps === null) {
    return null;
  }
  return {
    name,
    ...(tree.value !== undefined ? { tree: tree.value } : {}),
    ...(env.value !== undefined ? { env: env.value } : {}),
    steps,
  };
}

function readSteps(
  value: unknown,
  label: string,
  errors: string[],
): readonly Step[] | null {
  if (!isUnknownArray(value) || value.length === 0) {
    errors.push(`${label} "steps" must be a non-empty array`);
    return null;
  }
  const steps: Step[] = [];
  for (const [index, raw] of value.entries()) {
    const stepLabel = `${label} step ${String(index + 1)}`;
    if (!isRecord(raw)) {
      errors.push(`${stepLabel} must be an object`);
      continue;
    }
    if (!hasOnlyKeys(raw, STEP_KEYS, stepLabel, errors)) {
      continue;
    }
    const step = readStep(raw, stepLabel, errors);
    if (step !== null) {
      steps.push(step);
    }
  }
  return steps.length === value.length ? steps : null;
}

/** Parse the keys of one run: how the solution is invoked and what it must do. */
function readStep(
  value: Readonly<Record<string, unknown>>,
  label: string,
  errors: string[],
): Step | null {
  const { input, args, expect, exit } = value;
  if (!isOptionalString(input) || !isOptionalString(expect)) {
    errors.push(`${label} "input" and "expect" must be strings`);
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
  const env = readEnv(value.env, `${label} "env"`, errors);
  const compare = readCompare(value.compare, `${label} "compare"`, errors);
  const stdoutContains = readTexts(
    value.stdoutContains,
    `${label} "stdoutContains"`,
    errors,
  );
  const stderr = readTexts(value.stderr, `${label} "stderr"`, errors);
  const timeoutMs = readTimeout(
    value.timeoutMs,
    `${label} "timeoutMs"`,
    errors,
  );
  const expectTree = readTreeSource(
    value.expectTree,
    `${label} "expectTree"`,
    errors,
  );
  const ignore = readIgnore(value.ignore, `${label} "ignore"`, errors);
  if (
    env === null ||
    compare === null ||
    stdoutContains === null ||
    stderr === null ||
    timeoutMs === null ||
    expectTree === null ||
    ignore === null
  ) {
    return null;
  }
  if (compare.value !== undefined && expect === undefined) {
    errors.push(`${label} "compare" needs an "expect" fixture`);
    return null;
  }
  if (ignore.value !== undefined && expectTree.value === undefined) {
    errors.push(`${label} "ignore" needs an "expectTree"`);
    return null;
  }
  return {
    ...(input !== undefined ? { input } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(env.value !== undefined ? { env: env.value } : {}),
    ...(expect !== undefined ? { expect } : {}),
    ...(compare.value !== undefined ? { compare: compare.value } : {}),
    ...(stdoutContains.value !== undefined
      ? { stdoutContains: stdoutContains.value }
      : {}),
    ...(exit !== undefined ? { exit } : {}),
    ...(stderr.value !== undefined ? { stderr: stderr.value } : {}),
    ...(timeoutMs.value !== undefined ? { timeoutMs: timeoutMs.value } : {}),
    ...(expectTree.value !== undefined ? { expectTree: expectTree.value } : {}),
    ...(ignore.value !== undefined ? { ignore: ignore.value } : {}),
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
  if (!hasOnlyKeys(value, HTTP_CASE_KEYS, label, errors)) {
    return null;
  }
  const parsedRequest = readHttpRequest(request, label, errors);
  const parsedExpect = readHttpExpect(expect, label, errors);
  const timeoutMs = readTimeout(
    value.timeoutMs,
    `${label} "timeoutMs"`,
    errors,
  );
  const expectTree = readTreeSource(
    value.expectTree,
    `${label} "expectTree"`,
    errors,
  );
  const ignore = readIgnore(value.ignore, `${label} "ignore"`, errors);
  if (
    parsedRequest === null ||
    parsedExpect === null ||
    timeoutMs === null ||
    expectTree === null ||
    ignore === null
  ) {
    return null;
  }
  if (ignore.value !== undefined && expectTree.value === undefined) {
    errors.push(`${label} "ignore" needs an "expectTree"`);
    return null;
  }
  return {
    name,
    request: parsedRequest,
    expect: parsedExpect,
    ...(timeoutMs.value !== undefined ? { timeoutMs: timeoutMs.value } : {}),
    ...(expectTree.value !== undefined ? { expectTree: expectTree.value } : {}),
    ...(ignore.value !== undefined ? { ignore: ignore.value } : {}),
  };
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
  if (!hasOnlyKeys(value, HTTP_REQUEST_KEYS, `${label} "request"`, errors)) {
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
  if (!hasOnlyKeys(value, HTTP_EXPECT_KEYS, `${label} "expect"`, errors)) {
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
  const compare = readCompare(
    value.compare,
    `${label} "expect.compare"`,
    errors,
  );
  if (compare === null) {
    return null;
  }
  if (compare.value !== undefined) {
    if (body === undefined && bodyFixture === undefined) {
      errors.push(
        `${label} "expect.compare" needs a "body" or a "bodyFixture"`,
      );
      return null;
    }
    if (compare.value === 'json' && body !== undefined) {
      const parsed = parseJsonSafely(body);
      if (parsed.error !== undefined) {
        errors.push(
          `${label} "expect.body" is not valid JSON: ${parsed.error}`,
        );
        return null;
      }
    }
  }
  return {
    ...(status !== undefined ? { status } : {}),
    ...(parsedHeaders.value !== undefined
      ? { headers: parsedHeaders.value }
      : {}),
    ...(body !== undefined ? { body } : {}),
    ...(bodyFixture !== undefined ? { bodyFixture } : {}),
    ...(compare.value !== undefined ? { compare: compare.value } : {}),
  };
}

/** Report each key of `value` that is not in `allowed`; true when none. */
function hasOnlyKeys(
  value: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
  what: string,
  errors: string[],
): boolean {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  for (const key of unknown) {
    errors.push(`${what} has an unknown key "${key}"`);
  }
  return unknown.length === 0;
}

/**
 * Parse an optional `env`: an object of variable names, each mapped to a
 * string to set it or null to remove it. Names in `reserved` are refused.
 */
function readEnv(
  value: unknown,
  what: string,
  errors: string[],
  reserved: readonly string[] = [],
): Optional<EnvChanges> | null {
  if (value === undefined) {
    return { value: undefined };
  }
  if (!isRecord(value)) {
    errors.push(`${what} must be an object`);
    return null;
  }
  const env: Record<string, string | null> = {};
  let valid = true;
  for (const [key, entry] of Object.entries(value)) {
    if (!ENV_NAME.test(key)) {
      errors.push(
        `${what} has an invalid variable name ${JSON.stringify(key)}`,
      );
      valid = false;
    } else if (reserved.includes(key)) {
      errors.push(`${what} cannot set ${key}, which the grader sets`);
      valid = false;
    } else if (typeof entry === 'string' || entry === null) {
      env[key] = entry;
    } else {
      errors.push(`${what} must map ${key} to a string, or to null`);
      valid = false;
    }
  }
  return valid ? { value: env } : null;
}

/** Parse an optional time limit: whole milliseconds, 1 to MAX_TIMEOUT_MS. */
function readTimeout(
  value: unknown,
  what: string,
  errors: string[],
): Optional<number> | null {
  if (value === undefined) {
    return { value: undefined };
  }
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_TIMEOUT_MS
  ) {
    return { value };
  }
  errors.push(
    `${what} must be a whole number of milliseconds from 1 to ${String(MAX_TIMEOUT_MS)}`,
  );
  return null;
}

/** Parse optional required text: one non-empty string or a list of them. */
function readTexts(
  value: unknown,
  what: string,
  errors: string[],
): Optional<readonly string[]> | null {
  if (value === undefined) {
    return { value: undefined };
  }
  const texts = typeof value === 'string' ? [value] : value;
  if (
    isStringArray(texts) &&
    texts.length > 0 &&
    texts.every((text) => text !== '')
  ) {
    return { value: texts };
  }
  errors.push(`${what} must be a non-empty string or a list of them`);
  return null;
}

function readCompare(
  value: unknown,
  what: string,
  errors: string[],
): Optional<Compare> | null {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isCompare(value)) {
    return { value };
  }
  errors.push(`${what} must be one of: ${COMPARES.join(', ')}`);
  return null;
}

/** Parse an optional string→string headers object. null signals invalid. */
function readHeaders(
  value: unknown,
  label: string,
  errors: string[],
): Optional<Readonly<Record<string, string>>> | null {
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

function isCompare(value: string): value is Compare {
  return (COMPARES as readonly string[]).includes(value);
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

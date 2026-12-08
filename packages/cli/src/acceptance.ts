import { isRecord } from '@goodnight-dev/predicate';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

import type { Kind } from './kata.ts';
import type { TreeSource } from './tree.ts';

import { allInSequence } from './sequence.ts';
import { checkFixtureTree, readIgnore, readTreeSource } from './tree.ts';

export const MODES = ['stdin', 'arg', 'fixed'] as const;
export type Mode = (typeof MODES)[number];

/** How expected output is compared with actual output. */
export const COMPARES = ['bytes', 'json'] as const;
export type Compare = (typeof COMPARES)[number];

/** The longest time limit a case may set, in milliseconds. */
export const MAX_TIMEOUT_MS = 60_000;

export interface Acceptance {
  readonly cases: readonly AcceptanceCase[];
  readonly env?: EnvironmentChanges;
  readonly mode?: Mode;
  readonly tree?: TreeSource;
}

/**
 * A graded case: one run, set by its own keys, or `steps` run one after
 * another in the same directory. A case's `tree` replaces the spec's.
 */
export interface AcceptanceCase extends Step {
  readonly name: string;
  readonly steps?: readonly Step[];
  readonly tree?: TreeSource;
}

export interface AcceptanceResult {
  readonly acceptance: Acceptance | undefined;
  readonly errors: readonly string[];
}

/**
 * Changes to a graded process's environment: a string sets a variable, and
 * null removes it.
 */
export type EnvironmentChanges = Readonly<Record<string, null | string>>;

export interface HttpAcceptance {
  readonly cases: readonly HttpCase[];
  readonly env?: EnvironmentChanges;
  readonly readyTimeoutMs?: number;
  readonly tree?: TreeSource;
}

export interface HttpAcceptanceResult {
  readonly acceptance: HttpAcceptance | undefined;
  readonly errors: readonly string[];
}

/** One request/response case for an `http` kata. */
export interface HttpCase {
  readonly expect: HttpExpect;
  readonly expectTree?: TreeSource;
  readonly ignore?: readonly string[];
  readonly name: string;
  readonly request: HttpRequest;
  readonly timeoutMs?: number;
}

export interface HttpExpect {
  readonly body?: string;
  readonly bodyFixture?: string;
  readonly compare?: Compare;
  readonly headers?: Readonly<Record<string, string>>;
  readonly status?: number;
}

export interface HttpRequest {
  readonly body?: string;
  readonly bodyFixture?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly method?: string;
  readonly path: string;
}

/** A kata's acceptance spec tagged with the kind it was parsed for. */
export type LoadedAcceptance =
  | { readonly kind: 'http'; readonly spec: HttpAcceptance }
  | { readonly kind: 'stdio'; readonly spec: Acceptance };

export interface LoadedAcceptanceResult {
  readonly acceptance: LoadedAcceptance | undefined;
  readonly errors: readonly string[];
}

/** One run of a solution: how it is invoked and what it must do. */
export interface Step {
  readonly args?: readonly string[];
  readonly compare?: Compare;
  readonly env?: EnvironmentChanges;
  readonly exit?: 'nonzero' | number;
  readonly expect?: string;
  readonly expectTree?: TreeSource;
  readonly ignore?: readonly string[];
  readonly input?: string;
  readonly stderr?: readonly string[];
  readonly stdoutContains?: readonly string[];
  readonly timeoutMs?: number;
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
const STEPS_CASE_KEYS = new Set(['env', 'name', 'steps', 'tree']);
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

const ENV_NAME = /^[A-Za-z_]\w*$/u;

/** An optional field's parsed value; a parser returns undefined if invalid. */
interface Optional<T> {
  readonly value: T | undefined;
}

interface SpecRead {
  readonly errors: string[];
  readonly spec: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Parse a stdio kata's acceptance.json. Returns the parsed spec (undefined when
 * its structure is invalid) alongside any error messages, including cases
 * whose referenced fixtures are missing.
 */
export async function loadAcceptance(
  kataDirectory: string,
): Promise<AcceptanceResult> {
  const { errors, spec } = await readSpec(kataDirectory);
  if (spec === undefined) {
    return { acceptance: undefined, errors };
  }

  const hasOnlyKnownKeys = hasOnlyKeys(
    spec,
    SPEC_KEYS,
    'acceptance.json',
    errors,
  );
  const mode = readMode(spec['mode'], errors);
  const environment = readEnvironment(spec['env'], '"env"', errors);
  const tree = readTreeSource(spec['tree'], '"tree"', errors);
  const cases = readCases(spec['cases'], errors);

  // A mode says how a case's input reaches the solution, so only a spec with
  // an input needs one.
  const isModeMissing =
    mode !== undefined &&
    mode.value === undefined &&
    (cases ?? []).some((testCase) => hasInput(testCase));
  if (isModeMissing) {
    errors.push(
      `a case has an "input", so "mode" must be one of: ${MODES.join(', ')}`,
    );
  }
  await checkCaseFixtures(kataDirectory, tree?.value, cases ?? [], errors);

  const acceptance =
    hasOnlyKnownKeys &&
    !isModeMissing &&
    mode !== undefined &&
    environment !== undefined &&
    tree !== undefined &&
    cases !== undefined
      ? {
          ...(mode.value !== undefined && { mode: mode.value }),
          ...(environment.value !== undefined && { env: environment.value }),
          ...(tree.value !== undefined && { tree: tree.value }),
          cases,
        }
      : undefined;
  return { acceptance, errors };
}

/**
 * Load the acceptance spec with the parser for `kind`, tagging the result so
 * callers can dispatch grading without re-reading the kata's kind.
 */
export async function loadAcceptanceByKind(
  kataDirectory: string,
  kind: Kind,
): Promise<LoadedAcceptanceResult> {
  if (kind === 'http') {
    const { acceptance, errors } = await loadHttpAcceptance(kataDirectory);
    return {
      acceptance:
        acceptance === undefined ? undefined : { kind, spec: acceptance },
      errors,
    };
  }
  const { acceptance, errors } = await loadAcceptance(kataDirectory);
  return {
    acceptance:
      acceptance === undefined
        ? undefined
        : { kind: 'stdio', spec: acceptance },
    errors,
  };
}

/**
 * Parse an http kata's acceptance.json: a list of request/response cases, the
 * server's environment, and an optional readiness timeout. Returns the parsed
 * spec (undefined when its structure is invalid) alongside any error messages,
 * including cases whose referenced body fixtures are missing.
 */
export async function loadHttpAcceptance(
  kataDirectory: string,
): Promise<HttpAcceptanceResult> {
  const { errors, spec } = await readSpec(kataDirectory);
  if (spec === undefined) {
    return { acceptance: undefined, errors };
  }

  const hasOnlyKnownKeys = hasOnlyKeys(
    spec,
    HTTP_SPEC_KEYS,
    'acceptance.json',
    errors,
  );

  let readyTimeoutMs: number | undefined;
  if (spec['readyTimeoutMs'] !== undefined) {
    if (
      typeof spec['readyTimeoutMs'] === 'number' &&
      spec['readyTimeoutMs'] > 0
    ) {
      readyTimeoutMs = spec['readyTimeoutMs'];
    } else {
      errors.push('"readyTimeoutMs" must be a positive number');
    }
  }

  const environment = readEnvironment(
    spec['env'],
    '"env"',
    errors,
    HTTP_RESERVED_ENV,
  );
  const tree = readTreeSource(spec['tree'], '"tree"', errors);
  const cases = readHttpCases(spec['cases'], errors);
  const trees = new Set<string>();
  const sources = [
    tree?.value,
    ...(cases ?? []).map((testCase) => caseTree(testCase)),
  ];
  for (const source of sources) {
    if (source !== undefined && 'fixture' in source) {
      trees.add(source.fixture);
    }
  }
  await checkTrees(kataDirectory, trees, errors);
  if (cases !== undefined) {
    await allInSequence(cases, async (entry) => {
      const { expect, request } = entry;
      if (request.bodyFixture !== undefined) {
        await checkFixture(
          kataDirectory,
          entry.name,
          request.bodyFixture,
          false,
          errors,
        );
      }
      if (expect.bodyFixture === undefined) {
        return;
      }
      const isJson = expect.compare === 'json';
      await checkFixture(
        kataDirectory,
        entry.name,
        expect.bodyFixture,
        isJson,
        errors,
      );
    });
  }

  const acceptance =
    hasOnlyKnownKeys &&
    environment !== undefined &&
    tree !== undefined &&
    cases !== undefined
      ? {
          cases,
          ...(environment.value !== undefined && { env: environment.value }),
          ...(tree.value !== undefined && { tree: tree.value }),
          ...(readyTimeoutMs !== undefined && { readyTimeoutMs }),
        }
      : undefined;
  return { acceptance, errors };
}

/**
 * Validate acceptance.json for a kata of the given kind and confirm every
 * referenced fixture exists. Returns a list of error messages (empty when
 * valid).
 */
export async function validateAcceptance(
  kataDirectory: string,
  kind: Kind = 'stdio',
): Promise<string[]> {
  const { errors } = await loadAcceptanceByKind(kataDirectory, kind);
  return [...errors];
}

function caseTree(entry: HttpCase): TreeSource | undefined {
  return entry.expectTree;
}

/**
 * Confirm that every fixture the cases name exists: inputs, expected output,
 * and fixture trees, each tree checked once.
 */
async function checkCaseFixtures(
  kataDirectory: string,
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
  await allInSequence(cases, async (entry) => {
    noteTree(entry.tree);
    const steps = entry.steps ?? [entry];
    await allInSequence(steps, async (step) => {
      if (step.input !== undefined) {
        await checkFixture(
          kataDirectory,
          entry.name,
          step.input,
          false,
          errors,
        );
      }
      if (step.expect !== undefined) {
        const isJson = step.compare === 'json';
        await checkFixture(
          kataDirectory,
          entry.name,
          step.expect,
          isJson,
          errors,
        );
      }
      noteTree(step.expectTree);
    });
  });
  await checkTrees(kataDirectory, trees, errors);
}

/** Confirm a case's fixture exists and, when compared as JSON, parses. */
async function checkFixture(
  kataDirectory: string,
  caseName: string,
  file: string,
  isJson: boolean,
  errors: string[],
): Promise<void> {
  const fixturePath = path.join(kataDirectory, 'fixtures', file);
  if (!(await doesFileExist(fixturePath))) {
    errors.push(`case "${caseName}": missing fixture "${file}"`);
    return;
  }
  if (!isJson) {
    return;
  }
  const parsed = parseJsonSafely(await readFile(fixturePath, 'utf8'));
  if (parsed.error !== undefined) {
    errors.push(
      `case "${caseName}": fixture "${file}" is not valid JSON: ${parsed.error}`,
    );
  }
}

async function checkTrees(
  kataDirectory: string,
  trees: ReadonlySet<string>,
  errors: string[],
): Promise<void> {
  await allInSequence(trees, async (name) => {
    await checkFixtureTree(path.join(kataDirectory, 'fixtures'), name, errors);
  });
}

async function doesFileExist(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function hasInput(entry: AcceptanceCase): boolean {
  return (entry.steps ?? [entry]).some((step) => step.input !== undefined);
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

function isCompare(value: string): value is Compare {
  return (COMPARES as readonly string[]).includes(value);
}

function isExit(value: unknown): value is 'nonzero' | number {
  return typeof value === 'number' || value === 'nonzero';
}

function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    isUnknownArray(value) && value.every((item) => typeof item === 'string')
  );
}

function isStringRecord(
  value: unknown,
): value is Readonly<Record<string, string>> {
  return (
    isRecord(value) && Object.values(value).every((v) => typeof v === 'string')
  );
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function parseJsonSafely(raw: string): { error?: string; value: unknown } {
  try {
    return { value: JSON.parse(raw) };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      value: undefined,
    };
  }
}

function readCase(
  value: unknown,
  index: number,
  errors: string[],
): AcceptanceCase | undefined {
  if (!isRecord(value)) {
    errors.push(`case ${String(index)} must be an object`);
    return undefined;
  }
  const { name } = value;
  const label =
    typeof name === 'string' ? `case "${name}"` : `case ${String(index)}`;

  if (typeof name !== 'string' || name === '') {
    errors.push(`${label} must have a non-empty string "name"`);
    return undefined;
  }
  if (!hasOnlyKeys(value, CASE_KEYS, label, errors)) {
    return undefined;
  }
  const tree = readTreeSource(value['tree'], `${label} "tree"`, errors);
  if (value['steps'] === undefined) {
    const run = readStep(value, label, errors);
    if (tree === undefined || run === undefined) {
      return undefined;
    }
    return {
      name,
      ...(tree.value !== undefined && { tree: tree.value }),
      ...run,
    };
  }
  const stray = Object.keys(value).filter((key) => !STEPS_CASE_KEYS.has(key));
  for (const key of stray) {
    errors.push(`${label} has "steps", so "${key}" belongs in a step`);
  }
  const environment = readEnvironment(value['env'], `${label} "env"`, errors);
  const steps = readSteps(value['steps'], label, errors);
  if (
    tree === undefined ||
    environment === undefined ||
    steps === undefined ||
    stray.length > 0
  ) {
    return undefined;
  }
  return {
    name,
    ...(tree.value !== undefined && { tree: tree.value }),
    ...(environment.value !== undefined && { env: environment.value }),
    steps,
  };
}

function readCases(
  value: unknown,
  errors: string[],
): readonly AcceptanceCase[] | undefined {
  if (!isUnknownArray(value)) {
    errors.push('"cases" must be an array');
    return undefined;
  }
  if (value.length === 0) {
    errors.push('"cases" must not be empty');
    return undefined;
  }
  const cases: AcceptanceCase[] = [];
  for (const [index, raw] of value.entries()) {
    const parsed = readCase(raw, index, errors);
    if (parsed !== undefined) {
      cases.push(parsed);
    }
  }
  return cases.length === value.length ? cases : undefined;
}

function readCompare(
  value: unknown,
  what: string,
  errors: string[],
): Optional<Compare> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isCompare(value)) {
    return { value };
  }
  errors.push(`${what} must be one of: ${COMPARES.join(', ')}`);
  return undefined;
}

/**
 * Parse an optional `env`: an object of variable names, each mapped to a
 * string to set it or null to remove it. Names in `reserved` are refused.
 */
function readEnvironment(
  value: unknown,
  what: string,
  errors: string[],
  reserved: readonly string[] = [],
): Optional<EnvironmentChanges> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (!isRecord(value)) {
    errors.push(`${what} must be an object`);
    return undefined;
  }
  const environment: Record<string, null | string> = {};
  let isValid = true;
  for (const [key, entry] of Object.entries(value)) {
    if (!ENV_NAME.test(key)) {
      errors.push(
        `${what} has an invalid variable name ${JSON.stringify(key)}`,
      );
      isValid = false;
    } else if (reserved.includes(key)) {
      errors.push(`${what} cannot set ${key}, which the grader sets`);
      isValid = false;
    } else if (typeof entry === 'string' || entry === null) {
      environment[key] = entry;
    } else {
      errors.push(`${what} must map ${key} to a string, or to null`);
      isValid = false;
    }
  }
  return isValid ? { value: environment } : undefined;
}

async function readFileOrUndefined(
  filePath: string,
): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

/** Parse an optional string→string headers object; undefined if invalid. */
function readHeaders(
  value: unknown,
  label: string,
  errors: string[],
): Optional<Readonly<Record<string, string>>> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (!isStringRecord(value)) {
    errors.push(`${label} must be an object of strings`);
    return undefined;
  }
  return { value };
}

function readHttpCase(
  value: unknown,
  index: number,
  errors: string[],
): HttpCase | undefined {
  if (!isRecord(value)) {
    errors.push(`case ${String(index)} must be an object`);
    return undefined;
  }
  const { expect, name, request } = value;
  const label =
    typeof name === 'string' ? `case "${name}"` : `case ${String(index)}`;

  if (typeof name !== 'string' || name === '') {
    errors.push(`${label} must have a non-empty string "name"`);
    return undefined;
  }
  if (!hasOnlyKeys(value, HTTP_CASE_KEYS, label, errors)) {
    return undefined;
  }
  const parsedRequest = readHttpRequest(request, label, errors);
  const parsedExpect = readHttpExpect(expect, label, errors);
  const timeoutMs = readTimeout(
    value['timeoutMs'],
    `${label} "timeoutMs"`,
    errors,
  );
  const expectTree = readTreeSource(
    value['expectTree'],
    `${label} "expectTree"`,
    errors,
  );
  const ignore = readIgnore(value['ignore'], `${label} "ignore"`, errors);
  if (
    parsedRequest === undefined ||
    parsedExpect === undefined ||
    timeoutMs === undefined ||
    expectTree === undefined ||
    ignore === undefined
  ) {
    return undefined;
  }
  if (ignore.value !== undefined && expectTree.value === undefined) {
    errors.push(`${label} "ignore" needs an "expectTree"`);
    return undefined;
  }
  return {
    expect: parsedExpect,
    name,
    request: parsedRequest,
    ...(timeoutMs.value !== undefined && { timeoutMs: timeoutMs.value }),
    ...(expectTree.value !== undefined && { expectTree: expectTree.value }),
    ...(ignore.value !== undefined && { ignore: ignore.value }),
  };
}

function readHttpCases(
  value: unknown,
  errors: string[],
): readonly HttpCase[] | undefined {
  if (!isUnknownArray(value)) {
    errors.push('"cases" must be an array');
    return undefined;
  }
  if (value.length === 0) {
    errors.push('"cases" must not be empty');
    return undefined;
  }
  const cases: HttpCase[] = [];
  for (const [index, raw] of value.entries()) {
    const parsed = readHttpCase(raw, index, errors);
    if (parsed !== undefined) {
      cases.push(parsed);
    }
  }
  return cases.length === value.length ? cases : undefined;
}

function readHttpExpect(
  value: unknown,
  label: string,
  errors: string[],
): HttpExpect | undefined {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "expect"`);
    return undefined;
  }
  if (!hasOnlyKeys(value, HTTP_EXPECT_KEYS, `${label} "expect"`, errors)) {
    return undefined;
  }
  const { body, bodyFixture, headers, status } = value;
  if (
    status !== undefined &&
    (typeof status !== 'number' || !Number.isSafeInteger(status))
  ) {
    errors.push(`${label} "expect.status" must be an integer`);
    return undefined;
  }
  const parsedHeaders = readHeaders(
    headers,
    `${label} "expect.headers"`,
    errors,
  );
  if (parsedHeaders === undefined) {
    return undefined;
  }
  if (!isOptionalString(body) || !isOptionalString(bodyFixture)) {
    errors.push(
      `${label} "expect.body" and "expect.bodyFixture" must be strings`,
    );
    return undefined;
  }
  if (body !== undefined && bodyFixture !== undefined) {
    errors.push(`${label} "expect" cannot set both "body" and "bodyFixture"`);
    return undefined;
  }
  const compare = readCompare(
    value['compare'],
    `${label} "expect.compare"`,
    errors,
  );
  if (compare === undefined) {
    return undefined;
  }
  if (compare.value !== undefined) {
    if (body === undefined && bodyFixture === undefined) {
      errors.push(
        `${label} "expect.compare" needs a "body" or a "bodyFixture"`,
      );
      return undefined;
    }
    if (body !== undefined && compare.value === 'json') {
      const parsed = parseJsonSafely(body);
      if (parsed.error !== undefined) {
        errors.push(
          `${label} "expect.body" is not valid JSON: ${parsed.error}`,
        );
        return undefined;
      }
    }
  }
  return {
    ...(status !== undefined && { status }),
    ...(parsedHeaders.value !== undefined && { headers: parsedHeaders.value }),
    ...(body !== undefined && { body }),
    ...(bodyFixture !== undefined && { bodyFixture }),
    ...(compare.value !== undefined && { compare: compare.value }),
  };
}

function readHttpRequest(
  value: unknown,
  label: string,
  errors: string[],
): HttpRequest | undefined {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "request"`);
    return undefined;
  }
  if (!hasOnlyKeys(value, HTTP_REQUEST_KEYS, `${label} "request"`, errors)) {
    return undefined;
  }
  const { body, bodyFixture, headers, method, path: requestPath } = value;
  if (typeof requestPath !== 'string' || !requestPath.startsWith('/')) {
    errors.push(`${label} "request.path" must be a string starting with "/"`);
    return undefined;
  }
  if (method !== undefined && (typeof method !== 'string' || method === '')) {
    errors.push(`${label} "request.method" must be a non-empty string`);
    return undefined;
  }
  const parsedHeaders = readHeaders(
    headers,
    `${label} "request.headers"`,
    errors,
  );
  if (parsedHeaders === undefined) {
    return undefined;
  }
  if (!isOptionalString(body) || !isOptionalString(bodyFixture)) {
    errors.push(
      `${label} "request.body" and "request.bodyFixture" must be strings`,
    );
    return undefined;
  }
  if (body !== undefined && bodyFixture !== undefined) {
    errors.push(`${label} "request" cannot set both "body" and "bodyFixture"`);
    return undefined;
  }
  return {
    path: requestPath,
    ...(method !== undefined && { method }),
    ...(parsedHeaders.value !== undefined && { headers: parsedHeaders.value }),
    ...(body !== undefined && { body }),
    ...(bodyFixture !== undefined && { bodyFixture }),
  };
}

function readMode(
  value: unknown,
  errors: string[],
): Optional<Mode> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isMode(value)) {
    return { value };
  }
  errors.push(`"mode" must be one of: ${MODES.join(', ')}`);
  return undefined;
}

/** Read acceptance.json and check that it holds a JSON object. */
async function readSpec(kataDirectory: string): Promise<SpecRead> {
  const raw = await readFileOrUndefined(
    path.join(kataDirectory, 'acceptance.json'),
  );
  if (raw === undefined) {
    return { errors: ['missing acceptance.json'], spec: undefined };
  }
  const parsed = parseJsonSafely(raw);
  if (parsed.error !== undefined) {
    return {
      errors: [`acceptance.json is not valid JSON: ${parsed.error}`],
      spec: undefined,
    };
  }
  if (!isRecord(parsed.value)) {
    return {
      errors: ['acceptance.json must be a JSON object'],
      spec: undefined,
    };
  }
  return { errors: [], spec: parsed.value };
}

/** Parse the keys of one run: how the solution is invoked and what it must do. */
function readStep(
  value: Readonly<Record<string, unknown>>,
  label: string,
  errors: string[],
): Step | undefined {
  const { args, exit, expect, input } = value;
  if (!isOptionalString(input) || !isOptionalString(expect)) {
    errors.push(`${label} "input" and "expect" must be strings`);
    return undefined;
  }
  if (args !== undefined && !isStringArray(args)) {
    errors.push(`${label} "args" must be an array of strings`);
    return undefined;
  }
  if (exit !== undefined && !isExit(exit)) {
    errors.push(`${label} "exit" must be a number or "nonzero"`);
    return undefined;
  }
  const environment = readEnvironment(value['env'], `${label} "env"`, errors);
  const compare = readCompare(value['compare'], `${label} "compare"`, errors);
  const stdoutContains = readTexts(
    value['stdoutContains'],
    `${label} "stdoutContains"`,
    errors,
  );
  const stderr = readTexts(value['stderr'], `${label} "stderr"`, errors);
  const timeoutMs = readTimeout(
    value['timeoutMs'],
    `${label} "timeoutMs"`,
    errors,
  );
  const expectTree = readTreeSource(
    value['expectTree'],
    `${label} "expectTree"`,
    errors,
  );
  const ignore = readIgnore(value['ignore'], `${label} "ignore"`, errors);
  if (
    environment === undefined ||
    compare === undefined ||
    stdoutContains === undefined ||
    stderr === undefined ||
    timeoutMs === undefined ||
    expectTree === undefined ||
    ignore === undefined
  ) {
    return undefined;
  }
  if (expect === undefined && compare.value !== undefined) {
    errors.push(`${label} "compare" needs an "expect" fixture`);
    return undefined;
  }
  if (ignore.value !== undefined && expectTree.value === undefined) {
    errors.push(`${label} "ignore" needs an "expectTree"`);
    return undefined;
  }
  return {
    ...(input !== undefined && { input }),
    ...(args !== undefined && { args }),
    ...(environment.value !== undefined && { env: environment.value }),
    ...(expect !== undefined && { expect }),
    ...(compare.value !== undefined && { compare: compare.value }),
    ...(stdoutContains.value !== undefined && {
      stdoutContains: stdoutContains.value,
    }),
    ...(exit !== undefined && { exit }),
    ...(stderr.value !== undefined && { stderr: stderr.value }),
    ...(timeoutMs.value !== undefined && { timeoutMs: timeoutMs.value }),
    ...(expectTree.value !== undefined && { expectTree: expectTree.value }),
    ...(ignore.value !== undefined && { ignore: ignore.value }),
  };
}

function readSteps(
  value: unknown,
  label: string,
  errors: string[],
): readonly Step[] | undefined {
  if (!isUnknownArray(value) || value.length === 0) {
    errors.push(`${label} "steps" must be a non-empty array`);
    return undefined;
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
    if (step !== undefined) {
      steps.push(step);
    }
  }
  return steps.length === value.length ? steps : undefined;
}

/** Parse optional required text: one non-empty string or a list of them. */
function readTexts(
  value: unknown,
  what: string,
  errors: string[],
): Optional<readonly string[]> | undefined {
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
  return undefined;
}

/** Parse an optional time limit: whole milliseconds, 1 to MAX_TIMEOUT_MS. */
function readTimeout(
  value: unknown,
  what: string,
  errors: string[],
): Optional<number> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_TIMEOUT_MS
  ) {
    return { value };
  }
  errors.push(
    `${what} must be a whole number of milliseconds from 1 to ${String(MAX_TIMEOUT_MS)}`,
  );
  return undefined;
}

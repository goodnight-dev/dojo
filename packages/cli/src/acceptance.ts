import { isRecord } from '@goodnight-dev/utils/predicate';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

import { errorMessage } from './error-message.ts';
import type { ErrorList } from './fields.ts';
import { isComplete, isMember, withoutUndefined } from './fields.ts';
import type { Kind } from './kata.ts';
import { allInSequence } from './sequence.ts';
import type { TreeSource } from './tree.ts';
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
// eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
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

const ENV_NAME = /^[A-Z_a-z]\w*$/v;

/** The keys an object may have, and what an error calls the object. */
interface AllowedKeys {
  readonly allowed: readonly string[];
  readonly what: string;
}

/** The bodies a request sends or an expectation compares: at most one. */
interface Bodies {
  readonly body?: string;
  readonly bodyFixture?: string;
}

/** Which part of a case a body is in, and the case's label for errors. */
interface BodiesPlace {
  readonly label: string;
  readonly part: 'expect' | 'request';
}

/** A case's name, its label for messages, and its keys. */
interface CaseHead {
  readonly label: string;
  readonly name: string;
  readonly record: Readonly<Record<string, unknown>>;
}

/** Where a case is in the list, and the keys it may have. */
interface CaseSlot {
  readonly index: number;
  readonly keys: readonly string[];
}

/** How an expected body is to be compared, and the case's label for errors. */
interface Comparison {
  readonly compare: Compare | undefined;
  readonly label: string;
}

/** What an error calls an `env`, and the names it may not set. */
interface EnvironmentPlace {
  readonly reserved?: readonly string[];
  readonly what: string;
}

/**
 * Where a spec's fixtures are: the kata's directory, and the tree a case
 * starts from unless it gives its own.
 */
interface FixturePlace {
  readonly kataDirectory: string;
  readonly specTree: TreeSource | undefined;
}

/**
 * The case that names a fixture, the directory of the kata it belongs to, and
 * whether it is compared as JSON.
 */
interface FixtureUse {
  readonly caseName: string;
  readonly isJson: boolean;
  readonly kataDirectory: string;
}

/** An optional field's parsed value; a parser returns undefined if invalid. */
interface Optional<T> {
  readonly value: T | undefined;
}

/** How a step runs the solution, and the exit status it expects. */
interface Run {
  readonly args?: readonly string[];
  readonly exit?: 'nonzero' | number;
  readonly expect?: string;
  readonly input?: string;
}

interface SpecRead {
  readonly errors: readonly string[];
  readonly spec: Readonly<Record<string, unknown>> | undefined;
}

/** The tree a case or step expects to leave, and the paths it ignores. */
interface TreeExpectation {
  readonly expectTree: Optional<TreeSource>;
  readonly ignore: Optional<readonly string[]>;
}

/**
 * Parse a stdio kata's acceptance.json. Returns the parsed spec (undefined when
 * its structure is invalid) alongside any error messages, including cases
 * whose referenced fixtures are missing.
 */
export async function loadAcceptance(
  kataDirectory: string,
): Promise<AcceptanceResult> {
  const { errors: readErrors, spec } = await readSpec(kataDirectory);
  if (spec === undefined) {
    return { acceptance: undefined, errors: readErrors };
  }
  const errors = [...readErrors];

  const hasOnlyKnownKeys = hasOnlyKeys(
    spec,
    { allowed: SPEC_KEYS, what: 'acceptance.json' },
    errors,
  );
  const mode = readMode(spec['mode'], errors);
  const environment = readEnvironment(spec['env'], { what: '"env"' }, errors);
  const tree = readTreeSource(spec['tree'], '"tree"', errors);
  const cases = readCases(spec['cases'], errors);
  const isMissingMode = isModeMissing(mode, cases, errors);
  await checkCaseFixtures(
    cases ?? [],
    { kataDirectory, specTree: tree?.value },
    errors,
  );

  const fields = { cases, environment, mode, tree };
  const acceptance =
    hasOnlyKnownKeys && !isMissingMode && isComplete(fields)
      ? withoutUndefined({
          cases: fields.cases,
          env: fields.environment.value,
          mode: fields.mode.value,
          tree: fields.tree.value,
        })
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
    const http = await loadHttpAcceptance(kataDirectory);
    return {
      acceptance:
        http.acceptance === undefined
          ? undefined
          : { kind, spec: http.acceptance },
      errors: http.errors,
    };
  }
  const stdio = await loadAcceptance(kataDirectory);
  return {
    acceptance:
      stdio.acceptance === undefined
        ? undefined
        : { kind: 'stdio', spec: stdio.acceptance },
    errors: stdio.errors,
  };
}

/**
 * Parse an `http` kata's acceptance.json: a list of request/response cases,
 * the server's environment, and an optional readiness timeout. Returns the
 * parsed spec (undefined when its structure is invalid) alongside any error
 * messages, including cases whose referenced body fixtures are missing.
 */
export async function loadHttpAcceptance(
  kataDirectory: string,
): Promise<HttpAcceptanceResult> {
  const { errors: readErrors, spec } = await readSpec(kataDirectory);
  if (spec === undefined) {
    return { acceptance: undefined, errors: readErrors };
  }
  const errors = [...readErrors];

  const hasOnlyKnownKeys = hasOnlyKeys(
    spec,
    { allowed: HTTP_SPEC_KEYS, what: 'acceptance.json' },
    errors,
  );
  const readyTimeoutMs = readReadyTimeout(spec['readyTimeoutMs'], errors);
  const environment = readEnvironment(
    spec['env'],
    { reserved: HTTP_RESERVED_ENV, what: '"env"' },
    errors,
  );
  const tree = readTreeSource(spec['tree'], '"tree"', errors);
  const cases = readHttpCases(spec['cases'], errors);
  await checkHttpFixtures(
    cases ?? [],
    { kataDirectory, specTree: tree?.value },
    errors,
  );

  const fields = { cases, environment, tree };
  const acceptance =
    hasOnlyKnownKeys && isComplete(fields)
      ? withoutUndefined({
          cases: fields.cases,
          env: fields.environment.value,
          readyTimeoutMs,
          tree: fields.tree.value,
        })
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
  cases: readonly AcceptanceCase[],
  { kataDirectory, specTree }: FixturePlace,
  errors: ErrorList,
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
          step.input,
          { caseName: entry.name, isJson: false, kataDirectory },
          errors,
        );
      }
      if (step.expect !== undefined) {
        const isJson = step.compare === 'json';
        await checkFixture(
          step.expect,
          { caseName: entry.name, isJson, kataDirectory },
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
  file: string,
  { caseName, isJson, kataDirectory }: FixtureUse,
  errors: ErrorList,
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

/** Check that the fixture trees and body fixtures of an `http` spec exist. */
async function checkHttpFixtures(
  cases: readonly HttpCase[],
  { kataDirectory, specTree }: FixturePlace,
  errors: ErrorList,
): Promise<void> {
  const trees = new Set<string>();
  const sources = [specTree, ...cases.map((testCase) => caseTree(testCase))];
  for (const source of sources) {
    if (source !== undefined && 'fixture' in source) {
      trees.add(source.fixture);
    }
  }
  await checkTrees(kataDirectory, trees, errors);
  await allInSequence(cases, async (entry) => {
    const { expect, request } = entry;
    if (request.bodyFixture !== undefined) {
      await checkFixture(
        request.bodyFixture,
        { caseName: entry.name, isJson: false, kataDirectory },
        errors,
      );
    }
    if (expect.bodyFixture === undefined) {
      return;
    }
    const isJson = expect.compare === 'json';
    await checkFixture(
      expect.bodyFixture,
      { caseName: entry.name, isJson, kataDirectory },
      errors,
    );
  });
}

async function checkTrees(
  kataDirectory: string,
  trees: Readonly<ReadonlySet<string>>,
  errors: ErrorList,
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
  { allowed, what }: AllowedKeys,
  errors: ErrorList,
): boolean {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  for (const key of unknown) {
    errors.push(`${what} has an unknown key "${key}"`);
  }
  return unknown.length === 0;
}

/** An "ignore" list needs an "expectTree" to apply to; report one without. */
function hasTreeForIgnore(
  { expectTree, ignore }: TreeExpectation,
  label: string,
  errors: ErrorList,
): boolean {
  if (ignore.value !== undefined && expectTree.value === undefined) {
    errors.push(`${label} "ignore" needs an "expectTree"`);
    return false;
  }
  return true;
}

/**
 * Whether an expected body can be compared as asked: a comparison needs a
 * body to compare, and a JSON comparison an inline body that parses.
 */
function isComparable(
  bodies: Bodies,
  { compare, label }: Comparison,
  errors: ErrorList,
): boolean {
  if (compare === undefined) {
    return true;
  }
  if (bodies.body === undefined && bodies.bodyFixture === undefined) {
    errors.push(`${label} "expect.compare" needs a "body" or a "bodyFixture"`);
    return false;
  }
  if (compare !== 'json' || bodies.body === undefined) {
    return true;
  }
  const parsed = parseJsonSafely(bodies.body);
  if (parsed.error !== undefined) {
    errors.push(`${label} "expect.body" is not valid JSON: ${parsed.error}`);
    return false;
  }
  return true;
}

function isExit(value: unknown): value is 'nonzero' | number {
  return typeof value === 'number' || value === 'nonzero';
}

/**
 * A mode says how a case's input reaches the solution, so only a spec with an
 * input needs one; report it missing.
 */
function isModeMissing(
  mode: Optional<Mode> | undefined,
  cases: readonly AcceptanceCase[] | undefined,
  errors: ErrorList,
): boolean {
  const isMissing =
    mode !== undefined &&
    mode.value === undefined &&
    (cases ?? []).some((testCase) => hasInput(testCase));
  if (isMissing) {
    errors.push(
      `a case has an "input", so "mode" must be one of: ${MODES.join(', ')}`,
    );
  }
  return isMissing;
}

function isOptionalInteger(value: unknown): value is number | undefined {
  return (
    value === undefined ||
    (typeof value === 'number' && Number.isSafeInteger(value))
  );
}

function isOptionalNonEmptyString(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value !== '');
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
      error: errorMessage(error),
      value: undefined,
    };
  }
}

/** Read the body and body fixture of a request or an expectation. */
function readBodies(
  record: Readonly<Record<string, unknown>>,
  { label, part }: BodiesPlace,
  errors: ErrorList,
): Bodies | undefined {
  const { body, bodyFixture } = record;
  if (!isOptionalString(body) || !isOptionalString(bodyFixture)) {
    errors.push(
      `${label} "${part}.body" and "${part}.bodyFixture" must be strings`,
    );
    return undefined;
  }
  if (body !== undefined && bodyFixture !== undefined) {
    errors.push(`${label} "${part}" cannot set both "body" and "bodyFixture"`);
    return undefined;
  }
  return withoutUndefined({ body, bodyFixture });
}

function readCase(
  value: unknown,
  index: number,
  errors: ErrorList,
): AcceptanceCase | undefined {
  const head = readCaseHead(value, { index, keys: CASE_KEYS }, errors);
  if (head === undefined) {
    return undefined;
  }
  const { label, name, record } = head;
  const tree = readTreeSource(record['tree'], `${label} "tree"`, errors);
  if (record['steps'] !== undefined) {
    return readStepsCase(head, tree, errors);
  }
  const run = readStep(record, label, errors);
  return tree === undefined || run === undefined
    ? undefined
    : { name, ...withoutUndefined({ tree: tree.value }), ...run };
}

/** Check that a case is an object with a name and only the keys it may have. */
function readCaseHead(
  value: unknown,
  { index, keys }: CaseSlot,
  errors: ErrorList,
): CaseHead | undefined {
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
  return hasOnlyKeys(value, { allowed: keys, what: label }, errors)
    ? { label, name, record: value }
    : undefined;
}

function readCases(
  value: unknown,
  errors: ErrorList,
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
  errors: ErrorList,
): Optional<Compare> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isMember(COMPARES, value)) {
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
  { reserved = [], what }: EnvironmentPlace,
  errors: ErrorList,
): Optional<EnvironmentChanges> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (!isRecord(value)) {
    errors.push(`${what} must be an object`);
    return undefined;
  }
  const environment: Record<string, EnvironmentChanges[string]> = {};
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
  errors: ErrorList,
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
  errors: ErrorList,
): HttpCase | undefined {
  const head = readCaseHead(value, { index, keys: HTTP_CASE_KEYS }, errors);
  if (head === undefined) {
    return undefined;
  }
  const { label, name, record } = head;
  const request = readHttpRequest(record['request'], label, errors);
  const expected = readHttpExpect(record['expect'], label, errors);
  const timeoutMs = readTimeout(
    record['timeoutMs'],
    `${label} "timeoutMs"`,
    errors,
  );
  const expectTree = readTreeSource(
    record['expectTree'],
    `${label} "expectTree"`,
    errors,
  );
  const ignore = readIgnore(record['ignore'], `${label} "ignore"`, errors);
  const fields = { expected, expectTree, ignore, request, timeoutMs };
  if (!isComplete(fields) || !hasTreeForIgnore(fields, label, errors)) {
    return undefined;
  }
  return {
    expect: fields.expected,
    name,
    request: fields.request,
    ...withoutUndefined({
      expectTree: fields.expectTree.value,
      ignore: fields.ignore.value,
      timeoutMs: fields.timeoutMs.value,
    }),
  };
}

function readHttpCases(
  value: unknown,
  errors: ErrorList,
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
  errors: ErrorList,
): HttpExpect | undefined {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "expect"`);
    return undefined;
  }
  if (
    !hasOnlyKeys(
      value,
      { allowed: HTTP_EXPECT_KEYS, what: `${label} "expect"` },
      errors,
    )
  ) {
    return undefined;
  }
  const { status } = value;
  if (!isOptionalInteger(status)) {
    errors.push(`${label} "expect.status" must be an integer`);
    return undefined;
  }
  const headers = readHeaders(
    value['headers'],
    `${label} "expect.headers"`,
    errors,
  );
  if (headers === undefined) {
    return undefined;
  }
  const bodies = readBodies(value, { label, part: 'expect' }, errors);
  if (bodies === undefined) {
    return undefined;
  }
  const compare = readCompare(
    value['compare'],
    `${label} "expect.compare"`,
    errors,
  );
  if (
    compare === undefined ||
    !isComparable(bodies, { compare: compare.value, label }, errors)
  ) {
    return undefined;
  }
  return withoutUndefined({
    ...bodies,
    compare: compare.value,
    headers: headers.value,
    status,
  });
}

function readHttpRequest(
  value: unknown,
  label: string,
  errors: ErrorList,
): HttpRequest | undefined {
  if (!isRecord(value)) {
    errors.push(`${label} must have an object "request"`);
    return undefined;
  }
  if (
    !hasOnlyKeys(
      value,
      { allowed: HTTP_REQUEST_KEYS, what: `${label} "request"` },
      errors,
    )
  ) {
    return undefined;
  }
  const { method, path: requestPath } = value;
  if (typeof requestPath !== 'string' || !requestPath.startsWith('/')) {
    errors.push(`${label} "request.path" must be a string starting with "/"`);
    return undefined;
  }
  if (!isOptionalNonEmptyString(method)) {
    errors.push(`${label} "request.method" must be a non-empty string`);
    return undefined;
  }
  const headers = readHeaders(
    value['headers'],
    `${label} "request.headers"`,
    errors,
  );
  if (headers === undefined) {
    return undefined;
  }
  const bodies = readBodies(value, { label, part: 'request' }, errors);
  if (bodies === undefined) {
    return undefined;
  }
  return {
    path: requestPath,
    ...withoutUndefined({ ...bodies, headers: headers.value, method }),
  };
}

function readMode(
  value: unknown,
  errors: ErrorList,
): Optional<Mode> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && isMember(MODES, value)) {
    return { value };
  }
  errors.push(`"mode" must be one of: ${MODES.join(', ')}`);
  return undefined;
}

/** Parse the optional "readyTimeoutMs"; anything but a positive number errs. */
function readReadyTimeout(
  value: unknown,
  errors: ErrorList,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'number' && value > 0) {
    return value;
  }
  errors.push('"readyTimeoutMs" must be a positive number');
  return undefined;
}

/** Read how a step runs the solution: its input, arguments, and exit. */
function readRun(
  value: Readonly<Record<string, unknown>>,
  label: string,
  errors: ErrorList,
): Run | undefined {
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
  return withoutUndefined({ args, exit, expect, input });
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
  errors: ErrorList,
): Step | undefined {
  const run = readRun(value, label, errors);
  if (run === undefined) {
    return undefined;
  }
  const environment = readEnvironment(
    value['env'],
    { what: `${label} "env"` },
    errors,
  );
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
  const fields = {
    compare,
    environment,
    expectTree,
    ignore,
    stderr,
    stdoutContains,
    timeoutMs,
  };
  if (!isComplete(fields)) {
    return undefined;
  }
  if (run.expect === undefined && fields.compare.value !== undefined) {
    errors.push(`${label} "compare" needs an "expect" fixture`);
    return undefined;
  }
  if (!hasTreeForIgnore(fields, label, errors)) {
    return undefined;
  }
  return withoutUndefined({
    ...run,
    compare: fields.compare.value,
    env: fields.environment.value,
    expectTree: fields.expectTree.value,
    ignore: fields.ignore.value,
    stderr: fields.stderr.value,
    stdoutContains: fields.stdoutContains.value,
    timeoutMs: fields.timeoutMs.value,
  });
}

function readSteps(
  value: unknown,
  label: string,
  errors: ErrorList,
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
    if (!hasOnlyKeys(raw, { allowed: STEP_KEYS, what: stepLabel }, errors)) {
      continue;
    }
    const step = readStep(raw, stepLabel, errors);
    if (step !== undefined) {
      steps.push(step);
    }
  }
  return steps.length === value.length ? steps : undefined;
}

/** Read a case that runs as a list of steps, sharing one directory. */
function readStepsCase(
  { label, name, record }: CaseHead,
  tree: Optional<TreeSource> | undefined,
  errors: ErrorList,
): AcceptanceCase | undefined {
  const stray = Object.keys(record).filter((key) => !STEPS_CASE_KEYS.has(key));
  for (const key of stray) {
    errors.push(`${label} has "steps", so "${key}" belongs in a step`);
  }
  const environment = readEnvironment(
    record['env'],
    { what: `${label} "env"` },
    errors,
  );
  const steps = readSteps(record['steps'], label, errors);
  const fields = { environment, steps, tree };
  if (!isComplete(fields) || stray.length > 0) {
    return undefined;
  }
  return {
    name,
    steps: fields.steps,
    ...withoutUndefined({
      env: fields.environment.value,
      tree: fields.tree.value,
    }),
  };
}

/** Parse optional required text: one non-empty string or a list of them. */
function readTexts(
  value: unknown,
  what: string,
  errors: ErrorList,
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
  errors: ErrorList,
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

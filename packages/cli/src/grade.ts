import { accessSync, constants, statSync } from 'node:fs';
import { copyFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { Acceptance, AcceptanceCase, Mode, Step } from './acceptance.ts';
import type { Language } from './kata.ts';
import type { RunOutcome } from './process.ts';
import type { TreeSource } from './tree.ts';

import { compareOutput } from './compare.ts';
import { attemptEnv, gradingEnv, withEnv } from './env.ts';
import { runProcess } from './process.ts';
import { compareTree, loadTree, materializeTree, removeTree } from './tree.ts';

/** A stdio case's time limit unless it sets its own `timeoutMs`. */
const DEFAULT_TIMEOUT_MS = 10_000;
/** How much captured output a failure shows. */
const EXCERPT_CHARS = 200;

interface Runner {
  readonly command: string;
  readonly file: string;
}

/** The interpreter and entrypoint used to run each language's attempt. */
export const RUNNERS: Record<Language, Runner> = {
  perl: { command: 'perl', file: 'solution.pl' },
  python: { command: 'python', file: 'solution.py' },
  typescript: { command: 'node', file: 'solution.ts' },
};

/** Interpreter names to try when a runner's primary command is absent. */
const FALLBACKS: Record<string, string> = { python: 'python3' };

export interface AttemptReport {
  readonly cases: readonly CaseResult[];
  readonly language: Language;
}

export interface CaseResult {
  readonly detail?: string;
  readonly name: string;
  readonly status: CaseStatus;
}

export type CaseStatus = 'fail' | 'pass';

/** What every case of one attempt shares. */
interface CaseContext {
  readonly command: string;
  readonly env: NodeJS.ProcessEnv;
  readonly fixturesDir: string;
  readonly mode: Mode | undefined;
  readonly solutionPath: string;
  readonly timeoutMs: number;
}

interface Invocation {
  readonly args: readonly string[] | undefined;
  readonly inputPath: string | undefined;
  readonly mode: Mode | undefined;
}

/**
 * Remove the directory a case ran in. If it cannot be removed, the case fails
 * with the reason, naming the directory left behind, and grading goes on.
 */
export async function cleanUpCase(
  result: CaseResult,
  dir: string,
): Promise<CaseResult> {
  try {
    await removeTree(dir);
    return result;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const problem = `could not remove ${dir}: ${reason}`;
    return {
      detail:
        result.detail === undefined ? problem : `${result.detail}\n${problem}`,
      name: result.name,
      status: 'fail',
    };
  }
}

/**
 * Decide a case's result from the process outcome and its expectations: the
 * exit status, then standard output (against `expected`, and for any text it
 * must contain), then standard error.
 */
export function evaluate(
  testCase: AcceptanceCase,
  expected: Buffer | undefined,
  outcome: RunOutcome,
  timeoutMs?: number,
): CaseResult {
  const { name } = testCase;
  if (outcome.spawnError !== undefined) {
    return {
      detail: `could not run: ${outcome.spawnError}`,
      name,
      status: 'fail',
    };
  }
  if (outcome.timedOut) {
    const detail =
      timeoutMs === undefined
        ? 'timed out'
        : `timed out after ${String(timeoutMs)}ms`;
    return { detail, name, status: 'fail' };
  }
  if (!exitMatches(testCase.exit, outcome.code)) {
    return {
      detail: `${describeExit(testCase.exit, outcome.code)}${stderrTail(
        outcome.stderr,
      )}`,
      name,
      status: 'fail',
    };
  }
  if (expected !== undefined) {
    const mismatch = compareOutput(expected, outcome.stdout, testCase.compare);
    if (mismatch !== null) {
      return { detail: mismatch, name, status: 'fail' };
    }
  }
  const missingOut = firstMissing(testCase.stdoutContains, outcome.stdout);
  if (missingOut !== undefined) {
    return {
      detail: `stdout did not contain ${JSON.stringify(missingOut)}${excerpt(
        outcome.stdout,
        'head',
      )}`,
      name,
      status: 'fail',
    };
  }
  const missingErr = firstMissing(testCase.stderr, outcome.stderr);
  if (missingErr !== undefined) {
    return {
      detail: `stderr did not contain ${JSON.stringify(missingErr)}${stderrTail(
        outcome.stderr,
      )}`,
      name,
      status: 'fail',
    };
  }
  return { name, status: 'pass' };
}

/**
 * Grade every case of one attempt directory against the acceptance spec. Each
 * case runs in a new directory holding its tree, if it has one, and in the
 * grading environment (see `gradingEnv`), changed by the spec's `env`, the
 * case's, and a step's, in that order. A run's limit is its own `timeoutMs`
 * or the default.
 */
export async function gradeAttempt(
  language: Language,
  solutionDir: string,
  fixturesDir: string,
  acceptance: Acceptance,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  env?: NodeJS.ProcessEnv,
): Promise<AttemptReport> {
  const { command, file } = runnerCommand(language, env);
  const context: CaseContext = {
    command,
    env: withEnv(
      attemptEnv(language, solutionDir, gradingEnv(env)),
      acceptance.env,
    ),
    fixturesDir,
    mode: acceptance.mode,
    solutionPath: join(solutionDir, file),
    timeoutMs,
  };
  const cases: CaseResult[] = [];
  for (const testCase of acceptance.cases) {
    cases.push(
      await gradeCase(testCase, testCase.tree ?? acceptance.tree, context),
    );
  }
  return { cases, language };
}

/**
 * Pick the interpreter to spawn. Prefer the runner's primary command, but when
 * it is absent from PATH fall back to a known alternative (e.g. a machine that
 * ships `python3` but no bare `python`). When neither resolves, return the
 * primary name so the failure still reports the tool the user expects.
 */
export function resolveCommand(
  command: string,
  onPath: (name: string) => boolean = isOnPath,
): string {
  if (onPath(command)) {
    return command;
  }
  const fallback = FALLBACKS[command];
  if (fallback !== undefined && onPath(fallback)) {
    return fallback;
  }
  return command;
}

/**
 * Resolve the interpreter command and entrypoint file for a language against
 * the given environment's PATH. The interpreter comes back as an absolute path
 * when it is found, so a case that changes PATH for the solution cannot hide
 * it. Shared by the stdio and http graders.
 */
export function runnerCommand(
  language: Language,
  env?: NodeJS.ProcessEnv,
): { readonly command: string; readonly file: string } {
  const runner = RUNNERS[language];
  const pathValue = env?.PATH ?? process.env.PATH ?? '';
  const command = resolveCommand(
    runner.command,
    (name) => findOnPath(name, pathValue) !== null,
  );
  return {
    command: findOnPath(command, pathValue) ?? command,
    file: runner.file,
  };
}

/** The end of a process's standard error, indented under a failure. */
export function stderrTail(stderr: Buffer): string {
  return excerpt(stderr, 'tail');
}

function describeExit(
  expected: 'nonzero' | number | undefined,
  code: null | number,
): string {
  const want =
    expected === 'nonzero'
      ? 'a non-zero exit'
      : `exit ${String(expected ?? 0)}`;
  return `expected ${want}, got ${String(code)}`;
}

/** An indented excerpt of captured output: its start or its end. */
function excerpt(output: Buffer, end: 'head' | 'tail'): string {
  const text = output.toString('utf8').trim();
  if (text === '') {
    return '';
  }
  let shown = text;
  if (text.length > EXCERPT_CHARS) {
    shown =
      end === 'head'
        ? `${text.slice(0, EXCERPT_CHARS)}…`
        : `…${text.slice(-EXCERPT_CHARS)}`;
  }
  return `\n    ${shown.split('\n').join('\n    ')}`;
}

/** Whether the exit code matches the case's expectation (0 unless stated). */
function exitMatches(
  expected: 'nonzero' | number | undefined,
  code: null | number,
): boolean {
  if (expected === 'nonzero') {
    return code !== 0;
  }
  return code === (expected ?? 0);
}

/** The first executable file by this name on the given PATH, or null. */
function findOnPath(command: string, pathValue: string): null | string {
  for (const dir of pathValue.split(delimiter)) {
    if (dir === '') {
      continue;
    }
    const candidate = join(dir, command);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** The first of `texts` that `output` does not contain, if any. */
function firstMissing(
  texts: readonly string[] | undefined,
  output: Buffer,
): string | undefined {
  if (texts === undefined) {
    return undefined;
  }
  const text = output.toString('utf8');
  return texts.find((wanted) => !text.includes(wanted));
}

/** Run one case in a new directory, then remove the directory. */
async function gradeCase(
  testCase: AcceptanceCase,
  tree: TreeSource | undefined,
  context: CaseContext,
): Promise<CaseResult> {
  const cwd = await mkdtemp(join(tmpdir(), 'dojo-grade-'));
  let result: CaseResult;
  try {
    result = await runCase(testCase, tree, cwd, context);
  } catch (error) {
    await removeTree(cwd).catch(() => undefined);
    throw error;
  }
  return cleanUpCase(result, cwd);
}

function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether an executable by this name is on the ambient PATH. */
function isOnPath(command: string): boolean {
  return findOnPath(command, process.env.PATH ?? '') !== null;
}

/**
 * Copy a case's tree into `cwd`, then run the case once or run each of its
 * steps, stopping at the first that fails.
 */
async function runCase(
  testCase: AcceptanceCase,
  tree: TreeSource | undefined,
  cwd: string,
  context: CaseContext,
): Promise<CaseResult> {
  const { name } = testCase;
  if (tree !== undefined) {
    await materializeTree(await loadTree(context.fixturesDir, tree), cwd);
  }
  if (testCase.steps === undefined) {
    return runStep(name, testCase, cwd, context.env, context);
  }
  const caseEnv = withEnv(context.env, testCase.env);
  for (const [index, step] of testCase.steps.entries()) {
    const result = await runStep(name, step, cwd, caseEnv, context);
    if (result.status === 'fail') {
      const detail = result.detail ?? 'failed';
      return {
        detail: `step ${String(index + 1)}: ${detail}`,
        name,
        status: 'fail',
      };
    }
  }
  return { name, status: 'pass' };
}

/**
 * Run the solution once in `cwd`. Its input reaches it as the mode says: as
 * the last argument, piped to standard input, or copied to `input.txt`.
 */
async function runInvocation(
  command: string,
  solutionPath: string,
  invocation: Invocation,
  cwd: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<RunOutcome> {
  const { args: explicitArgs, inputPath, mode } = invocation;
  const args: string[] = [solutionPath];
  if (explicitArgs !== undefined) {
    args.push(...explicitArgs);
  } else if (mode === 'arg' && inputPath !== undefined) {
    args.push(inputPath);
  }
  let input: Buffer | undefined;
  if (inputPath !== undefined) {
    if (mode === 'fixed') {
      await copyFile(inputPath, join(cwd, 'input.txt'));
    } else if (mode === 'stdin') {
      input = await readFile(inputPath);
    }
  }
  return runProcess(command, args, { cwd, env, input, timeoutMs });
}

/** Run the solution once in `cwd`, then check the run and the tree it left. */
async function runStep(
  name: string,
  step: Step,
  cwd: string,
  env: NodeJS.ProcessEnv,
  context: CaseContext,
): Promise<CaseResult> {
  const { fixturesDir } = context;
  const expected =
    step.expect !== undefined
      ? await readFile(join(fixturesDir, step.expect))
      : undefined;
  const inputPath =
    step.input !== undefined ? join(fixturesDir, step.input) : undefined;
  const limit = step.timeoutMs ?? context.timeoutMs;
  const outcome = await runInvocation(
    context.command,
    context.solutionPath,
    { args: step.args, inputPath, mode: context.mode },
    cwd,
    limit,
    withEnv(env, step.env),
  );
  const result = evaluate({ ...step, name }, expected, outcome, limit);
  if (result.status === 'fail' || step.expectTree === undefined) {
    return result;
  }
  const mismatch = await compareTree(
    cwd,
    await loadTree(fixturesDir, step.expectTree),
    step.ignore,
  );
  return mismatch === null
    ? result
    : { detail: mismatch, name, status: 'fail' };
}

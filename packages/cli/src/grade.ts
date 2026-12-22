import { accessSync, constants, statSync } from 'node:fs';
import { copyFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Acceptance, AcceptanceCase, Mode, Step } from './acceptance.ts';
import { compareOutput } from './compare.ts';
import {
  attemptEnvironment,
  gradingEnvironment,
  withEnvironment,
} from './environment.ts';
import { errorMessage } from './error-message.ts';
import type { Language } from './kata.ts';
import type { RunOutcome } from './process.ts';
import { runProcess } from './process.ts';
import { allInSequence, inSequence } from './sequence.ts';
import type { TreeSource } from './tree.ts';
import {
  compareTree,
  loadTree,
  materializeTree,
  removeTree,
  removeTreeQuietly,
} from './tree.ts';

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

/** One attempt to grade: its language, its directory, and the kata's fixtures. */
export interface Attempt {
  readonly directory: string;
  readonly fixturesDirectory: string;
  readonly language: Language;
}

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

/** The bytes a case's standard output must match, if any, and its run's limit. */
// eslint-disable-next-line functional/type-declaration-immutability -- `expected` is a Buffer, which has no read-only form.
export interface EvaluateOptions {
  readonly expected?: Buffer | undefined;
  readonly timeoutMs?: number | undefined;
}

/** The environment a grade starts from, and the default limit for a run. */
export interface GradeOptions {
  readonly environment?: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly timeoutMs?: number;
}

/** What every case of one attempt shares. */
interface CaseContext {
  readonly command: string;
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly fixturesDirectory: string;
  readonly mode: Mode | undefined;
  readonly solutionPath: string;
  readonly timeoutMs: number;
}

/**
 * One run of the solution: the command and the file it runs, the arguments or
 * input it gets, and the directory, environment, and time limit it runs with.
 */
interface Invocation {
  readonly args: readonly string[] | undefined;
  readonly command: string;
  readonly cwd: string;
  readonly environment: Readonly<NodeJS.ProcessEnv>;
  readonly inputPath: string | undefined;
  readonly mode: Mode | undefined;
  readonly solutionPath: string;
  readonly timeoutMs: number;
}

/**
 * What every step of one case shares: the attempt's context, with the case's
 * environment, and the case's name and directory.
 */
interface StepContext extends CaseContext {
  readonly cwd: string;
  readonly name: string;
}

/**
 * Remove the directory a case ran in. If it cannot be removed, the case fails
 * with the reason, naming the directory left behind, and grading goes on.
 */
export async function cleanUpCase(
  result: CaseResult,
  directory: string,
): Promise<CaseResult> {
  try {
    await removeTree(directory);
    return result;
  } catch (error) {
    const problem = `could not remove ${directory}: ${errorMessage(error)}`;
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
  outcome: RunOutcome,
  { expected, timeoutMs }: EvaluateOptions = {},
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
  if (!doesExitMatch(testCase.exit, outcome.code)) {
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
    if (mismatch !== undefined) {
      return { detail: mismatch, name, status: 'fail' };
    }
  }
  const missingStdout = firstMissing(testCase.stdoutContains, outcome.stdout);
  if (missingStdout !== undefined) {
    return {
      detail: `stdout did not contain ${JSON.stringify(missingStdout)}${excerpt(
        outcome.stdout,
        'head',
      )}`,
      name,
      status: 'fail',
    };
  }
  const missingStderr = firstMissing(testCase.stderr, outcome.stderr);
  if (missingStderr !== undefined) {
    return {
      detail: `stderr did not contain ${JSON.stringify(missingStderr)}${stderrTail(
        outcome.stderr,
      )}`,
      name,
      status: 'fail',
    };
  }
  return { name, status: 'pass' };
}

/**
 * Grade every case of one attempt against the acceptance spec. Each case runs
 * in a new directory holding its tree, if it has one, and in the grading
 * environment (see `gradingEnvironment`), changed by the spec's `env`, the
 * case's, and a step's, in that order. A run's limit is its own `timeoutMs` or
 * the default.
 */
export async function gradeAttempt(
  attempt: Attempt,
  acceptance: Acceptance,
  { environment, timeoutMs = DEFAULT_TIMEOUT_MS }: GradeOptions = {},
): Promise<AttemptReport> {
  const { directory, fixturesDirectory, language } = attempt;
  const { command, file } = runnerCommand(language, environment);
  const context: CaseContext = {
    command,
    env: withEnvironment(
      attemptEnvironment(language, directory, gradingEnvironment(environment)),
      acceptance.env,
    ),
    fixturesDirectory,
    mode: acceptance.mode,
    solutionPath: path.join(directory, file),
    timeoutMs,
  };
  const cases = await allInSequence(
    acceptance.cases,
    async (testCase) =>
      await gradeCase(testCase, testCase.tree ?? acceptance.tree, context),
  );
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
  isCommandOnPath: (name: string) => boolean = isOnPath,
): string {
  if (isCommandOnPath(command)) {
    return command;
  }
  const fallback = FALLBACKS[command];
  return fallback !== undefined && isCommandOnPath(fallback)
    ? fallback
    : command;
}

/**
 * Resolve the interpreter command and entrypoint file for a language against
 * the given environment's PATH. The interpreter comes back as an absolute path
 * when it is found, so a case that changes PATH for the solution cannot hide
 * it. Shared by the `stdio` and `http` graders.
 */
export function runnerCommand(
  language: Language,
  environment?: Readonly<NodeJS.ProcessEnv>,
): { readonly command: string; readonly file: string } {
  const runner = RUNNERS[language];
  const pathValue = environment?.['PATH'] ?? process.env['PATH'] ?? '';
  const command = resolveCommand(
    runner.command,
    (name) => findOnPath(name, pathValue) !== undefined,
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
  code: number | undefined,
): string {
  const want =
    expected === 'nonzero'
      ? 'a non-zero exit'
      : `exit ${String(expected ?? 0)}`;
  return `expected ${want}, got ${String(code)}`;
}

/** Whether the exit code matches the case's expectation (0 unless stated). */
function doesExitMatch(
  expected: 'nonzero' | number | undefined,
  code: number | undefined,
): boolean {
  return expected === 'nonzero' ? code !== 0 : code === (expected ?? 0);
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
  return `\n    ${shown.replaceAll('\n', '\n    ')}`;
}

/** The first executable file by this name on the given PATH, or undefined. */
function findOnPath(command: string, pathValue: string): string | undefined {
  for (const directory of pathValue.split(path.delimiter)) {
    if (directory === '') {
      continue;
    }
    const candidate = path.join(directory, command);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return undefined;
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
  const cwd = await mkdtemp(path.join(tmpdir(), 'dojo-grade-'));
  let result: CaseResult;
  try {
    result = await runCase(testCase, tree, {
      ...context,
      cwd,
      name: testCase.name,
    });
  } catch (error) {
    await removeTreeQuietly(cwd);
    throw error;
  }
  return await cleanUpCase(result, cwd);
}

function isExecutableFile(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Whether an executable by this name is on the ambient PATH. */
function isOnPath(command: string): boolean {
  return findOnPath(command, process.env['PATH'] ?? '') !== undefined;
}

/**
 * Copy a case's tree into its directory, then run the case once or run each
 * of its steps, stopping at the first that fails.
 */
async function runCase(
  testCase: AcceptanceCase,
  tree: TreeSource | undefined,
  context: StepContext,
): Promise<CaseResult> {
  const { name } = testCase;
  if (tree !== undefined) {
    await materializeTree(
      await loadTree(context.fixturesDirectory, tree),
      context.cwd,
    );
  }
  if (testCase.steps === undefined) {
    return await runStep(testCase, context);
  }
  const stepContext: StepContext = {
    ...context,
    env: withEnvironment(context.env, testCase.env),
  };
  // The steps share one directory, so each runs after the one before it, and
  // the first that fails ends the case.
  const results = inSequence(
    testCase.steps.entries(),
    async ([index, step]) => ({
      index,
      result: await runStep(step, stepContext),
    }),
  );
  for await (const { index, result } of results) {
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
async function runInvocation(invocation: Invocation): Promise<RunOutcome> {
  const {
    args: explicitArguments,
    command,
    cwd,
    environment,
    inputPath,
    mode,
    solutionPath,
    timeoutMs,
  } = invocation;
  const commandArguments: string[] = [solutionPath];
  if (explicitArguments !== undefined) {
    commandArguments.push(...explicitArguments);
  } else if (mode === 'arg' && inputPath !== undefined) {
    commandArguments.push(inputPath);
  }
  let input: Buffer | undefined;
  if (inputPath !== undefined) {
    if (mode === 'fixed') {
      await copyFile(inputPath, path.join(cwd, 'input.txt'));
    } else if (mode === 'stdin') {
      input = await readFile(inputPath);
    }
  }
  return await runProcess(command, commandArguments, {
    cwd,
    env: environment,
    input,
    timeoutMs,
  });
}

/**
 * Run the solution once in the case's directory, then check the run and the
 * tree it left.
 */
async function runStep(step: Step, context: StepContext): Promise<CaseResult> {
  const { cwd, fixturesDirectory, name } = context;
  const expected =
    step.expect === undefined
      ? undefined
      : await readFile(path.join(fixturesDirectory, step.expect));
  const inputPath =
    step.input === undefined
      ? undefined
      : path.join(fixturesDirectory, step.input);
  const limit = step.timeoutMs ?? context.timeoutMs;
  const outcome = await runInvocation({
    args: step.args,
    command: context.command,
    cwd,
    environment: withEnvironment(context.env, step.env),
    inputPath,
    mode: context.mode,
    solutionPath: context.solutionPath,
    timeoutMs: limit,
  });
  const result = evaluate({ ...step, name }, outcome, {
    expected,
    timeoutMs: limit,
  });
  if (result.status === 'fail' || step.expectTree === undefined) {
    return result;
  }
  const mismatch = await compareTree(
    cwd,
    await loadTree(fixturesDirectory, step.expectTree),
    step.ignore,
  );
  return mismatch === undefined
    ? result
    : { detail: mismatch, name, status: 'fail' };
}

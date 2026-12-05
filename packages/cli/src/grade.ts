import { accessSync, constants, statSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { Acceptance, AcceptanceCase, Mode } from './acceptance.ts';
import { compareOutput } from './compare.ts';
import { attemptEnv, gradingEnv, withEnv } from './env.ts';
import type { Language } from './kata.ts';
import { runProcess } from './process.ts';
import type { RunOutcome } from './process.ts';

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
  typescript: { command: 'node', file: 'solution.ts' },
  python: { command: 'python', file: 'solution.py' },
  perl: { command: 'perl', file: 'solution.pl' },
};

/** Interpreter names to try when a runner's primary command is absent. */
const FALLBACKS: Record<string, string> = { python: 'python3' };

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

/** The first executable file by this name on the given PATH, or null. */
function findOnPath(command: string, pathValue: string): string | null {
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

export type CaseStatus = 'pass' | 'fail';

export interface CaseResult {
  readonly name: string;
  readonly status: CaseStatus;
  readonly detail?: string;
}

export interface AttemptReport {
  readonly language: Language;
  readonly cases: readonly CaseResult[];
}

/**
 * Grade every case of one attempt directory against the acceptance spec. Each
 * case runs in the grading environment (see `gradingEnv`), changed first by
 * the spec's `env` and then by its own, for its own `timeoutMs` or the default.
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
  const solutionPath = join(solutionDir, file);
  const specEnv = withEnv(
    attemptEnv(language, solutionDir, gradingEnv(env)),
    acceptance.env,
  );
  const cases: CaseResult[] = [];
  for (const testCase of acceptance.cases) {
    const expected =
      testCase.expect !== undefined
        ? await readFile(join(fixturesDir, testCase.expect))
        : undefined;
    const inputPath =
      testCase.input !== undefined
        ? join(fixturesDir, testCase.input)
        : undefined;
    const limit = testCase.timeoutMs ?? timeoutMs;
    const outcome = await runCase(
      command,
      solutionPath,
      { mode: acceptance.mode, inputPath, args: testCase.args },
      limit,
      withEnv(specEnv, testCase.env),
    );
    cases.push(evaluate(testCase, expected, outcome, limit));
  }
  return { language, cases };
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
      name,
      status: 'fail',
      detail: `could not run: ${outcome.spawnError}`,
    };
  }
  if (outcome.timedOut) {
    const detail =
      timeoutMs === undefined
        ? 'timed out'
        : `timed out after ${String(timeoutMs)}ms`;
    return { name, status: 'fail', detail };
  }
  if (!exitMatches(testCase.exit, outcome.code)) {
    return {
      name,
      status: 'fail',
      detail: `${describeExit(testCase.exit, outcome.code)}${stderrTail(
        outcome.stderr,
      )}`,
    };
  }
  if (expected !== undefined) {
    const mismatch = compareOutput(expected, outcome.stdout, testCase.compare);
    if (mismatch !== null) {
      return { name, status: 'fail', detail: mismatch };
    }
  }
  const missingOut = firstMissing(testCase.stdoutContains, outcome.stdout);
  if (missingOut !== undefined) {
    return {
      name,
      status: 'fail',
      detail: `stdout did not contain ${JSON.stringify(missingOut)}${excerpt(
        outcome.stdout,
        'head',
      )}`,
    };
  }
  const missingErr = firstMissing(testCase.stderr, outcome.stderr);
  if (missingErr !== undefined) {
    return {
      name,
      status: 'fail',
      detail: `stderr did not contain ${JSON.stringify(missingErr)}${stderrTail(
        outcome.stderr,
      )}`,
    };
  }
  return { name, status: 'pass' };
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

/** Whether the exit code matches the case's expectation (0 unless stated). */
function exitMatches(
  expected: number | 'nonzero' | undefined,
  code: number | null,
): boolean {
  if (expected === 'nonzero') {
    return code !== 0;
  }
  return code === (expected ?? 0);
}

function describeExit(
  expected: number | 'nonzero' | undefined,
  code: number | null,
): string {
  const want =
    expected === 'nonzero'
      ? 'a non-zero exit'
      : `exit ${String(expected ?? 0)}`;
  return `expected ${want}, got ${String(code)}`;
}

interface CaseInvocation {
  readonly mode: Mode;
  readonly inputPath: string | undefined;
  readonly args: readonly string[] | undefined;
}

async function runCase(
  command: string,
  solutionPath: string,
  invocation: CaseInvocation,
  timeoutMs: number,
  env: NodeJS.ProcessEnv | undefined,
): Promise<RunOutcome> {
  const { mode, inputPath, args: explicitArgs } = invocation;
  const cwd = await mkdtemp(join(tmpdir(), 'dojo-grade-'));
  try {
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
    return await runProcess(command, args, { cwd, input, timeoutMs, env });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/** The end of a process's standard error, indented under a failure. */
export function stderrTail(stderr: Buffer): string {
  return excerpt(stderr, 'tail');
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

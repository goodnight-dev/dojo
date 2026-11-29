import { accessSync, constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { Acceptance, AcceptanceCase, Mode } from './acceptance.ts';
import type { Language } from './kata.ts';
import { runProcess } from './process.ts';
import type { RunOutcome } from './process.ts';

const DEFAULT_TIMEOUT_MS = 10_000;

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
 * the given environment's PATH. Shared by the stdio and http graders.
 */
export function runnerCommand(
  language: Language,
  env?: NodeJS.ProcessEnv,
): { readonly command: string; readonly file: string } {
  const runner = RUNNERS[language];
  const pathValue = env?.PATH ?? process.env.PATH ?? '';
  const command = resolveCommand(runner.command, (name) =>
    isOnPath(name, pathValue),
  );
  return { command, file: runner.file };
}

/** Whether an executable by this name is resolvable on the given PATH. */
function isOnPath(
  command: string,
  pathValue: string = process.env.PATH ?? '',
): boolean {
  const dirs = pathValue.split(delimiter);
  return dirs.some((dir) => {
    if (dir === '') {
      return false;
    }
    try {
      accessSync(join(dir, command), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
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

/** Grade every case of one attempt directory against the acceptance spec. */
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
    const outcome = await runCase(
      command,
      solutionPath,
      { mode: acceptance.mode, inputPath, args: testCase.args },
      timeoutMs,
      env,
    );
    cases.push(evaluate(testCase, expected, outcome));
  }
  return { language, cases };
}

/** Decide a case's result from the process outcome and its expectations. */
export function evaluate(
  testCase: AcceptanceCase,
  expected: Buffer | undefined,
  outcome: RunOutcome,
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
    return { name, status: 'fail', detail: 'timed out' };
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
  if (expected !== undefined && !outcome.stdout.equals(expected)) {
    return {
      name,
      status: 'fail',
      detail: describeDiff(expected, outcome.stdout),
    };
  }
  if (
    testCase.stderr !== undefined &&
    !outcome.stderr.toString('utf8').includes(testCase.stderr)
  ) {
    return {
      name,
      status: 'fail',
      detail: `stderr did not contain ${JSON.stringify(testCase.stderr)}${stderrTail(
        outcome.stderr,
      )}`,
    };
  }
  return { name, status: 'pass' };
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

export function describeDiff(expected: Buffer, actual: Buffer): string {
  return [
    'output mismatch',
    `  expected (${String(expected.length)} bytes): ${preview(expected)}`,
    `  actual   (${String(actual.length)} bytes): ${preview(actual)}`,
  ].join('\n');
}

function preview(buffer: Buffer): string {
  const text = buffer.toString('utf8');
  const shown = text.length > 80 ? `${text.slice(0, 80)}…` : text;
  return JSON.stringify(shown);
}

export function stderrTail(stderr: Buffer): string {
  const text = stderr.toString('utf8').trim();
  if (text === '') {
    return '';
  }
  const tail = text.length > 200 ? `…${text.slice(-200)}` : text;
  return `\n    ${tail.split('\n').join('\n    ')}`;
}

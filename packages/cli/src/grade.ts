import { accessSync, constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { Acceptance, Mode } from './acceptance.ts';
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
  const runner = RUNNERS[language];
  const pathValue = env?.PATH ?? process.env.PATH ?? '';
  const command = resolveCommand(runner.command, (name) =>
    isOnPath(name, pathValue),
  );
  const solutionPath = join(solutionDir, runner.file);
  const cases: CaseResult[] = [];
  for (const testCase of acceptance.cases) {
    const expected = await readFile(join(fixturesDir, testCase.expect));
    const inputPath = join(fixturesDir, testCase.input);
    const outcome = await runCase(
      command,
      solutionPath,
      inputPath,
      acceptance.mode,
      timeoutMs,
      env,
    );
    cases.push(evaluate(testCase.name, expected, outcome));
  }
  return { language, cases };
}

/** Decide a case's result from the process outcome and golden output. */
export function evaluate(
  name: string,
  expected: Buffer,
  outcome: RunOutcome,
): CaseResult {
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
  if (outcome.code !== 0) {
    return {
      name,
      status: 'fail',
      detail: `exited ${String(outcome.code)}${stderrTail(outcome.stderr)}`,
    };
  }
  if (!outcome.stdout.equals(expected)) {
    return {
      name,
      status: 'fail',
      detail: describeDiff(expected, outcome.stdout),
    };
  }
  return { name, status: 'pass' };
}

async function runCase(
  command: string,
  solutionPath: string,
  inputPath: string,
  mode: Mode,
  timeoutMs: number,
  env: NodeJS.ProcessEnv | undefined,
): Promise<RunOutcome> {
  const cwd = await mkdtemp(join(tmpdir(), 'dojo-grade-'));
  try {
    const args: string[] = [solutionPath];
    let input: Buffer | undefined;
    if (mode === 'fixed') {
      await copyFile(inputPath, join(cwd, 'input.txt'));
    } else if (mode === 'arg') {
      args.push(inputPath);
    } else {
      input = await readFile(inputPath);
    }
    return await runProcess(command, args, { cwd, input, timeoutMs, env });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function describeDiff(expected: Buffer, actual: Buffer): string {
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

function stderrTail(stderr: Buffer): string {
  const text = stderr.toString('utf8').trim();
  if (text === '') {
    return '';
  }
  const tail = text.length > 200 ? `…${text.slice(-200)}` : text;
  return `\n    ${tail.split('\n').join('\n    ')}`;
}

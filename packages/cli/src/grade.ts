import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Acceptance, Mode } from './acceptance.ts';
import type { Language } from './kata.ts';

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

export interface RunOutcome {
  readonly code: number | null;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly timedOut: boolean;
  readonly spawnError?: string;
}

/** Grade every case of one attempt directory against the acceptance spec. */
export async function gradeAttempt(
  language: Language,
  solutionDir: string,
  fixturesDir: string,
  acceptance: Acceptance,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<AttemptReport> {
  const runner = RUNNERS[language];
  const solutionPath = join(solutionDir, runner.file);
  const cases: CaseResult[] = [];
  for (const testCase of acceptance.cases) {
    const expected = await readFile(join(fixturesDir, testCase.expect));
    const inputPath = join(fixturesDir, testCase.input);
    const outcome = await runCase(
      runner.command,
      solutionPath,
      inputPath,
      acceptance.mode,
      timeoutMs,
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
    return await runProcess(command, args, { cwd, input, timeoutMs });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function runProcess(
  command: string,
  args: readonly string[],
  options: { cwd: string; input: Buffer | undefined; timeoutMs: number },
): Promise<RunOutcome> {
  return new Promise<RunOutcome>((resolve) => {
    const child = spawn(command, [...args], { cwd: options.cwd });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk);
    });
    child.on('error', (error: Error) => {
      clearTimeout(timer);
      resolve({
        code: null,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr),
        timedOut,
        spawnError: error.message,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr),
        timedOut,
      });
    });

    if (options.input !== undefined) {
      child.stdin.write(options.input);
    }
    child.stdin.end();
  });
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

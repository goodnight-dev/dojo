import { spawn } from 'node:child_process';

export interface RunOutcome {
  readonly code: number | null;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly timedOut: boolean;
  readonly spawnError?: string;
}

export interface RunOptions {
  readonly cwd: string;
  readonly input: Buffer | undefined;
  readonly timeoutMs: number;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

/** Spawn a process, capture stdout/stderr, and resolve with the outcome. */
export function runProcess(
  command: string,
  args: readonly string[],
  options: RunOptions,
): Promise<RunOutcome> {
  return new Promise<RunOutcome>((resolve) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
    });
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

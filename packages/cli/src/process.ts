import { spawn } from 'node:child_process';

// eslint-disable-next-line functional/type-declaration-immutability -- `input` is a Buffer, which has no read-only form.
export interface RunOptions {
  readonly cwd: string;
  readonly env?: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly input: Buffer | undefined;
  readonly timeoutMs: number;
}

// eslint-disable-next-line functional/type-declaration-immutability -- `stderr` and `stdout` are Buffers, which have no read-only form.
export interface RunOutcome {
  readonly code: number | undefined;
  readonly spawnError?: string;
  readonly stderr: Buffer;
  readonly stdout: Buffer;
  readonly timedOut: boolean;
}

/** Spawn a process, capture stdout/stderr, and resolve with the outcome. */
export async function runProcess(
  command: string,
  commandArguments: readonly string[],
  options: RunOptions,
): Promise<RunOutcome> {
  return await new Promise<RunOutcome>((resolve) => {
    const child = spawn(command, [...commandArguments], {
      cwd: options.cwd,
      env: options.env,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let hasTimedOut = false;
    const timer = setTimeout(() => {
      hasTimedOut = true;
      child.kill('SIGKILL');
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({
        code: undefined,
        spawnError: error.message,
        stderr: Buffer.concat(stderr),
        stdout: Buffer.concat(stdout),
        timedOut: hasTimedOut,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        // Node reports a null code when a signal ended the process.
        code: code ?? undefined,
        stderr: Buffer.concat(stderr),
        stdout: Buffer.concat(stdout),
        timedOut: hasTimedOut,
      });
    });

    child.stdin.on('error', () => {
      // EPIPE: the child exited, or closed its standard input, before it read
      // all of its input. Its exit code and output still decide the case.
    });
    if (options.input !== undefined) {
      child.stdin.write(options.input);
    }
    child.stdin.end();
  });
}

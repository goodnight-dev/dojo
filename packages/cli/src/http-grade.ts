import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { HttpAcceptance, HttpCase } from './acceptance.ts';
import { compareOutput } from './compare.ts';
import {
  attemptEnvironment,
  gradingEnvironment,
  withEnvironment,
} from './environment.ts';
import { errorMessage } from './error-message.ts';
import type { Attempt, AttemptReport, CaseResult } from './grade.ts';
import { cleanUpCase, runnerCommand, stderrTail } from './grade.ts';
import type { Language } from './kata.ts';
import { allInSequence } from './sequence.ts';
import {
  compareTree,
  loadTree,
  materializeTree,
  removeTree,
  removeTreeQuietly,
} from './tree.ts';

const DEFAULT_READY_TIMEOUT_MS = 5_000;
const READY_POLL_INTERVAL_MS = 100;
const REQUEST_TIMEOUT_MS = 5_000;
const SHUTDOWN_GRACE_MS = 1_000;
/** 64 KiB, the most of a server's output a report keeps. */
const MAX_CAPTURE_BYTES = 65_536;
/** A case that names no status expects 200 OK. */
const DEFAULT_STATUS = 200;

export interface HttpGradeOptions {
  readonly env?: Readonly<NodeJS.ProcessEnv>;
  readonly readyTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
}

/**
 * What became of a server that did not become ready: whether it exited, why
 * it could not start, if it could not, how long it was given, and what it
 * wrote to standard error.
 */
// eslint-disable-next-line functional/type-declaration-immutability -- `stderr` is a Buffer, which has no read-only form.
interface BootState {
  readonly hasExited: boolean;
  readonly readyTimeoutMs: number;
  readonly spawnError: string | undefined;
  readonly stderr: Buffer;
}

interface CancelableDelay {
  readonly cancel: () => void;
  readonly promise: Promise<void>;
}

interface Capture {
  read: () => Buffer;
}

/** A server's answer to one request: the response, and its body as bytes. */
// eslint-disable-next-line functional/type-declaration-immutability -- `body` is a Buffer and `response` a fetch Response, and neither has a read-only form.
interface Reply {
  readonly body: Buffer;
  readonly response: Response;
}

/**
 * What every case sent to one server shares: the server's port and working
 * directory, where the fixtures are, and a request's limit unless a case sets
 * its own.
 */
interface ServerContext {
  readonly cwd: string;
  readonly fixturesDirectory: string;
  readonly port: number;
  readonly requestTimeoutMs: number;
}

/**
 * Grade one `http` attempt: start the solution as a server on a free `$PORT`,
 * wait for it to accept connections, run each request/response case against it,
 * then tear it down. Every case shares one server instance, which runs in the
 * grading environment (see `gradingEnvironment`) changed by the spec's `env`,
 * in a directory holding the spec's `tree`, if it has one.
 */
export async function gradeHttpAttempt(
  attempt: Attempt,
  acceptance: HttpAcceptance,
  options: HttpGradeOptions = {},
): Promise<AttemptReport> {
  const { directory, fixturesDirectory, language } = attempt;
  const { command, file } = runnerCommand(language, options.env);
  const solutionPath = path.join(directory, file);
  if (!existsSync(solutionPath)) {
    return allFail(language, acceptance.cases, `missing ${file}`);
  }

  const readyTimeoutMs =
    acceptance.readyTimeoutMs ??
    options.readyTimeoutMs ??
    DEFAULT_READY_TIMEOUT_MS;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;

  const port = await allocatePort();
  const cwd = await mkdtemp(path.join(tmpdir(), 'dojo-http-'));
  if (acceptance.tree !== undefined) {
    try {
      await materializeTree(
        await loadTree(fixturesDirectory, acceptance.tree),
        cwd,
      );
    } catch (error) {
      await removeTreeQuietly(cwd);
      throw error;
    }
  }
  const base = withEnvironment(gradingEnvironment(options.env), acceptance.env);
  const child = spawn(command, [solutionPath], {
    cwd,
    env: attemptEnvironment(language, directory, {
      ...base,
      PORT: String(port),
    }),
  });

  const stderr = capture(child.stderr);
  capture(child.stdout);
  let hasExited = false;
  let spawnError: string | undefined;
  const exit = new Promise<void>((resolve) => {
    child.once('exit', () => {
      hasExited = true;
      resolve();
    });
    child.once('error', (error) => {
      hasExited = true;
      spawnError = error.message;
      resolve();
    });
  });

  let cases: readonly CaseResult[];
  try {
    const isReady = await didBecomeReady(port, readyTimeoutMs, () => hasExited);
    const server: ServerContext = {
      cwd,
      fixturesDirectory,
      port,
      requestTimeoutMs,
    };
    cases = isReady
      ? await allInSequence(
          acceptance.cases,
          async (testCase) => await runHttpCase(testCase, server),
        )
      : allFail(
          language,
          acceptance.cases,
          bootFailure({
            hasExited,
            readyTimeoutMs,
            spawnError,
            stderr: stderr.read(),
          }),
        ).cases;
  } catch (error) {
    await shutdown(child, exit);
    await removeTreeQuietly(cwd);
    throw error;
  }
  await shutdown(child, exit);
  return { cases: await cleanUpServer(cases, cwd), language };
}

function allFail(
  language: Language,
  cases: readonly HttpCase[],
  detail: string,
): AttemptReport {
  return {
    cases: cases.map((testCase) => ({
      detail,
      name: testCase.name,
      status: 'fail' as const,
    })),
    language,
  };
}

/** Allocate a free TCP port by binding to 0 on loopback and releasing it. */
async function allocatePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close(() => {
          reject(new Error('could not allocate a port'));
        });
        return;
      }
      const { port } = address;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

function bootFailure({
  hasExited,
  readyTimeoutMs,
  spawnError,
  stderr,
}: BootState): string {
  if (spawnError !== undefined) {
    return `could not run: ${spawnError}`;
  }
  const reason = hasExited
    ? 'server exited before becoming ready'
    : `server did not become ready within ${String(readyTimeoutMs)}ms`;
  return `${reason}${stderrTail(stderr)}`;
}

function cancelableDelay(ms: number): CancelableDelay {
  let id: NodeJS.Timeout;
  const promise = new Promise<void>((resolve) => {
    id = setTimeout(resolve, ms);
  });
  return {
    cancel: () => {
      clearTimeout(id);
    },
    promise,
  };
}

/** Accumulate a stream's output up to a cap, for failure diagnostics. */
function capture(stream: NodeJS.ReadableStream): Capture {
  const chunks: Buffer[] = [];
  let length = 0;
  stream.on('data', (chunk: Buffer) => {
    if (!(length < MAX_CAPTURE_BYTES)) {
      return;
    }

    chunks.push(chunk);
    length += chunk.length;
  });
  return { read: () => Buffer.concat(chunks) };
}

/**
 * Remove the server's directory. If it cannot be removed, the last case fails
 * with the reason, as `cleanUpCase` reports it for a stdio case.
 */
async function cleanUpServer(
  cases: readonly CaseResult[],
  cwd: string,
): Promise<CaseResult[]> {
  const last = cases.at(-1);
  if (last === undefined) {
    await removeTree(cwd);
    return [];
  }
  return [...cases.slice(0, -1), await cleanUpCase(last, cwd)];
}

/**
 * Poll a TCP connect to the port until it succeeds or the deadline passes.
 * Resolves false early if the child has already exited.
 */
async function didBecomeReady(
  port: number,
  timeoutMs: number,
  hasExited: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return await new Promise<boolean>((resolve) => {
    const attempt = (): void => {
      if (hasExited()) {
        resolve(false);
        return;
      }
      const socket = connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        if (hasExited() || Date.now() >= deadline) {
          resolve(false);
          return;
        }
        setTimeout(attempt, READY_POLL_INTERVAL_MS);
      });
    };
    attempt();
  });
}

/**
 * Compare a response against a case's expectations: status, headers, then the
 * body, as bytes or, with `compare: "json"`, as a JSON value.
 */
async function evaluateHttp(
  { expect, name }: HttpCase,
  { body: actual, response }: Reply,
  fixturesDirectory: string,
): Promise<CaseResult> {
  const status = expect.status ?? DEFAULT_STATUS;
  if (response.status !== status) {
    return {
      detail: `expected status ${String(status)}, got ${String(response.status)}`,
      name,
      status: 'fail',
    };
  }
  if (expect.headers !== undefined) {
    for (const [key, want] of Object.entries(expect.headers)) {
      const got = response.headers.get(key);
      if (got !== want) {
        return {
          detail: `header ${JSON.stringify(key)}: expected ${JSON.stringify(
            want,
          )}, got ${got === null ? '(absent)' : JSON.stringify(got)}`,
          name,
          status: 'fail',
        };
      }
    }
  }
  const expected = await readBody(
    expect.body,
    expect.bodyFixture,
    fixturesDirectory,
  );
  if (expected !== undefined) {
    const mismatch = compareOutput(expected, actual, expect.compare);
    if (mismatch !== undefined) {
      return { detail: mismatch, name, status: 'fail' };
    }
  }
  return { name, status: 'pass' };
}

/**
 * Whether the child is still alive. Read through a helper so TypeScript does
 * not carry a stale narrowing across the awaited exit (the process can die
 * during the grace period, which mutates these getters).
 */
function isRunning(child: ChildProcessWithoutNullStreams): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/** A body given inline, as text, or as a fixture file; undefined for neither. */
async function readBody(
  text: string | undefined,
  fixture: string | undefined,
  fixturesDirectory: string,
): Promise<Buffer | undefined> {
  if (text !== undefined) {
    return Buffer.from(text);
  }
  return fixture === undefined
    ? undefined
    : await readFile(path.join(fixturesDirectory, fixture));
}

/**
 * Grade one request/response case against the running server, then, if the
 * case has an `expectTree`, the server's working directory.
 */
async function runHttpCase(
  testCase: HttpCase,
  server: ServerContext,
): Promise<CaseResult> {
  const { cwd, fixturesDirectory, port } = server;
  const { name, request } = testCase;
  const timeoutMs = testCase.timeoutMs ?? server.requestTimeoutMs;
  const url = `http://127.0.0.1:${String(port)}${request.path}`;
  const body = await readBody(
    request.body,
    request.bodyFixture,
    fixturesDirectory,
  );

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(url, {
      method: request.method ?? 'GET',
      ...(body !== undefined && { body }),
      ...(request.headers !== undefined && { headers: { ...request.headers } }),
      signal: controller.signal,
    });
    const result = await evaluateHttp(
      testCase,
      { body: Buffer.from(await response.arrayBuffer()), response },
      fixturesDirectory,
    );
    if (result.status === 'fail' || testCase.expectTree === undefined) {
      return result;
    }
    const mismatch = await compareTree(
      cwd,
      await loadTree(fixturesDirectory, testCase.expectTree),
      testCase.ignore,
    );
    return mismatch === undefined
      ? result
      : { detail: mismatch, name, status: 'fail' };
  } catch (error) {
    const detail = controller.signal.aborted
      ? `request timed out after ${String(timeoutMs)}ms`
      : `request failed: ${errorMessage(error)}`;
    return { detail, name, status: 'fail' };
  } finally {
    clearTimeout(timer);
  }
}

/** Stop the server: SIGTERM, a short grace period, then SIGKILL if needed. */
async function shutdown(
  child: ChildProcessWithoutNullStreams,
  exit: Readonly<Promise<void>>,
): Promise<void> {
  if (!isRunning(child)) {
    return;
  }
  child.kill('SIGTERM');
  const grace = cancelableDelay(SHUTDOWN_GRACE_MS);
  await Promise.race([exit, grace.promise]);
  grace.cancel();
  if (!isRunning(child)) {
    return;
  }

  child.kill('SIGKILL');
  await exit;
}

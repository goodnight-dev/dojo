import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';

import { runProcess } from '../src/process.ts';

/** More input than a pipe holds (64 KiB on Linux and macOS). */
const LARGE_INPUT_BYTES = 1_048_576;
/** An exit code the child picks, so the outcome is seen to come from it. */
const EXIT_CODE = 3;
/** Far longer than the child takes to start and exit. */
const TIMEOUT_MS = 10_000;

describe('runProcess', () => {
  it('reports a child that exits without reading its input', async () => {
    const outcome = await runProcess(
      process.execPath,
      ['-e', `process.exit(${String(EXIT_CODE)})`],
      {
        cwd: tmpdir(),
        input: Buffer.alloc(LARGE_INPUT_BYTES, 'a'),
        timeoutMs: TIMEOUT_MS,
      },
    );
    expect(outcome).toStrictEqual({
      code: EXIT_CODE,
      stderr: Buffer.alloc(0),
      stdout: Buffer.alloc(0),
      timedOut: false,
    });
  });
});

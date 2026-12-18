import type { ChildProcess } from 'node:child_process';

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { USAGE_ERROR } from '../src/exit.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

/** How a run ended, and what it wrote to the stream left open. */
interface ClosedRun {
  readonly code: ChildProcess['exitCode'];
  readonly written: string;
}

/**
 * Run the CLI with the reader of one of its output streams already gone, as
 * when it runs as `dojo ... | true`, and read what it writes to the other.
 */
async function runWithReaderGone(
  closed: 'stderr' | 'stdout',
  argv: readonly string[],
): Promise<ClosedRun> {
  const child = spawn(process.execPath, [CLI, ...argv], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child[closed].destroy();
  const [written] = await Promise.all([
    text(closed === 'stdout' ? child.stderr : child.stdout),
    once(child, 'close'),
  ]);
  return { code: child.exitCode, written };
}

describe('dojo', () => {
  it('exits 0 from --help when the reader of its output has gone', async () => {
    const run = await runWithReaderGone('stdout', ['--help']);
    expect(run).toStrictEqual({ code: 0, written: '' });
  });

  it('exits with the usage code when the reader of its errors has gone', async () => {
    const run = await runWithReaderGone('stderr', ['no-such-command']);
    expect(run).toStrictEqual({ code: USAGE_ERROR, written: '' });
  });
});

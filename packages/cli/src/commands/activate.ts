import { parseArgs } from 'node:util';

import { resolveShell } from '../activate.ts';
import { USAGE_ERROR } from '../exit.ts';
import { findRepositoryRoot } from '../paths.ts';
import { runProcess } from '../process.ts';

const MISE_TIMEOUT_MS = 10_000;

/**
 * Print a mise activation script for the user's shell, for use as
 * `eval "$(dojo activate)"`. This points the shell at the repo's pinned node,
 * python, and perl so ad-hoc commands match what `dojo grade` runs.
 */
export async function activate(argv: readonly string[]): Promise<number> {
  const { positionals } = parseArgs({
    allowPositionals: true,
    args: [...argv],
  });
  const shell = resolveShell(positionals[0], process.env['SHELL']);
  if (shell === undefined) {
    process.stderr.write(
      'Could not detect your shell. Pass one, e.g.: dojo activate zsh\n',
    );
    return USAGE_ERROR;
  }

  const outcome = await runProcess('mise', ['activate', shell], {
    cwd: findRepositoryRoot(),
    input: undefined,
    timeoutMs: MISE_TIMEOUT_MS,
  });
  if (outcome.spawnError !== undefined) {
    process.stderr.write(
      `Could not run mise (${outcome.spawnError}). ` +
        'Install it from https://mise.jdx.dev\n',
    );
    return 1;
  }
  process.stdout.write(outcome.stdout);
  if (outcome.code !== 0) {
    process.stderr.write(outcome.stderr.toString('utf8'));
    return outcome.code ?? 1;
  }
  return 0;
}

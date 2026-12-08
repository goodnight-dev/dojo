import { parseArgs } from 'node:util';

import { resolveShell } from '../activate.ts';
import { COMPLETION_SHELLS, completionScript } from '../completions.ts';
import { USAGE_ERROR } from '../exit.ts';

/**
 * Print a shell completion script for kata ids, for use as
 * `eval "$(dojo completions zsh)"`. The script completes the kata-id argument
 * of grade/show/validate/new/promote by calling `dojo list --ids`.
 */
export function completions(argv: readonly string[]): Promise<number> {
  const { positionals } = parseArgs({
    allowPositionals: true,
    args: [...argv],
  });
  const shell = resolveShell(positionals[0], process.env['SHELL']);
  if (shell === undefined) {
    process.stderr.write(
      'Could not detect your shell. Pass one: dojo completions zsh|bash\n',
    );
    return Promise.resolve(USAGE_ERROR);
  }

  const script = completionScript(shell);
  if (script === undefined) {
    process.stderr.write(
      `Unsupported shell "${shell}". Supported: ${COMPLETION_SHELLS.join(', ')}.\n`,
    );
    return Promise.resolve(USAGE_ERROR);
  }

  process.stdout.write(script);
  return Promise.resolve(0);
}

import { parseArgs } from 'node:util';

import { resolveShell } from '../activate.ts';
import { completionScript, COMPLETION_SHELLS } from '../completions.ts';

/**
 * Print a shell completion script for kata ids, for use as
 * `eval "$(dojo completions zsh)"`. The script completes the kata-id argument
 * of grade/show/validate/new/promote by calling `dojo list --ids`.
 */
export function completions(argv: readonly string[]): Promise<number> {
  const { positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
  });
  const shell = resolveShell(positionals[0], process.env.SHELL);
  if (shell === null) {
    process.stderr.write(
      'Could not detect your shell. Pass one: dojo completions zsh|bash\n',
    );
    return Promise.resolve(2);
  }

  const script = completionScript(shell);
  if (script === null) {
    process.stderr.write(
      `Unsupported shell "${shell}". Supported: ${COMPLETION_SHELLS.join(', ')}.\n`,
    );
    return Promise.resolve(2);
  }

  process.stdout.write(script);
  return Promise.resolve(0);
}

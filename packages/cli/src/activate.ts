import { basename } from 'node:path';

/**
 * Choose the shell to emit an activation script for. An explicit argument wins;
 * otherwise infer it from $SHELL (e.g. /bin/zsh -> zsh). Returns undefined when
 * neither is available, so the caller can ask for one.
 */
export function resolveShell(
  explicit: string | undefined,
  shellEnvironment: string | undefined,
): string | undefined {
  if (explicit !== undefined && explicit !== '') {
    return explicit;
  }
  if (shellEnvironment !== undefined && shellEnvironment !== '') {
    return basename(shellEnvironment);
  }
  return undefined;
}

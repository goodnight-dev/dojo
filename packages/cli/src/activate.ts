import { basename } from 'node:path';

/**
 * Choose the shell to emit an activation script for. An explicit argument wins;
 * otherwise infer it from $SHELL (e.g. /bin/zsh -> zsh). Returns null when
 * neither is available, so the caller can ask for one.
 */
export function resolveShell(
  explicit: string | undefined,
  shellEnv: string | undefined,
): null | string {
  if (explicit !== undefined && explicit !== '') {
    return explicit;
  }
  if (shellEnv !== undefined && shellEnv !== '') {
    return basename(shellEnv);
  }
  return null;
}

import { isRecord } from '@goodnight-dev/utils/predicate';

import { runProcess } from './process.ts';

const MISE_TIMEOUT_MS = 10_000;

/**
 * Resolve the mise-managed environment for `root`: the pinned node, python, and
 * perl on PATH, discovered from the repo's mise config regardless of the
 * caller's working directory. Returns undefined when mise is absent or the
 * project is not set up, in which case callers use the ambient environment.
 */
export async function miseEnvironment(
  root: string,
): Promise<Readonly<NodeJS.ProcessEnv> | undefined> {
  const outcome = await runProcess('mise', ['env', '-J'], {
    cwd: root,
    input: undefined,
    timeoutMs: MISE_TIMEOUT_MS,
  });
  return outcome.spawnError === undefined && outcome.code === 0
    ? parseMiseEnvironment(outcome.stdout.toString('utf8'))
    : undefined;
}

/**
 * Merge a `mise env -J` payload onto the current environment. Returns undefined
 * when the payload is not a JSON object, so callers fall back to the ambient
 * environment rather than a half-built one.
 */
export function parseMiseEnvironment(
  payload: string,
): Readonly<NodeJS.ProcessEnv> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) {
    return undefined;
  }
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'string') {
      merged[key] = value;
    }
  }
  return merged;
}

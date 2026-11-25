import { runProcess } from './process.ts';

const MISE_TIMEOUT_MS = 10_000;

/**
 * Merge a `mise env -J` payload onto the current environment. Returns null when
 * the payload is not a JSON object, so callers fall back to the ambient
 * environment rather than a half-built one.
 */
export function parseMiseEnv(payload: string): NodeJS.ProcessEnv | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Resolve the mise-managed environment for `root`: the pinned node, python, and
 * perl on PATH, discovered from the repo's mise config regardless of the caller's
 * working directory. Returns null when mise is absent or the project is not set
 * up, in which case callers use the ambient environment.
 */
export async function miseEnv(root: string): Promise<NodeJS.ProcessEnv | null> {
  const outcome = await runProcess('mise', ['env', '-J'], {
    cwd: root,
    input: undefined,
    timeoutMs: MISE_TIMEOUT_MS,
  });
  if (outcome.spawnError !== undefined || outcome.code !== 0) {
    return null;
  }
  return parseMiseEnv(outcome.stdout.toString('utf8'));
}

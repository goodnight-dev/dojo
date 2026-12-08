import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import type { CacheSession } from '../cache.ts';

import { openCache } from '../cache.ts';
import {
  cleanAttempt,
  cleanMat,
  isAffirmative,
  listAttempts,
} from '../clean.ts';
import { findRepoRoot, matDir } from '../paths.ts';

type Decision = 'abort' | 'proceed' | 'refuse';
type Writer = (text: string) => void;

/**
 * Remove mat attempts and their grade-cache entries. With a kata id, clean just
 * that attempt; otherwise clean every attempt. Deletion is irreversible (mat is
 * gitignored scratch), so confirm first unless --force.
 */
export async function clean(argv: readonly string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: { force: { short: 'f', type: 'boolean' } },
  });
  const force = values.force ?? false;
  const root = findRepoRoot();
  const matPath = matDir(root);
  const cache = openCache(root);
  const out: Writer = (text) => {
    process.stdout.write(text);
  };

  const id = positionals[0];
  if (id !== undefined) {
    return cleanOne(matPath, id, force, cache, out);
  }
  return cleanAll(matPath, force, cache, out);
}

async function cleanAll(
  matPath: string,
  force: boolean,
  cache: CacheSession,
  out: Writer,
): Promise<number> {
  const ids = listAttempts(matPath);
  if (ids.length === 0) {
    cache.clear();
    cache.flush();
    out('mat is already clean.\n');
    return 0;
  }
  const decision = await confirm(
    force,
    `Remove all ${String(ids.length)} mat attempt(s)?`,
  );
  if (decision !== 'proceed') {
    return settle(decision, out);
  }
  cleanMat(matPath);
  cache.clear();
  cache.flush();
  out(`Removed ${String(ids.length)} mat attempt(s).\n`);
  return 0;
}

async function cleanOne(
  matPath: string,
  id: string,
  force: boolean,
  cache: CacheSession,
  out: Writer,
): Promise<number> {
  if (!existsSync(join(matPath, id))) {
    cache.drop(id);
    cache.flush();
    out(`No mat attempt for ${id}.\n`);
    return 0;
  }
  const decision = await confirm(force, `Remove mat attempt ${id}?`);
  if (decision !== 'proceed') {
    return settle(decision, out);
  }
  cleanAttempt(matPath, id);
  cache.drop(id);
  cache.flush();
  out(`Removed mat/${id}.\n`);
  return 0;
}

async function confirm(force: boolean, question: string): Promise<Decision> {
  if (force) {
    return 'proceed';
  }
  if (!process.stdin.isTTY) {
    return 'refuse';
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `${question} This cannot be undone. [y/N] `,
    );
    return isAffirmative(answer) ? 'proceed' : 'abort';
  } finally {
    rl.close();
  }
}

function settle(decision: Exclude<Decision, 'proceed'>, out: Writer): number {
  if (decision === 'refuse') {
    process.stderr.write(
      'Refusing to delete without confirmation; re-run with --force.\n',
    );
    return 2;
  }
  out('Aborted.\n');
  return 0;
}

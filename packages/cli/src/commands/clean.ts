import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import type { CacheSession } from '../cache.ts';
import { openCache } from '../cache.ts';
import {
  cleanMat,
  didCleanAttempt,
  isAffirmative,
  listAttempts,
} from '../clean.ts';
import { USAGE_ERROR } from '../exit.ts';
import { findRepositoryRoot, matDirectory } from '../paths.ts';

/**
 * What a clean works with: the mat directory, the grade cache it keeps in
 * step, and whether to skip the question before deleting.
 */
interface CleanContext {
  readonly cache: CacheSession;
  readonly isForced: boolean;
  readonly matPath: string;
}

type Decision = 'abort' | 'proceed' | 'refuse';
type Writer = (text: string) => void;

const out: Writer = (text) => {
  process.stdout.write(text);
};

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
  const root = findRepositoryRoot();
  const context: CleanContext = {
    cache: openCache(root),
    isForced: values.force ?? false,
    matPath: matDirectory(root),
  };

  const id = positionals[0];
  return id === undefined
    ? await cleanAll(context)
    : await cleanOne(id, context);
}

async function cleanAll({
  cache,
  isForced,
  matPath,
}: CleanContext): Promise<number> {
  const ids = listAttempts(matPath);
  if (ids.length === 0) {
    cache.clear();
    cache.flush();
    out('mat is already clean.\n');
    return 0;
  }
  const decision = await confirm(
    isForced,
    `Remove all ${String(ids.length)} mat attempt(s)?`,
  );
  if (decision !== 'proceed') {
    return settle(decision);
  }
  cleanMat(matPath);
  cache.clear();
  cache.flush();
  out(`Removed ${String(ids.length)} mat attempt(s).\n`);
  return 0;
}

async function cleanOne(
  id: string,
  { cache, isForced, matPath }: CleanContext,
): Promise<number> {
  if (!existsSync(path.join(matPath, id))) {
    cache.drop(id);
    cache.flush();
    out(`No mat attempt for ${id}.\n`);
    return 0;
  }
  const decision = await confirm(isForced, `Remove mat attempt ${id}?`);
  if (decision !== 'proceed') {
    return settle(decision);
  }
  didCleanAttempt(matPath, id);
  cache.drop(id);
  cache.flush();
  out(`Removed mat/${id}.\n`);
  return 0;
}

async function confirm(isForced: boolean, question: string): Promise<Decision> {
  if (isForced) {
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

function settle(decision: Exclude<Decision, 'proceed'>): number {
  if (decision === 'refuse') {
    process.stderr.write(
      'Refusing to delete without confirmation; re-run with --force.\n',
    );
    return USAGE_ERROR;
  }
  out('Aborted.\n');
  return 0;
}

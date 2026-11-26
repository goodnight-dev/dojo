import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { openCache } from '../cache.ts';
import type { CacheSession } from '../cache.ts';
import { gradeKata } from '../gradeKata.ts';
import { discoverKatas, loadKata } from '../kata.ts';
import type { Kata } from '../kata.ts';
import { findRepoRoot, katasDir, matDir } from '../paths.ts';
import { miseEnv } from '../toolchain.ts';

export async function grade(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      language: { type: 'string', short: 'l', multiple: true },
    },
    allowPositionals: true,
  });

  const requested = values.language ?? [];
  const root = findRepoRoot();
  const env = (await miseEnv(root)) ?? undefined;
  const out = (text: string): void => {
    process.stdout.write(text);
  };

  const cache = openCache(root);
  const id = positionals[0];
  const code =
    id !== undefined
      ? await gradeSingle(root, id, requested, env, out, cache)
      : await gradeAll(root, requested, env, out, cache);
  cache.flush();
  return code;
}

async function gradeSingle(
  root: string,
  id: string,
  requested: readonly string[],
  env: NodeJS.ProcessEnv | undefined,
  out: (text: string) => void,
  cache: CacheSession,
): Promise<number> {
  const result = await loadKata(katasDir(root), id);
  if (result === null) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === null) {
    process.stderr.write(`Kata "${id}" is invalid; run: dojo validate ${id}\n`);
    return 1;
  }

  const { kata } = result;
  if (kata.meta.kind !== 'stdio') {
    process.stderr.write(
      `Kata "${id}" is ${kata.meta.kind}; grade supports stdio katas.\n`,
    );
    return 2;
  }

  const summary = await gradeKata(kata, root, requested, env, out, true);
  if (summary.error !== undefined) {
    process.stderr.write(`error: ${summary.error}\n`);
    return 1;
  }
  if (summary.graded === 0) {
    process.stderr.write(`No attempts to grade; run: dojo new ${id}\n`);
    return 2;
  }
  cache.record(kata.id, summary.failed === 0);
  return summary.failed > 0 ? 1 : 0;
}

async function gradeAll(
  root: string,
  requested: readonly string[],
  env: NodeJS.ProcessEnv | undefined,
  out: (text: string) => void,
  cache: CacheSession,
): Promise<number> {
  const results = await discoverKatas(katasDir(root));
  const attempted = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== null && kata.meta.kind === 'stdio')
    .filter((kata) => existsSync(join(matDir(root), kata.chapter, kata.slug)));

  if (attempted.length === 0) {
    process.stderr.write(
      'No attempts to grade; scaffold one with: dojo new <kata-id>\n',
    );
    return 2;
  }

  let graded = 0;
  let failed = 0;
  for (const kata of attempted) {
    const summary = await gradeKata(kata, root, requested, env, out, false);
    if (summary.error !== undefined) {
      out(`${kata.id}: skipped (${summary.error})\n`);
      continue;
    }
    graded += summary.graded;
    failed += summary.failed;
    if (summary.graded > 0) {
      cache.record(kata.id, summary.failed === 0);
    }
  }
  out(`\n${String(graded)} attempt(s) graded, ${String(failed)} failing.\n`);
  return failed > 0 ? 1 : 0;
}

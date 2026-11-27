import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { openCache } from '../cache.ts';
import type { CacheSession } from '../cache.ts';
import { gradeKata } from '../gradeKata.ts';
import { discoverKatas, loadKata } from '../kata.ts';
import type { Kata } from '../kata.ts';
import { findRepoRoot, katasDir, matDir, solutionsDir } from '../paths.ts';
import { miseEnv } from '../toolchain.ts';

/** Shared context for one grade run: where attempts live, and how to report. */
interface GradeRun {
  readonly root: string;
  readonly requested: readonly string[];
  readonly env: NodeJS.ProcessEnv | undefined;
  readonly out: (text: string) => void;
  readonly cache: CacheSession | null;
  readonly attemptsRoot: string;
  readonly solutions: boolean;
}

export async function grade(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      language: { type: 'string', short: 'l', multiple: true },
      solutions: { type: 'boolean' },
    },
    allowPositionals: true,
  });

  const solutions = values.solutions ?? false;
  const root = findRepoRoot();
  const run: GradeRun = {
    root,
    requested: values.language ?? [],
    env: (await miseEnv(root)) ?? undefined,
    out: (text) => {
      process.stdout.write(text);
    },
    // The grade cache memoises the practice loop against mat mtimes; it has no
    // meaning when grading canonical solutions, so skip it in --solutions mode.
    cache: solutions ? null : openCache(root),
    attemptsRoot: solutions ? solutionsDir(root) : matDir(root),
    solutions,
  };

  const id = positionals[0];
  const code =
    id !== undefined ? await gradeSingle(run, id) : await gradeAll(run);
  run.cache?.flush();
  return code;
}

async function gradeSingle(run: GradeRun, id: string): Promise<number> {
  const { root, requested, env, out, cache, attemptsRoot, solutions } = run;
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

  const summary = await gradeKata(
    kata,
    root,
    requested,
    env,
    out,
    true,
    attemptsRoot,
  );
  if (summary.error !== undefined) {
    process.stderr.write(`error: ${summary.error}\n`);
    return 1;
  }
  if (summary.graded === 0) {
    process.stderr.write(
      solutions
        ? `No solution to grade for ${id}.\n`
        : `No attempts to grade; run: dojo new ${id}\n`,
    );
    return 2;
  }
  cache?.record(kata.id, summary.failed === 0);
  return summary.failed > 0 ? 1 : 0;
}

async function gradeAll(run: GradeRun): Promise<number> {
  const { root, requested, env, out, cache, attemptsRoot, solutions } = run;
  const results = await discoverKatas(katasDir(root));
  const attempted = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== null && kata.meta.kind === 'stdio')
    .filter((kata) => existsSync(join(attemptsRoot, kata.chapter, kata.slug)));

  if (attempted.length === 0) {
    process.stderr.write(
      solutions
        ? 'No solutions to grade.\n'
        : 'No attempts to grade; scaffold one with: dojo new <kata-id>\n',
    );
    return 2;
  }

  let graded = 0;
  let failed = 0;
  for (const kata of attempted) {
    const summary = await gradeKata(
      kata,
      root,
      requested,
      env,
      out,
      false,
      attemptsRoot,
    );
    if (summary.error !== undefined) {
      out(`${kata.id}: skipped (${summary.error})\n`);
      continue;
    }
    graded += summary.graded;
    failed += summary.failed;
    if (summary.graded > 0) {
      cache?.record(kata.id, summary.failed === 0);
    }
  }
  const noun = solutions ? 'solution' : 'attempt';
  out(`\n${String(graded)} ${noun}(s) graded, ${String(failed)} failing.\n`);
  return failed > 0 ? 1 : 0;
}

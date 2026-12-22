import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { CacheSession } from '../cache.ts';
import { openCache } from '../cache.ts';
import { USAGE_ERROR } from '../exit.ts';
import { gradeKata } from '../grade-kata.ts';
import type { Kata } from '../kata.ts';
import { discoverKatas, loadKata } from '../kata.ts';
import {
  findRepositoryRoot,
  katasDirectory,
  matDirectory,
  solutionsDirectory,
} from '../paths.ts';
import { allInSequence } from '../sequence.ts';
import { miseEnvironment } from '../toolchain.ts';

/** Shared context for one grade run: where attempts live, and how to report. */
interface GradeRun {
  readonly attemptsRoot: string;
  readonly cache: CacheSession | undefined;
  readonly env: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly out: (text: string) => void;
  readonly requested: readonly string[];
  readonly root: string;
  readonly solutions: boolean;
}

export async function grade(argv: readonly string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      language: { multiple: true, short: 'l', type: 'string' },
      solutions: { type: 'boolean' },
    },
  });

  const shouldGradeSolutions = values.solutions ?? false;
  const root = findRepositoryRoot();
  const run: GradeRun = {
    attemptsRoot: shouldGradeSolutions
      ? solutionsDirectory(root)
      : matDirectory(root),
    // The grade cache memoises the practice loop against mat mtimes; it has no
    // meaning when grading canonical solutions, so skip it in --solutions mode.
    cache: shouldGradeSolutions ? undefined : openCache(root),
    env: await miseEnvironment(root),
    out: (text) => {
      process.stdout.write(text);
    },
    requested: values.language ?? [],
    root,
    solutions: shouldGradeSolutions,
  };

  const id = positionals[0];
  const code =
    id === undefined ? await gradeAll(run) : await gradeSingle(run, id);
  run.cache?.flush();
  return code;
}

async function gradeAll(run: GradeRun): Promise<number> {
  const { attemptsRoot, cache, env, out, requested, root, solutions } = run;
  const results = await discoverKatas(katasDirectory(root));
  const attempted = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== undefined)
    .filter((kata) =>
      existsSync(path.join(attemptsRoot, kata.chapter, kata.slug)),
    );

  if (attempted.length === 0) {
    process.stderr.write(
      solutions
        ? 'No solutions to grade.\n'
        : 'No attempts to grade; scaffold one with: dojo new <kata-id>\n',
    );
    return USAGE_ERROR;
  }

  let graded = 0;
  let failed = 0;
  await allInSequence(attempted, async (kata) => {
    const summary = await gradeKata(kata, root, {
      attemptsRoot,
      environment: env,
      requested,
      write: out,
    });
    if (summary.error !== undefined) {
      out(`${kata.id}: skipped (${summary.error})\n`);
      return;
    }
    graded += summary.graded;
    failed += summary.failed;
    if (summary.graded > 0) {
      cache?.record(kata.id, summary.failed === 0);
    }
  });
  const noun = solutions ? 'solution' : 'attempt';
  out(`\n${String(graded)} ${noun}(s) graded, ${String(failed)} failing.\n`);
  return failed > 0 ? 1 : 0;
}

async function gradeSingle(run: GradeRun, id: string): Promise<number> {
  const { attemptsRoot, cache, env, out, requested, root, solutions } = run;
  const result = await loadKata(katasDirectory(root), id);
  if (result === undefined) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === undefined) {
    process.stderr.write(`Kata "${id}" is invalid; run: dojo validate ${id}\n`);
    return 1;
  }

  const { kata } = result;
  const summary = await gradeKata(kata, root, {
    attemptsRoot,
    environment: env,
    requested,
    shouldNoteAbsent: true,
    write: out,
  });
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
    return USAGE_ERROR;
  }
  cache?.record(kata.id, summary.failed === 0);
  return summary.failed > 0 ? 1 : 0;
}

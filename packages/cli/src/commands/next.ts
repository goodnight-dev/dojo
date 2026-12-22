import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { openCache } from '../cache.ts';
import { gradeKata } from '../grade-kata.ts';
import type { Kata } from '../kata.ts';
import { discoverKatas } from '../kata.ts';
import { firstUnstarted, selectNext } from '../next.ts';
import { findRepositoryRoot, katasDirectory, matDirectory } from '../paths.ts';
import { scaffoldKata } from '../scaffold.ts';
import { miseEnvironment } from '../toolchain.ts';

type Writer = (text: string) => void;

const out: Writer = (text) => {
  process.stdout.write(text);
};

const silent: Writer = () => {
  // next only needs pass/fail, so the per-case grade report is discarded.
};

/**
 * Point at the next kata to work on. By default, walk katas in order and stop
 * at the first that is unstarted (scaffold it) or failing (carp and point
 * there). With --skip, scaffold the next kata with no mat attempt, moving past
 * work in progress. Grading is lazy, so katas past your frontier are not run.
 */
export async function next(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: { skip: { type: 'boolean' } },
  });
  const shouldSkip = values.skip ?? false;
  const root = findRepositoryRoot();

  const results = await discoverKatas(katasDirectory(root));
  const katas = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== undefined);
  const byId = new Map(katas.map((kata): [string, Kata] => [kata.id, kata]));
  const ids = katas.map((kata) => kata.id);
  const isStarted = (id: string): boolean =>
    existsSync(path.join(matDirectory(root), id));

  if (shouldSkip) {
    const started = new Set(ids.filter((id) => isStarted(id)));
    const target = firstUnstarted(ids, started);
    if (target === undefined) {
      out('Every kata is already started.\n');
      return 0;
    }
    return await scaffold(byId, target, root);
  }

  const cache = openCache(root);
  // Resolve the mise toolchain lazily: a full cache hit never grades, so it
  // never needs to shell out to mise.
  let environmentPromise:
    Promise<Readonly<NodeJS.ProcessEnv> | undefined> | undefined;
  const resolveEnvironment = async (): Promise<
    Readonly<NodeJS.ProcessEnv> | undefined
  > => {
    environmentPromise ??= miseEnvironment(root);
    return await environmentPromise;
  };
  const doesPass = async (id: string): Promise<boolean> => {
    const hit = cache.lookup(id);
    if (hit !== undefined) {
      out(`  ${hit.pass ? 'pass' : 'fail'}  ${id}  (cached)\n`);
      return hit.pass;
    }
    const kata = byId.get(id);
    if (kata === undefined) {
      return false;
    }
    const environment = await resolveEnvironment();
    const summary = await gradeKata(kata, root, {
      environment,
      requested: [],
      write: silent,
    });
    const didPass = summary.graded > 0 && summary.failed === 0;
    cache.record(id, didPass);
    out(`  ${didPass ? 'pass' : 'fail'}  ${id}\n`);
    return didPass;
  };

  const outcome = await selectNext(ids, isStarted, doesPass);
  cache.flush();
  if (outcome.kind === 'done') {
    out('Every attempt passes. Add katas, or dojo promote the ones to keep.\n');
    return 0;
  }
  if (outcome.kind === 'open') {
    out(`\nNot passing yet: ${outcome.id}\n`);
    out(`  grade it:   dojo grade ${outcome.id}\n`);
    out(`  or move on: dojo next --skip\n`);
    return 0;
  }
  return await scaffold(byId, outcome.id, root);
}

async function scaffold(
  byId: Readonly<ReadonlyMap<string, Kata>>,
  id: string,
  root: string,
): Promise<number> {
  const kata = byId.get(id);
  if (kata === undefined) {
    return 0;
  }
  const destinationDirectory = path.join(
    matDirectory(root),
    kata.chapter,
    kata.slug,
  );
  const result = await scaffoldKata(
    { id: kata.id, kind: kata.meta.kind, title: kata.meta.title },
    kata.meta.languages,
    { destinationDirectory },
  );
  out(`Next: ${id}  ${kata.meta.title}\n`);
  for (const entry of result.created) {
    out(`  created ${entry.language}\n`);
  }
  for (const entry of result.skipped) {
    out(`  exists  ${entry.language}\n`);
  }
  out(`\nSolve it in mat/${id}, then: dojo grade ${id}\n`);
  return 0;
}

import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { LoadedAcceptance } from '../acceptance.ts';
import { loadAcceptanceByKind } from '../acceptance.ts';
import { USAGE_ERROR } from '../exit.ts';
import { gradeAttemptByKind } from '../grade-kata.ts';
import type { AttemptReport } from '../grade.ts';
import type { Kata, Language } from '../kata.ts';
import { loadKata } from '../kata.ts';
import {
  findRepositoryRoot,
  katasDirectory,
  matDirectory,
  solutionsDirectory,
} from '../paths.ts';
import { copyPromotion } from '../promote.ts';
import { resolveLanguages } from '../scaffold.ts';
import { allInSequence } from '../sequence.ts';
import { miseEnvironment } from '../toolchain.ts';

/** What one language's promotion came to. */
type Outcome = 'failed' | 'promoted' | 'skipped';

/** A kata whose acceptance spec loaded, so its attempts can be graded. */
interface Promotable {
  readonly acceptance: LoadedAcceptance;
  readonly fixturesDirectory: string;
  readonly kata: Kata;
}

/** Everything a promotion needs beside the language. */
interface PromotionRun extends Promotable {
  readonly environment: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly id: string;
  readonly isExplicit: boolean;
  readonly isForced: boolean;
  readonly root: string;
}

export async function promote(argv: readonly string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      force: { type: 'boolean' },
      language: { multiple: true, short: 'l', type: 'string' },
    },
  });

  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write(
      'usage: dojo promote <kata-id> [--language <lang>] [--force]\n',
    );
    return USAGE_ERROR;
  }

  const root = findRepositoryRoot();
  const promotable = await loadPromotable(root, id);
  if (promotable === undefined) {
    return 1;
  }
  const requested = values.language ?? [];
  const selection = resolveLanguages(promotable.kata.meta.languages, requested);
  if (!selection.ok) {
    process.stderr.write(`error: ${selection.error}\n`);
    return USAGE_ERROR;
  }

  const run: PromotionRun = {
    ...promotable,
    environment: await miseEnvironment(root),
    id,
    isExplicit: requested.length > 0,
    isForced: values.force ?? false,
    root,
  };
  const outcomes = await allInSequence(
    selection.languages,
    async (language) => await promoteLanguage(run, language),
  );
  const failed = outcomes.filter((outcome) => outcome === 'failed').length;
  const promoted = outcomes.filter((outcome) => outcome === 'promoted').length;
  if (promoted === 0 && failed === 0) {
    process.stdout.write(`Nothing to promote for ${id}.\n`);
  }
  return failed > 0 ? 1 : 0;
}

function indent(detail: string): string {
  return `${detail
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n')}\n`;
}

/** Load a kata and its acceptance spec, or report why it cannot be graded. */
async function loadPromotable(
  root: string,
  id: string,
): Promise<Promotable | undefined> {
  const result = await loadKata(katasDirectory(root), id);
  if (result === undefined) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return undefined;
  }
  if (result.kata === undefined) {
    process.stderr.write(`Kata "${id}" is invalid; run: dojo validate ${id}\n`);
    return undefined;
  }
  const { kata } = result;
  const kataDirectory = path.join(
    katasDirectory(root),
    kata.chapter,
    kata.slug,
  );
  const { acceptance, errors } = await loadAcceptanceByKind(
    kataDirectory,
    kata.meta.kind,
  );
  if (acceptance === undefined || errors.length > 0) {
    process.stderr.write(`Kata "${id}" has an invalid acceptance spec:\n`);
    for (const message of errors) {
      process.stderr.write(`  - ${message}\n`);
    }
    return undefined;
  }
  return {
    acceptance,
    fixturesDirectory: path.join(kataDirectory, 'fixtures'),
    kata,
  };
}

/**
 * Grade one language's attempt and, if every case passes, copy it into
 * solutions/, reporting as it goes.
 */
async function promoteLanguage(
  run: PromotionRun,
  language: Language,
): Promise<Outcome> {
  const { id, kata, root } = run;
  const out = process.stdout;
  const attemptDirectory = path.join(
    matDirectory(root),
    kata.chapter,
    kata.slug,
    language,
  );
  if (!existsSync(attemptDirectory)) {
    out.write(`${id}  ${language}\n  no attempt in mat - skipped\n`);
    return run.isExplicit ? 'failed' : 'skipped';
  }

  const report = await gradeAttemptByKind(
    {
      directory: attemptDirectory,
      fixturesDirectory: run.fixturesDirectory,
      language,
    },
    run.acceptance,
    run.environment,
  );
  const passed = report.cases.filter((entry) => entry.status === 'pass').length;
  const total = report.cases.length;
  if (passed < total) {
    out.write(
      `${id}  ${language}\n  FAIL grade (${String(passed)}/${String(total)}) - not promoted\n`,
    );
    reportFailures(report);
    return 'failed';
  }

  const destinationDirectory = path.join(
    solutionsDirectory(root),
    kata.chapter,
    kata.slug,
    language,
  );
  if (existsSync(destinationDirectory)) {
    if (!run.isForced) {
      out.write(
        `${id}  ${language}\n  already in solutions (use --force to overwrite) - skipped\n`,
      );
      return 'skipped';
    }
    await rm(destinationDirectory, { force: true, recursive: true });
  }
  const { dropped, kept } = await copyPromotion(
    attemptDirectory,
    destinationDirectory,
  );
  out.write(
    `${id}  ${language}\n  promoted ${String(passed)}/${String(total)} -> solutions/${id}/${language}\n`,
  );
  out.write(`    kept:    ${kept.join(', ')}\n`);
  if (dropped.length > 0) {
    out.write(`    dropped: ${dropped.join(', ')}\n`);
  }
  return 'promoted';
}

/** Print what each failing case reports, indented under its language. */
function reportFailures(report: AttemptReport): void {
  for (const entry of report.cases) {
    if (entry.status === 'fail' && entry.detail !== undefined) {
      process.stdout.write(indent(entry.detail));
    }
  }
}

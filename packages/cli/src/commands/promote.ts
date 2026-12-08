import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadAcceptanceByKind } from '../acceptance.ts';
import { USAGE_ERROR } from '../exit.ts';
import { gradeAttemptByKind } from '../grade-kata.ts';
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
    return 1;
  }

  const requested = values.language ?? [];
  const selection = resolveLanguages(kata.meta.languages, requested);
  if (!selection.ok) {
    process.stderr.write(`error: ${selection.error}\n`);
    return USAGE_ERROR;
  }

  const fixturesDirectory = path.join(kataDirectory, 'fixtures');
  const toolchainEnvironment = await miseEnvironment(root);
  const isExplicit = requested.length > 0;
  const isForced = values.force ?? false;

  let promoted = 0;
  let failed = 0;
  await allInSequence(selection.languages, async (language) => {
    const out = process.stdout;
    const attemptDirectory = path.join(
      matDirectory(root),
      kata.chapter,
      kata.slug,
      language,
    );
    if (!existsSync(attemptDirectory)) {
      out.write(`${id}  ${language}\n  no attempt in mat - skipped\n`);
      if (isExplicit) {
        failed += 1;
      }
      return;
    }

    const report = await gradeAttemptByKind(
      acceptance,
      language,
      attemptDirectory,
      fixturesDirectory,
      toolchainEnvironment,
    );
    const passed = report.cases.filter(
      (entry) => entry.status === 'pass',
    ).length;
    const total = report.cases.length;
    if (passed < total) {
      out.write(
        `${id}  ${language}\n  FAIL grade (${String(passed)}/${String(total)}) - not promoted\n`,
      );
      for (const entry of report.cases) {
        if (entry.status === 'fail' && entry.detail !== undefined) {
          out.write(indent(entry.detail));
        }
      }
      failed += 1;
      return;
    }

    const destinationDirectory = path.join(
      solutionsDirectory(root),
      kata.chapter,
      kata.slug,
      language,
    );
    if (!isForced && existsSync(destinationDirectory)) {
      out.write(
        `${id}  ${language}\n  already in solutions (use --force to overwrite) - skipped\n`,
      );
      return;
    }
    if (existsSync(destinationDirectory)) {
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
    promoted += 1;
  });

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

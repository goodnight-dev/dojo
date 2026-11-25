import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { loadAcceptance } from '../acceptance.ts';
import { gradeAttempt } from '../grade.ts';
import { loadKata } from '../kata.ts';
import { findRepoRoot, katasDir, matDir, solutionsDir } from '../paths.ts';
import { copyPromotion } from '../promote.ts';
import { resolveLanguages } from '../scaffold.ts';
import { miseEnv } from '../toolchain.ts';

export async function promote(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      language: { type: 'string', short: 'l', multiple: true },
      force: { type: 'boolean' },
    },
    allowPositionals: true,
  });

  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write(
      'usage: dojo promote <kata-id> [--language <lang>] [--force]\n',
    );
    return 2;
  }

  const root = findRepoRoot();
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
      `Kata "${id}" is ${kata.meta.kind}; promote supports stdio katas.\n`,
    );
    return 2;
  }

  const kataDir = join(katasDir(root), kata.chapter, kata.slug);
  const { acceptance, errors } = await loadAcceptance(kataDir);
  if (acceptance === null || errors.length > 0) {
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
    return 2;
  }

  const fixturesDir = join(kataDir, 'fixtures');
  const toolchainEnv = (await miseEnv(root)) ?? undefined;
  const explicit = requested.length > 0;
  const force = values.force ?? false;

  let promoted = 0;
  let failed = 0;
  for (const language of selection.languages) {
    const out = process.stdout;
    const attemptDir = join(matDir(root), kata.chapter, kata.slug, language);
    if (!existsSync(attemptDir)) {
      out.write(`${id}  ${language}\n  no attempt in mat - skipped\n`);
      if (explicit) {
        failed += 1;
      }
      continue;
    }

    const report = await gradeAttempt(
      language,
      attemptDir,
      fixturesDir,
      acceptance,
      undefined,
      toolchainEnv,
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
      continue;
    }

    const destDir = join(solutionsDir(root), kata.chapter, kata.slug, language);
    if (existsSync(destDir) && !force) {
      out.write(
        `${id}  ${language}\n  already in solutions (use --force to overwrite) - skipped\n`,
      );
      continue;
    }
    if (existsSync(destDir)) {
      await rm(destDir, { recursive: true, force: true });
    }
    const { kept, dropped } = await copyPromotion(attemptDir, destDir);
    out.write(
      `${id}  ${language}\n  promoted ${String(passed)}/${String(total)} -> solutions/${id}/${language}\n`,
    );
    out.write(`    kept:    ${kept.join(', ')}\n`);
    if (dropped.length > 0) {
      out.write(`    dropped: ${dropped.join(', ')}\n`);
    }
    promoted += 1;
  }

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

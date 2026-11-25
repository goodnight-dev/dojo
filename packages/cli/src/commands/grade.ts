import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { loadAcceptance } from '../acceptance.ts';
import { gradeAttempt } from '../grade.ts';
import type { AttemptReport } from '../grade.ts';
import { loadKata } from '../kata.ts';
import { findRepoRoot, katasDir, matDir } from '../paths.ts';
import { resolveLanguages } from '../scaffold.ts';
import { miseEnv } from '../toolchain.ts';

export async function grade(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      language: { type: 'string', short: 'l', multiple: true },
    },
    allowPositionals: true,
  });

  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write('usage: dojo grade <kata-id> [--language <lang>]\n');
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
      `Kata "${id}" is ${kata.meta.kind}; grade supports stdio katas.\n`,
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

  const selection = resolveLanguages(
    kata.meta.languages,
    values.language ?? [],
  );
  if (!selection.ok) {
    process.stderr.write(`error: ${selection.error}\n`);
    return 2;
  }

  const fixturesDir = join(kataDir, 'fixtures');
  const toolchainEnv = (await miseEnv(root)) ?? undefined;
  let graded = 0;
  let failed = 0;
  for (const language of selection.languages) {
    const solutionDir = join(matDir(root), kata.chapter, kata.slug, language);
    if (!existsSync(solutionDir)) {
      process.stdout.write(
        `${language}: no attempt (run: dojo new ${id} -l ${language})\n`,
      );
      continue;
    }
    const report = await gradeAttempt(
      language,
      solutionDir,
      fixturesDir,
      acceptance,
      undefined,
      toolchainEnv,
    );
    printReport(id, report);
    graded += 1;
    if (report.cases.some((entry) => entry.status === 'fail')) {
      failed += 1;
    }
  }

  if (graded === 0) {
    process.stderr.write(`No attempts to grade; run: dojo new ${id}\n`);
    return 2;
  }
  return failed > 0 ? 1 : 0;
}

function printReport(id: string, report: AttemptReport): void {
  const out = process.stdout;
  out.write(`${id}  ${report.language}\n`);
  let passed = 0;
  for (const entry of report.cases) {
    if (entry.status === 'pass') {
      passed += 1;
      out.write(`  PASS  ${entry.name}\n`);
    } else {
      out.write(`  FAIL  ${entry.name}\n`);
      if (entry.detail !== undefined) {
        out.write(indent(entry.detail));
      }
    }
  }
  out.write(`  ${String(passed)}/${String(report.cases.length)} passed\n`);
}

function indent(detail: string): string {
  return `${detail
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n')}\n`;
}

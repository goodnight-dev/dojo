import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { LoadedAcceptance } from './acceptance.ts';
import type { AttemptReport } from './grade.ts';
import type { Kata, Language } from './kata.ts';

import { loadAcceptanceByKind } from './acceptance.ts';
import { gradeAttempt } from './grade.ts';
import { gradeHttpAttempt } from './httpGrade.ts';
import { katasDir, matDir } from './paths.ts';
import { resolveLanguages } from './scaffold.ts';

export interface GradeSummary {
  readonly error?: string;
  readonly failed: number;
  readonly graded: number;
}

/** Grade one attempt with the grader for its acceptance kind. */
export function gradeAttemptByKind(
  acceptance: LoadedAcceptance,
  language: Language,
  attemptDir: string,
  fixturesDir: string,
  env: NodeJS.ProcessEnv | undefined,
): Promise<AttemptReport> {
  if (acceptance.kind === 'http') {
    return gradeHttpAttempt(
      language,
      attemptDir,
      fixturesDir,
      acceptance.spec,
      {
        ...(env !== undefined ? { env } : {}),
      },
    );
  }
  return gradeAttempt(
    language,
    attemptDir,
    fixturesDir,
    acceptance.spec,
    undefined,
    env,
  );
}

/**
 * Grade one kata's attempts against its acceptance spec, printing a per-language
 * report. Attempts are read from `attemptsRoot` (the mat dir by default; the
 * solutions dir when verifying canonical answers). Absent languages are noted
 * only when `noteAbsent` is set (helpful for a single explicit kata, noise when
 * grading everything).
 */
export async function gradeKata(
  kata: Kata,
  root: string,
  requested: readonly string[],
  env: NodeJS.ProcessEnv | undefined,
  write: (text: string) => void,
  noteAbsent: boolean,
  attemptsRoot: string = matDir(root),
): Promise<GradeSummary> {
  const kataDir = join(katasDir(root), kata.chapter, kata.slug);
  const { acceptance, errors } = await loadAcceptanceByKind(
    kataDir,
    kata.meta.kind,
  );
  if (acceptance === null || errors.length > 0) {
    return { error: `invalid acceptance spec`, failed: 0, graded: 0 };
  }

  const selection = resolveLanguages(kata.meta.languages, requested);
  if (!selection.ok) {
    return { error: selection.error, failed: 0, graded: 0 };
  }

  const fixturesDir = join(kataDir, 'fixtures');
  let graded = 0;
  let failed = 0;
  for (const language of selection.languages) {
    const attemptDir = join(attemptsRoot, kata.chapter, kata.slug, language);
    if (!existsSync(attemptDir)) {
      if (noteAbsent) {
        write(
          `${language}: no attempt (run: dojo new ${kata.id} -l ${language})\n`,
        );
      }
      continue;
    }
    const report = await gradeAttemptByKind(
      acceptance,
      language,
      attemptDir,
      fixturesDir,
      env,
    );
    writeReport(kata.id, report, write);
    graded += 1;
    if (report.cases.some((entry) => entry.status === 'fail')) {
      failed += 1;
    }
  }
  return { failed, graded };
}

function indent(detail: string): string {
  return `${detail
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n')}\n`;
}

function writeReport(
  id: string,
  report: AttemptReport,
  write: (text: string) => void,
): void {
  write(`${id}  ${report.language}\n`);
  let passed = 0;
  for (const entry of report.cases) {
    if (entry.status === 'pass') {
      passed += 1;
      write(`  PASS  ${entry.name}\n`);
    } else {
      write(`  FAIL  ${entry.name}\n`);
      if (entry.detail !== undefined) {
        write(indent(entry.detail));
      }
    }
  }
  write(`  ${String(passed)}/${String(report.cases.length)} passed\n`);
}

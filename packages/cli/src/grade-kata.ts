import { existsSync } from 'node:fs';
import path from 'node:path';

import type { LoadedAcceptance } from './acceptance.ts';
import { loadAcceptanceByKind } from './acceptance.ts';
import type { Attempt, AttemptReport } from './grade.ts';
import { gradeAttempt } from './grade.ts';
import { gradeHttpAttempt } from './http-grade.ts';
import type { Kata } from './kata.ts';
import { katasDirectory, matDirectory } from './paths.ts';
import { resolveLanguages } from './scaffold.ts';
import { allInSequence } from './sequence.ts';

/** Which attempts of a kata to grade, and where the report goes. */
export interface GradeKataOptions {
  /** The directory the attempts are in: the mat directory unless given. */
  readonly attemptsRoot?: string;
  readonly environment?: Readonly<NodeJS.ProcessEnv> | undefined;
  /** The languages to grade; every language the kata has when empty. */
  readonly requested: readonly string[];
  /** Whether to note each language with no attempt. */
  readonly shouldNoteAbsent?: boolean;
  readonly write: (text: string) => void;
}

export interface GradeSummary {
  readonly error?: string;
  readonly failed: number;
  readonly graded: number;
}

/** Grade one attempt with the grader for its acceptance kind. */
export async function gradeAttemptByKind(
  attempt: Attempt,
  acceptance: LoadedAcceptance,
  environment: Readonly<NodeJS.ProcessEnv> | undefined,
): Promise<AttemptReport> {
  if (acceptance.kind === 'http') {
    return await gradeHttpAttempt(attempt, acceptance.spec, {
      ...(environment !== undefined && { env: environment }),
    });
  }
  return await gradeAttempt(attempt, acceptance.spec, { environment });
}

/**
 * Grade one kata's attempts against its acceptance spec, printing a
 * per-language report. Attempts are read from `attemptsRoot` (the mat dir by
 * default; the solutions dir when verifying canonical answers). Absent
 * languages are noted only when `shouldNoteAbsent` is set (helpful for a single
 * explicit kata, noise when grading everything).
 */
export async function gradeKata(
  kata: Kata,
  root: string,
  {
    attemptsRoot = matDirectory(root),
    environment,
    requested,
    shouldNoteAbsent = false,
    write,
  }: GradeKataOptions,
): Promise<GradeSummary> {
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
    return { error: `invalid acceptance spec`, failed: 0, graded: 0 };
  }

  const selection = resolveLanguages(kata.meta.languages, requested);
  if (!selection.ok) {
    return { error: selection.error, failed: 0, graded: 0 };
  }

  const fixturesDirectory = path.join(kataDirectory, 'fixtures');
  let graded = 0;
  let failed = 0;
  await allInSequence(selection.languages, async (language) => {
    const attemptDirectory = path.join(
      attemptsRoot,
      kata.chapter,
      kata.slug,
      language,
    );
    if (!existsSync(attemptDirectory)) {
      if (shouldNoteAbsent) {
        write(
          `${language}: no attempt (run: dojo new ${kata.id} -l ${language})\n`,
        );
      }
      return;
    }
    const report = await gradeAttemptByKind(
      { directory: attemptDirectory, fixturesDirectory, language },
      acceptance,
      environment,
    );
    writeReport(kata.id, report, write);
    graded += 1;
    if (report.cases.some((entry) => entry.status === 'fail')) {
      failed += 1;
    }
  });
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

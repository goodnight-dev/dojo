import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

/** Remove every mat attempt, preserving the directory and its .gitkeep. */
export function cleanMat(matPath: string): void {
  if (!existsSync(matPath)) {
    return;
  }
  for (const name of readdirSync(matPath)) {
    if (name === '.gitkeep') {
      continue;
    }
    rmSync(path.join(matPath, name), { force: true, recursive: true });
  }
}

/**
 * Remove a single kata's mat attempt, pruning the chapter directory when it is
 * left empty. Returns whether anything was removed.
 */
export function didCleanAttempt(matPath: string, id: string): boolean {
  const target = path.join(matPath, id);
  if (!existsSync(target)) {
    return false;
  }
  rmSync(target, { force: true, recursive: true });
  const chapter = path.dirname(target);
  if (
    chapter !== matPath &&
    existsSync(chapter) &&
    readdirSync(chapter).length === 0
  ) {
    rmSync(chapter, { force: true, recursive: true });
  }
  return true;
}

/** An answer counts as yes only when it is exactly y or yes (any case). */
export function isAffirmative(answer: string): boolean {
  return /^y(?:es)?$/u.test(answer.trim().toLowerCase());
}

/** Attempt ids (`chapter/kata`) present in mat, ignoring the .gitkeep sentinel. */
export function listAttempts(matPath: string): string[] {
  if (!existsSync(matPath)) {
    return [];
  }
  const ids: string[] = [];
  const chapters = readdirSync(matPath, { withFileTypes: true });
  for (const chapter of chapters) {
    if (!chapter.isDirectory()) {
      continue;
    }
    const chapterPath = path.join(matPath, chapter.name);
    const katas = readdirSync(chapterPath, { withFileTypes: true });
    for (const kata of katas) {
      if (kata.isDirectory()) {
        ids.push(`${chapter.name}/${kata.name}`);
      }
    }
  }
  return ids;
}

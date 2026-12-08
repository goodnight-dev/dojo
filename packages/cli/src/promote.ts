import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ALWAYS_KEEP = new Set([
  'package.json',
  'solution.pl',
  'solution.py',
  'solution.ts',
  'tsconfig.json',
]);

export interface PromotionResult {
  readonly dropped: readonly string[];
  readonly kept: readonly string[];
}

/**
 * Decide whether a scaffolded file earns a place in solutions/. Entrypoints and
 * load-bearing config are always kept; a manifest that declares nothing (a
 * cpanfile with no requires, a pyproject with no dependencies) is dropped as
 * dead weight. Anything unrecognized is kept, so a solver's own additions are
 * never silently lost.
 */
export function carriesContent(name: string, contents: string): boolean {
  if (ALWAYS_KEEP.has(name)) {
    return true;
  }
  if (name === 'cpanfile') {
    return hasCpanfileRequires(contents);
  }
  if (name === 'pyproject.toml') {
    return hasPyprojectDependencies(contents);
  }
  return true;
}

/**
 * Copy an attempt directory into solutions/, keeping only the files that carry
 * weight. The caller is responsible for clearing an existing destination first.
 */
export async function copyPromotion(
  srcDir: string,
  destDir: string,
): Promise<PromotionResult> {
  const entries = await readdir(srcDir, { withFileTypes: true });
  const kept: string[] = [];
  const dropped: string[] = [];
  await mkdir(destDir, { recursive: true });
  for (const entry of entries) {
    const src = join(srcDir, entry.name);
    const dest = join(destDir, entry.name);
    if (entry.isDirectory()) {
      await cp(src, dest, { recursive: true });
      kept.push(`${entry.name}/`);
      continue;
    }
    const buffer = await readFile(src);
    if (carriesContent(entry.name, buffer.toString('utf8'))) {
      await writeFile(dest, buffer);
      kept.push(entry.name);
    } else {
      dropped.push(entry.name);
    }
  }
  return { dropped, kept };
}

function hasCpanfileRequires(contents: string): boolean {
  return /^[ \t]*requires\b/mu.test(contents);
}

function hasPyprojectDependencies(contents: string): boolean {
  const match = /dependencies\s*=\s*\[([^\]]*)\]/u.exec(contents);
  if (match === null) {
    // Not the scaffold shape; keep it rather than guess what it declares.
    return true;
  }
  return /["']/u.test(match[1] ?? '');
}

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Walk up from `start` until a directory containing the workspace marker
 * (pnpm-workspace.yaml) is found. That directory is the repository root.
 */
export function findRepoRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        'Could not locate the repository root (no pnpm-workspace.yaml found).',
      );
    }
    dir = parent;
  }
}

export function katasDir(root: string = findRepoRoot()): string {
  return join(root, 'katas');
}

export function matDir(root: string = findRepoRoot()): string {
  return join(root, 'mat');
}

export function solutionsDir(root: string = findRepoRoot()): string {
  return join(root, 'solutions');
}

export function stateFile(root: string = findRepoRoot()): string {
  return join(root, '.dojo', 'state.json');
}

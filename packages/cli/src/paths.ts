import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Walk up from `start` until a directory containing the workspace marker
 * (pnpm-workspace.yaml) is found. That directory is the repository root.
 */
export function findRepositoryRoot(start: string = process.cwd()): string {
  let directory = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(directory, 'pnpm-workspace.yaml'))) {
      return directory;
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      throw new Error(
        'Could not locate the repository root (no pnpm-workspace.yaml found).',
      );
    }
    directory = parent;
  }
}

export function katasDirectory(root: string = findRepositoryRoot()): string {
  return path.join(root, 'katas');
}

export function matDirectory(root: string = findRepositoryRoot()): string {
  return path.join(root, 'mat');
}

export function solutionsDirectory(
  root: string = findRepositoryRoot(),
): string {
  return path.join(root, 'solutions');
}

export function stateFile(root: string = findRepositoryRoot()): string {
  return path.join(root, '.dojo', 'state.json');
}

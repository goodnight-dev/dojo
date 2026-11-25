import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { findRepoRoot } from './paths.ts';
import { runProcess } from './process.ts';
import type { RunOutcome } from './process.ts';

const TIMEOUT_MS = 300_000;

const PERL_EXTENSIONS = ['.pl', '.pm', '.t', '.psgi'];
const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  'local',
  '.carton',
  'dist',
  'coverage',
  '.ruff_cache',
  '.mypy_cache',
  '.pnpm-store',
]);

export type Mode = 'lint' | 'format';

export interface Task {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
}

/**
 * Build the ordered tool tasks for a mode. Perl tools are included only when
 * the repo actually contains Perl files.
 */
export function buildTasks(
  mode: Mode,
  perlFiles: readonly string[],
): readonly Task[] {
  if (mode === 'format') {
    return [
      {
        label: 'prettier',
        command: 'pnpm',
        args: ['exec', 'prettier', '--write', '.'],
      },
      {
        label: 'ruff format',
        command: 'uv',
        args: ['run', 'ruff', 'format', '.'],
      },
      ...perlTasks('perltidy', ['perltidy', '-b', '-bext=/'], perlFiles),
    ];
  }
  return [
    { label: 'eslint', command: 'pnpm', args: ['exec', 'eslint', '.'] },
    { label: 'ruff check', command: 'uv', args: ['run', 'ruff', 'check', '.'] },
    ...perlTasks(
      'perlcritic',
      ['perlcritic', '--profile', '.perlcriticrc'],
      perlFiles,
    ),
  ];
}

function perlTasks(
  label: string,
  tool: readonly string[],
  perlFiles: readonly string[],
): readonly Task[] {
  if (perlFiles.length === 0) {
    return [];
  }
  return [
    {
      label,
      command: 'mise',
      args: ['exec', '--', 'carton', 'exec', '--', ...tool, ...perlFiles],
    },
  ];
}

/** Run each task in order, print its result, and return a process exit code. */
export async function runTasks(
  tasks: readonly Task[],
  run: (task: Task) => Promise<RunOutcome>,
  report: (text: string) => void,
): Promise<number> {
  let failed = 0;
  for (const task of tasks) {
    const outcome = await run(task);
    const ok =
      outcome.spawnError === undefined &&
      !outcome.timedOut &&
      outcome.code === 0;
    report(`${ok ? 'ok  ' : 'FAIL'} ${task.label}\n`);
    if (outcome.spawnError !== undefined) {
      report(`      could not run: ${outcome.spawnError}\n`);
    } else if (outcome.timedOut) {
      report('      timed out\n');
    }
    const detail = Buffer.concat([outcome.stdout, outcome.stderr])
      .toString('utf8')
      .trim();
    if (detail !== '') {
      report(`${indent(detail)}\n`);
    }
    if (!ok) {
      failed += 1;
    }
  }
  report(
    failed === 0
      ? `\nAll ${String(tasks.length)} task(s) passed.\n`
      : `\n${String(failed)} of ${String(tasks.length)} task(s) failed.\n`,
  );
  return failed > 0 ? 1 : 0;
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n');
}

/** Find the repo's Perl source files, skipping vendored directories. */
export async function findPerlFiles(root: string): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(root, found);
  return found;
}

async function walk(dir: string, found: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) {
        await walk(join(dir, entry.name), found);
      }
    } else if (PERL_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      found.push(join(dir, entry.name));
    }
  }
}

/** Resolve the repo, discover Perl files, and run the mode's tasks. */
export async function runToolchain(mode: Mode): Promise<number> {
  const root = findRepoRoot();
  const perlFiles = await findPerlFiles(root);
  return runTasks(
    buildTasks(mode, perlFiles),
    (task) =>
      runProcess(task.command, task.args, {
        cwd: root,
        input: undefined,
        timeoutMs: TIMEOUT_MS,
      }),
    (text) => {
      process.stdout.write(text);
    },
  );
}

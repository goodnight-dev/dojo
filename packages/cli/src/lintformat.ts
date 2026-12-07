import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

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
  // Local tool state, including git worktrees that are full checkouts of this
  // repository.
  '.claude',
  // Local planning notes, which git ignores.
  '.planning',
  // Temporary output, which git ignores.
  '.tmp',
]);

export type Mode = 'lint' | 'format';

export interface Task {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
}

/** Source targets discovered under the repo, grouped by toolchain. */
export interface Targets {
  readonly perlFiles: readonly string[];
  readonly tsProjects: readonly string[];
  readonly pyFiles: readonly string[];
}

/**
 * Build the ordered tool tasks for a mode. `lint` both lints and type-checks the
 * type-checkable languages: ESLint + tsc for TypeScript, Ruff + mypy for Python,
 * perlcritic for Perl. `format` runs the writing formatters. Per-language tasks
 * appear only when the repo actually contains matching sources.
 */
export function buildTasks(mode: Mode, targets: Targets): readonly Task[] {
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
      ...perlTasks(
        'perltidy',
        ['perltidy', '-b', '-bext=/'],
        targets.perlFiles,
      ),
    ];
  }
  return [
    {
      label: 'eslint',
      command: 'pnpm',
      args: ['exec', 'eslint', '--max-warnings', '0', '.'],
    },
    ...targets.tsProjects.map(tscTask),
    { label: 'ruff check', command: 'uv', args: ['run', 'ruff', 'check', '.'] },
    ...targets.pyFiles.map(mypyTask),
    ...perlTasks(
      'perlcritic',
      ['perlcritic', '--profile', '.perlcriticrc'],
      targets.perlFiles,
    ),
  ];
}

/** Type-check one TypeScript project without emitting. */
function tscTask(project: string): Task {
  return {
    label: `tsc ${project}`,
    command: 'pnpm',
    args: ['exec', 'tsc', '--noEmit', '--project', project],
  };
}

/** Type-check one Python file. Run per file so same-named scripts don't clash. */
function mypyTask(file: string): Task {
  return {
    label: `mypy ${file}`,
    command: 'uv',
    args: ['run', 'mypy', file],
  };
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

/** Discover the repo's lint/type-check targets, skipping vendored directories. */
export async function findTargets(root: string): Promise<Targets> {
  const perlFiles: string[] = [];
  const tsProjects: string[] = [];
  const pyFiles: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) {
          await walk(full);
        }
      } else if (entry.name === 'tsconfig.json') {
        tsProjects.push(relative(root, full));
      } else if (entry.name.endsWith('.py')) {
        pyFiles.push(relative(root, full));
      } else if (PERL_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
        perlFiles.push(relative(root, full));
      }
    }
  };
  await walk(root);
  return { perlFiles, tsProjects, pyFiles };
}

/** Resolve the repo, discover targets, and run the mode's tasks. */
export async function runToolchain(mode: Mode): Promise<number> {
  const root = findRepoRoot();
  const targets = await findTargets(root);
  return runTasks(
    buildTasks(mode, targets),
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

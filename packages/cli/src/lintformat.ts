import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { findRepositoryRoot } from './paths.ts';
import type { RunOutcome } from './process.ts';
import { runProcess } from './process.ts';
import { allInSequence } from './sequence.ts';

const TIMEOUT_MS = 300_000;

const PERL_EXTENSIONS = ['.pl', '.pm', '.t', '.psgi'];
const EXCLUDED_DIRS = new Set([
  '.carton',
  // Local tool state, including git worktrees that are full checkouts of this
  // repository.
  '.claude',
  '.git',
  '.mypy_cache',
  // Local planning notes, which git ignores.
  '.planning',
  '.pnpm-store',
  '.ruff_cache',
  // Temporary output, which git ignores.
  '.tmp',
  '.venv',
  'coverage',
  'dist',
  'local',
  'node_modules',
]);

export type Mode = 'format' | 'lint';

/** Source targets discovered under the repo, grouped by toolchain. */
export interface Targets {
  readonly perlFiles: readonly string[];
  readonly pyFiles: readonly string[];
  readonly tsProjects: readonly string[];
}

export interface Task {
  readonly args: readonly string[];
  readonly command: string;
  readonly label: string;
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
        args: ['exec', 'prettier', '--write', '.'],
        command: 'pnpm',
        label: 'prettier',
      },
      {
        args: ['run', 'ruff', 'format', '.'],
        command: 'uv',
        label: 'ruff format',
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
      args: ['exec', 'eslint', '--max-warnings', '0', '.'],
      command: 'pnpm',
      label: 'eslint',
    },
    ...targets.tsProjects.map((project) => tscTask(project)),
    { args: ['run', 'ruff', 'check', '.'], command: 'uv', label: 'ruff check' },
    ...targets.pyFiles.map((file) => mypyTask(file)),
    ...perlTasks(
      'perlcritic',
      ['perlcritic', '--profile', '.perlcriticrc'],
      targets.perlFiles,
    ),
  ];
}

/** Discover the repo's lint/type-check targets, skipping vendored directories. */
export async function findTargets(root: string): Promise<Targets> {
  const perlFiles: string[] = [];
  const tsProjects: string[] = [];
  const pyFiles: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    await allInSequence(entries, async (entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) {
          await walk(full);
        }
      } else if (entry.name === 'tsconfig.json') {
        tsProjects.push(path.relative(root, full));
      } else if (entry.name.endsWith('.py')) {
        pyFiles.push(path.relative(root, full));
      } else if (
        PERL_EXTENSIONS.some((extension) => entry.name.endsWith(extension))
      ) {
        perlFiles.push(path.relative(root, full));
      }
    });
  };
  await walk(root);
  return { perlFiles, pyFiles, tsProjects };
}

/** Run each task in order, print its result, and return a process exit code. */
export async function runTasks(
  tasks: readonly Task[],
  run: (task: Task) => Promise<RunOutcome>,
  report: (text: string) => void,
): Promise<number> {
  let failed = 0;
  await allInSequence(tasks, async (task) => {
    const outcome = await run(task);
    const didSucceed =
      outcome.spawnError === undefined &&
      !outcome.timedOut &&
      outcome.code === 0;
    report(`${didSucceed ? 'ok  ' : 'FAIL'} ${task.label}\n`);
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
    if (!didSucceed) {
      failed += 1;
    }
  });
  report(
    failed === 0
      ? `\nAll ${String(tasks.length)} task(s) passed.\n`
      : `\n${String(failed)} of ${String(tasks.length)} task(s) failed.\n`,
  );
  return failed > 0 ? 1 : 0;
}

/** Resolve the repo, discover targets, and run the mode's tasks. */
export async function runToolchain(mode: Mode): Promise<number> {
  const root = findRepositoryRoot();
  const targets = await findTargets(root);
  return await runTasks(
    buildTasks(mode, targets),
    async (task) =>
      await runProcess(task.command, task.args, {
        cwd: root,
        input: undefined,
        timeoutMs: TIMEOUT_MS,
      }),
    (text) => {
      process.stdout.write(text);
    },
  );
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n');
}

/** Type-check one Python file. Run per file so same-named scripts don't clash. */
function mypyTask(file: string): Task {
  return {
    args: ['run', 'mypy', file],
    command: 'uv',
    label: `mypy ${file}`,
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
      args: ['exec', '--', 'carton', 'exec', '--', ...tool, ...perlFiles],
      command: 'mise',
      label,
    },
  ];
}

/** Type-check one TypeScript project without emitting. */
function tscTask(project: string): Task {
  return {
    args: ['exec', 'tsc', '--noEmit', '--project', project],
    command: 'pnpm',
    label: `tsc ${project}`,
  };
}

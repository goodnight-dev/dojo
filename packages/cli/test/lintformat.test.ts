import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { Targets, Task } from '../src/lintformat.ts';
import { buildTasks, findTargets, runTasks } from '../src/lintformat.ts';
import type { RunOutcome } from '../src/process.ts';

function outcome(code: number | undefined): RunOutcome {
  return {
    code,
    stderr: Buffer.alloc(0),
    stdout: Buffer.alloc(0),
    timedOut: false,
  };
}

describe('buildTasks', () => {
  const empty: Targets = { perlFiles: [], pyFiles: [], tsProjects: [] };

  it('lint runs just eslint and ruff when there are no typed sources', () => {
    expect(buildTasks('lint', empty).map((task) => task.label)).toStrictEqual([
      'eslint',
      'ruff check',
    ]);
  });

  it('lint runs eslint with no warnings allowed', () => {
    const eslint = buildTasks('lint', empty).find(
      (task) => task.label === 'eslint',
    );
    expect(eslint?.command).toBe('pnpm');
    expect(eslint?.args).toStrictEqual([
      'exec',
      'eslint',
      '--max-warnings',
      '0',
      '.',
    ]);
  });

  it('lint adds a tsc task per project and a mypy task per file', () => {
    const tasks = buildTasks('lint', {
      perlFiles: [],
      pyFiles: ['solutions/x/python/solution.py'],
      tsProjects: ['packages/cli/tsconfig.json'],
    });
    const labels = tasks.map((task) => task.label);
    expect(labels).toContain('tsc packages/cli/tsconfig.json');
    expect(labels).toContain('mypy solutions/x/python/solution.py');

    const tsc = tasks.find((task) => task.label.startsWith('tsc'));
    expect(tsc?.command).toBe('pnpm');
    expect(tsc?.args).toStrictEqual(
      expect.arrayContaining(['--noEmit', '--project']),
    );

    const mypy = tasks.find((task) => task.label.startsWith('mypy'));
    expect(mypy?.command).toBe('uv');
    expect(mypy?.args).toContain('mypy');
  });

  it('includes perlcritic only with perl files', () => {
    const withPerl = buildTasks('lint', {
      ...empty,
      perlFiles: ['mat/01/perl/solution.pl'],
    });
    const perlcritic = withPerl.find((task) => task.label === 'perlcritic');
    expect(perlcritic?.command).toBe('mise');
    expect(perlcritic?.args).toContain('perlcritic');
    expect(perlcritic?.args).toContain('mat/01/perl/solution.pl');
  });

  it('format runs the writing formatters', () => {
    const tasks = buildTasks('format', { ...empty, perlFiles: ['a.pl'] });
    expect(tasks.map((task) => task.label)).toStrictEqual([
      'prettier',
      'ruff format',
      'perltidy',
    ]);
    expect(tasks.find((task) => task.label === 'perltidy')?.args).toContain(
      '-b',
    );
  });
});

describe('runTasks', () => {
  type Run = (task: Task) => Promise<RunOutcome>;

  const tasks: readonly Task[] = [
    { args: [], command: 'x', label: 'a' },
    { args: [], command: 'y', label: 'b' },
  ];

  it('passes when every task exits zero', async () => {
    let out = '';
    const code = await runTasks(
      tasks,
      vi.fn<Run>().mockResolvedValue(outcome(0)),
      (text) => {
        out += text;
      },
    );
    expect(code).toBe(0);
    expect(out).toContain('ok');
    expect(out).toContain('passed');
  });

  it('fails when any task exits nonzero', async () => {
    let out = '';
    const code = await runTasks(
      tasks,
      vi
        .fn<Run>()
        .mockResolvedValueOnce(outcome(0))
        .mockResolvedValueOnce(outcome(1)),
      (text) => {
        out += text;
      },
    );
    expect(code).toBe(1);
    expect(out).toContain('FAIL b');
  });
});

/** Write a TypeScript project, a Python file, and a Perl file in `mat/`. */
function writeSources(directory: string): void {
  const mat = path.join(directory, 'mat');
  mkdirSync(mat, { recursive: true });
  writeFileSync(path.join(mat, 'tsconfig.json'), '{}\n');
  writeFileSync(path.join(mat, 'solution.py'), '');
  writeFileSync(path.join(mat, 'solution.pl'), '');
}

describe('findTargets', () => {
  it('skips .claude/, .planning/, and .tmp/ but still walks mat/', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dojo-targets-'));
    try {
      writeSources(root);
      writeSources(path.join(root, '.claude', 'worktrees', 'x'));
      writeSources(path.join(root, '.planning'));
      writeSources(path.join(root, '.tmp'));
      await expect(findTargets(root)).resolves.toStrictEqual({
        perlFiles: ['mat/solution.pl'],
        pyFiles: ['mat/solution.py'],
        tsProjects: ['mat/tsconfig.json'],
      });
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});

import { describe, expect, it } from 'vitest';

import type { Task } from '../src/lintformat.ts';
import { buildTasks, runTasks } from '../src/lintformat.ts';
import type { RunOutcome } from '../src/process.ts';

function outcome(code: number | null): RunOutcome {
  return {
    code,
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    timedOut: false,
  };
}

describe('buildTasks', () => {
  it('lint runs eslint and ruff, perlcritic only with perl files', () => {
    expect(buildTasks('lint', []).map((task) => task.label)).toEqual([
      'eslint',
      'ruff check',
    ]);
    const withPerl = buildTasks('lint', ['mat/01/perl/solution.pl']);
    const perlcritic = withPerl.find((task) => task.label === 'perlcritic');
    expect(perlcritic?.command).toBe('mise');
    expect(perlcritic?.args).toContain('perlcritic');
    expect(perlcritic?.args).toContain('mat/01/perl/solution.pl');
  });

  it('format runs the writing formatters', () => {
    const tasks = buildTasks('format', ['a.pl']);
    expect(tasks.map((task) => task.label)).toEqual([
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
  const tasks: readonly Task[] = [
    { label: 'a', command: 'x', args: [] },
    { label: 'b', command: 'y', args: [] },
  ];

  it('passes when every task exits zero', async () => {
    let out = '';
    const code = await runTasks(
      tasks,
      () => Promise.resolve(outcome(0)),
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
      (task) => Promise.resolve(outcome(task.label === 'b' ? 1 : 0)),
      (text) => {
        out += text;
      },
    );
    expect(code).toBe(1);
    expect(out).toContain('FAIL b');
  });
});

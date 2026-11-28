import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Acceptance, Mode } from '../src/acceptance.ts';
import {
  RUNNERS,
  evaluate,
  gradeAttempt,
  resolveCommand,
} from '../src/grade.ts';
import type { RunOutcome } from '../src/process.ts';

function outcome(partial: Partial<RunOutcome>): RunOutcome {
  return {
    code: 0,
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    timedOut: false,
    ...partial,
  };
}

describe('evaluate', () => {
  it('passes when stdout matches and the exit code is zero', () => {
    const result = evaluate(
      { name: 'basic' },
      Buffer.from('hi\n'),
      outcome({ stdout: Buffer.from('hi\n') }),
    );
    expect(result.status).toBe('pass');
  });

  it('fails a zero-exit case on a nonzero exit code', () => {
    const result = evaluate(
      { name: 'basic' },
      Buffer.alloc(0),
      outcome({ code: 1 }),
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected exit 0, got 1');
  });

  it('passes an error case that is expected to fail', () => {
    const result = evaluate(
      { name: 'no-arg', exit: 'nonzero' },
      Buffer.alloc(0),
      outcome({ code: 1, stdout: Buffer.alloc(0) }),
    );
    expect(result.status).toBe('pass');
  });

  it('fails an error case that unexpectedly succeeds', () => {
    const result = evaluate(
      { name: 'no-arg', exit: 'nonzero' },
      undefined,
      outcome({ code: 0 }),
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected a non-zero exit, got 0');
  });

  it('checks a required stderr substring', () => {
    const miss = evaluate(
      { name: 'usage', exit: 'nonzero', stderr: 'usage' },
      undefined,
      outcome({ code: 1, stderr: Buffer.from('boom') }),
    );
    expect(miss.status).toBe('fail');
    expect(miss.detail).toContain('stderr');

    const hit = evaluate(
      { name: 'usage', exit: 'nonzero', stderr: 'usage' },
      undefined,
      outcome({ code: 1, stderr: Buffer.from('usage: solution FILE') }),
    );
    expect(hit.status).toBe('pass');
  });

  it('fails when the process times out', () => {
    const result = evaluate(
      { name: 'basic' },
      Buffer.alloc(0),
      outcome({ code: null, timedOut: true }),
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('timed out');
  });

  it('fails on a byte mismatch and shows both sides', () => {
    const result = evaluate(
      { name: 'no-newline' },
      Buffer.from('hi\n'),
      outcome({ stdout: Buffer.from('hi') }),
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected (3 bytes)');
    expect(result.detail).toContain('(2 bytes)');
  });

  it('maps each language to an interpreter and entrypoint', () => {
    expect(RUNNERS.typescript).toEqual({
      command: 'node',
      file: 'solution.ts',
    });
    expect(RUNNERS.python.file).toBe('solution.py');
    expect(RUNNERS.perl.command).toBe('perl');
  });
});

describe('resolveCommand', () => {
  it('keeps the primary command when it is on PATH', () => {
    expect(resolveCommand('python', (name) => name === 'python')).toBe(
      'python',
    );
  });

  it('falls back to python3 when bare python is absent', () => {
    expect(resolveCommand('python', (name) => name === 'python3')).toBe(
      'python3',
    );
  });

  it('returns the primary name when neither resolves', () => {
    expect(resolveCommand('python', () => false)).toBe('python');
  });

  it('leaves a command with no known fallback unchanged', () => {
    expect(resolveCommand('node', () => false)).toBe('node');
  });
});

describe('gradeAttempt (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-grade-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function setup(
    mode: Mode,
    solution: string,
  ): Promise<{
    solutionDir: string;
    fixturesDir: string;
    acceptance: Acceptance;
  }> {
    const solutionDir = join(root, 'typescript');
    const fixturesDir = join(root, 'fixtures');
    await mkdir(solutionDir, { recursive: true });
    await mkdir(fixturesDir, { recursive: true });
    await writeFile(join(solutionDir, 'package.json'), '{"type":"module"}\n');
    await writeFile(join(solutionDir, 'solution.ts'), solution, 'utf8');
    await writeFile(join(fixturesDir, 'basic.in'), 'hello\nworld\n', 'utf8');
    await writeFile(join(fixturesDir, 'basic.out'), 'hello\nworld\n', 'utf8');
    const acceptance: Acceptance = {
      mode,
      cases: [{ name: 'basic', input: 'basic.in', expect: 'basic.out' }],
    };
    return { solutionDir, fixturesDir, acceptance };
  }

  it('passes a correct stdin solution', async () => {
    const { solutionDir, fixturesDir, acceptance } = await setup(
      'stdin',
      "import { readFileSync } from 'node:fs';\n" +
        'process.stdout.write(readFileSync(0));\n',
    );
    const report = await gradeAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toEqual(['pass']);
  });

  it('passes a correct arg solution', async () => {
    const { solutionDir, fixturesDir, acceptance } = await setup(
      'arg',
      "import { readFileSync } from 'node:fs';\n" +
        'process.stdout.write(readFileSync(process.argv[2]));\n',
    );
    const report = await gradeAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toEqual(['pass']);
  });

  it('passes a correct fixed solution and fails a wrong one', async () => {
    const good = await setup(
      'fixed',
      "import { readFileSync } from 'node:fs';\n" +
        "process.stdout.write(readFileSync('input.txt'));\n",
    );
    const okReport = await gradeAttempt(
      'typescript',
      good.solutionDir,
      good.fixturesDir,
      good.acceptance,
    );
    expect(okReport.cases[0]?.status).toBe('pass');

    await writeFile(
      join(good.solutionDir, 'solution.ts'),
      "process.stdout.write('nope');\n",
      'utf8',
    );
    const badReport = await gradeAttempt(
      'typescript',
      good.solutionDir,
      good.fixturesDir,
      good.acceptance,
    );
    expect(badReport.cases[0]?.status).toBe('fail');
  });
});

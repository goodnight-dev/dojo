import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Acceptance, Mode } from '../src/acceptance.ts';
import {
  RUNNERS,
  cleanUpCase,
  evaluate,
  gradeAttempt,
  resolveCommand,
  runnerCommand,
} from '../src/grade.ts';
import type { RunOutcome } from '../src/process.ts';
import { parseManifest } from '../src/tree.ts';
import type { TreeSource } from '../src/tree.ts';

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
      { name: 'usage', exit: 'nonzero', stderr: ['usage'] },
      undefined,
      outcome({ code: 1, stderr: Buffer.from('boom') }),
    );
    expect(miss.status).toBe('fail');
    expect(miss.detail).toContain('stderr');

    const hit = evaluate(
      { name: 'usage', exit: 'nonzero', stderr: ['usage'] },
      undefined,
      outcome({ code: 1, stderr: Buffer.from('usage: solution FILE') }),
    );
    expect(hit.status).toBe('pass');
  });

  it('checks every required stdout text and names the first missing', () => {
    const testCase = {
      name: 'help',
      stdoutContains: ['usage: tool', '--count'],
    };
    const miss = evaluate(
      testCase,
      undefined,
      outcome({ stdout: Buffer.from('usage: tool [-h]\n') }),
    );
    expect(miss.status).toBe('fail');
    expect(miss.detail).toContain('stdout did not contain "--count"');
    expect(miss.detail).toContain('usage: tool [-h]');

    const hit = evaluate(
      testCase,
      undefined,
      outcome({ stdout: Buffer.from('usage: tool [-h] [--count N]\n') }),
    );
    expect(hit.status).toBe('pass');
  });

  it('compares output as JSON values when the case asks', () => {
    const testCase = {
      name: 'json',
      expect: 'out.json',
      compare: 'json' as const,
    };
    const same = evaluate(
      testCase,
      Buffer.from('{"a":1,"b":[1]}\n'),
      outcome({ stdout: Buffer.from('{ "b": [1.0], "a": 1 }') }),
    );
    expect(same.status).toBe('pass');

    const different = evaluate(
      testCase,
      Buffer.from('{"a":1}'),
      outcome({ stdout: Buffer.from('{"a":2}') }),
    );
    expect(different.detail).toBe('JSON mismatch at $.a: expected 1, got 2');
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

  it('names the time limit a case ran out of', () => {
    const result = evaluate(
      { name: 'slow' },
      undefined,
      outcome({ code: null, timedOut: true }),
      250,
    );
    expect(result.detail).toBe('timed out after 250ms');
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

describe('runnerCommand', () => {
  it('returns the interpreter as an absolute path from the given PATH', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-runner-'));
    try {
      await mkdir(join(dir, 'node'));
      const bin = join(dir, 'bin');
      await mkdir(bin);
      await writeFile(join(bin, 'perl'), '#!/bin/sh\n', { mode: 0o755 });
      expect(
        runnerCommand('perl', { PATH: [dir, bin].join(delimiter) }),
      ).toEqual({ command: join(bin, 'perl'), file: 'solution.pl' });
      // A directory that shares the interpreter's name is not a match.
      expect(runnerCommand('typescript', { PATH: dir }).command).toBe('node');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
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

describe('gradeAttempt case options (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-grade-options-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function attempt(
    solution: string,
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<{ solutionDir: string; fixturesDir: string }> {
    const solutionDir = join(root, 'typescript');
    const fixturesDir = join(root, 'fixtures');
    await mkdir(solutionDir, { recursive: true });
    await mkdir(fixturesDir, { recursive: true });
    await writeFile(join(solutionDir, 'package.json'), '{"type":"module"}\n');
    await writeFile(join(solutionDir, 'solution.ts'), solution, 'utf8');
    for (const [name, contents] of Object.entries(fixtures)) {
      await writeFile(join(fixturesDir, name), contents, 'utf8');
    }
    return { solutionDir, fixturesDir };
  }

  it('layers the spec env and the case env over TZ=UTC', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      'const { SPEC, CASE, TZ } = process.env;\n' +
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        "process.stdout.write(`${SPEC ?? '-'} ${CASE ?? '-'} ${TZ ?? '-'}\\n`);\n",
      {
        'layered.out': 'spec case UTC\n',
        'removed.out': '- - UTC\n',
        'zone.out': 'spec - Asia/Tokyo\n',
      },
    );
    const acceptance: Acceptance = {
      mode: 'arg',
      env: { SPEC: 'spec', CASE: 'spec' },
      cases: [
        {
          name: 'layered',
          args: [],
          env: { CASE: 'case' },
          expect: 'layered.out',
        },
        {
          name: 'removed',
          args: [],
          env: { SPEC: null, CASE: null },
          expect: 'removed.out',
        },
        {
          name: 'zone',
          args: [],
          env: { CASE: null, TZ: 'Asia/Tokyo' },
          expect: 'zone.out',
        },
      ],
    };
    const report = await gradeAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases).toEqual([
      { name: 'layered', status: 'pass' },
      { name: 'removed', status: 'pass' },
      { name: 'zone', status: 'pass' },
    ]);
  });

  it('finds the interpreter before a case changes PATH', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
      "process.stdout.write(`${process.env.PATH ?? '-'}\\n`);\n",
      { 'path.out': '/nowhere\n' },
    );
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      mode: 'arg',
      cases: [
        {
          name: 'path',
          args: [],
          env: { PATH: '/nowhere' },
          expect: 'path.out',
        },
      ],
    });
    expect(report.cases).toEqual([{ name: 'path', status: 'pass' }]);
  });

  it('stops a case at its own time limit', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      'setTimeout(() => undefined, 5_000);\n',
    );
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      mode: 'arg',
      cases: [{ name: 'slow', args: [], timeoutMs: 300 }],
    });
    expect(report.cases).toEqual([
      { name: 'slow', status: 'fail', detail: 'timed out after 300ms' },
    ]);
  });
});

describe('gradeAttempt trees and steps (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-grade-trees-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function attempt(
    lines: readonly string[],
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<{ solutionDir: string; fixturesDir: string }> {
    const solutionDir = join(root, 'typescript');
    const fixturesDir = join(root, 'fixtures');
    await mkdir(solutionDir, { recursive: true });
    await mkdir(fixturesDir, { recursive: true });
    await writeFile(join(solutionDir, 'package.json'), '{"type":"module"}\n');
    await writeFile(join(solutionDir, 'solution.ts'), lines.join('\n'));
    for (const [name, contents] of Object.entries(fixtures)) {
      await mkdir(dirname(join(fixturesDir, name)), { recursive: true });
      await writeFile(join(fixturesDir, name), contents, 'utf8');
    }
    return { solutionDir, fixturesDir };
  }

  /** An inline tree from a manifest. */
  function tree(manifest: Readonly<Record<string, unknown>>): TreeSource {
    const errors: string[] = [];
    const parsed = parseManifest(manifest, 'tree', errors, false);
    expect(errors).toEqual([]);
    return { inline: parsed ?? [] };
  }

  it('starts each case from a fresh copy of its tree', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      [
        "import { readdirSync, rmSync, statSync } from 'node:fs';",
        "const paths = readdirSync('.', { recursive: true, encoding: 'utf8' });",
        'const files = paths.filter((p) => statSync(p).isFile()).sort();',
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        "process.stdout.write(files.map((p) => `${p}\\n`).join(''));",
        "for (const p of readdirSync('.')) rmSync(p, { recursive: true });",
      ],
      {
        'project/a.txt': 'a\n',
        'project/docs/b.md': 'b\n',
        'project.meta.json': '{"empty/": {}}',
        'list.out': 'a.txt\ndocs/b.md\n',
        'empty.out': '',
      },
    );
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      tree: { fixture: 'project' },
      cases: [
        {
          name: 'first',
          args: [],
          expect: 'list.out',
          expectTree: tree({}),
        },
        { name: 'again', args: [], expect: 'list.out' },
        { name: 'own-tree', tree: tree({}), args: [], expect: 'empty.out' },
      ],
    });
    expect(report.cases).toEqual([
      { name: 'first', status: 'pass' },
      { name: 'again', status: 'pass' },
      { name: 'own-tree', status: 'pass' },
    ]);
  });

  it('checks the tree a run leaves behind', async () => {
    const { solutionDir, fixturesDir } = await attempt([
      "import { renameSync } from 'node:fs';",
      "renameSync('a.txt', 'b.txt');",
    ]);
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      tree: tree({ 'a.txt': 'alpha\n' }),
      cases: [
        {
          name: 'renamed',
          args: [],
          expectTree: tree({ 'b.txt': 'alpha\n' }),
        },
        {
          name: 'wrong',
          args: [],
          expectTree: tree({ 'c.txt': 'alpha\n' }),
        },
        {
          name: 'ignored',
          args: [],
          expectTree: tree({}),
          ignore: ['*.txt'],
        },
      ],
    });
    expect(report.cases).toEqual([
      { name: 'renamed', status: 'pass' },
      {
        name: 'wrong',
        status: 'fail',
        detail: [
          'tree does not match (1 missing, 1 extra)',
          '  missing  c.txt',
          '  extra    b.txt',
        ].join('\n'),
      },
      { name: 'ignored', status: 'pass' },
    ]);
  });

  it('runs steps in one directory and names the step that fails', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      [
        "import { existsSync, readFileSync, writeFileSync } from 'node:fs';",
        "const before = existsSync('count.txt')",
        "  ? Number(readFileSync('count.txt', 'utf8'))",
        '  : 0;',
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        "writeFileSync('count.txt', `${String(before + 1)}\\n`);",
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        "process.stdout.write(`${String(before + 1)} ${process.env.WHO ?? '-'}\\n`);",
      ],
      { 'one.out': '1 case\n', 'two.out': '2 step\n' },
    );
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      cases: [
        {
          name: 'counts',
          env: { WHO: 'case' },
          steps: [
            { args: [], expect: 'one.out' },
            {
              args: [],
              env: { WHO: 'step' },
              expect: 'two.out',
              expectTree: tree({ 'count.txt': '2\n' }),
            },
          ],
        },
        {
          name: 'repeats',
          env: { WHO: 'case' },
          steps: [
            { args: [], expect: 'one.out' },
            { args: [], expect: 'one.out' },
          ],
        },
      ],
    });
    expect(report.cases[0]).toEqual({ name: 'counts', status: 'pass' });
    expect(report.cases[1]?.status).toBe('fail');
    expect(report.cases[1]?.detail).toMatch(/^step 2: output mismatch/u);
  });

  it('gives every tree the same modes and times on any machine', async () => {
    const { solutionDir, fixturesDir } = await attempt(
      [
        "import { statSync } from 'node:fs';",
        "for (const name of ['a.txt', 'old.txt', 'dir']) {",
        '  const { mode, mtimeMs } = statSync(name);',
        '  const bits = (mode & 0o777).toString(8);',
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        '  process.stdout.write(`${name} ${bits} ${String(mtimeMs / 1000)}\\n`);',
        '}',
      ],
      {
        'stat.out':
          'a.txt 644 946684800\nold.txt 600 1577836800\ndir 755 946684800\n',
      },
    );
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      tree: tree({
        'a.txt': 'a',
        'old.txt': {
          contents: 'o',
          mode: '600',
          mtime: '2020-01-01T00:00:00Z',
        },
        'dir/': {},
      }),
      cases: [{ name: 'stat', args: [], expect: 'stat.out' }],
    });
    expect(report.cases).toEqual([{ name: 'stat', status: 'pass' }]);
  });

  it('removes a case directory nested past the system path limit', async () => {
    // A copy that runs into itself through relative paths leaves a tree like
    // this: deeper than any absolute path to it can reach.
    const { solutionDir, fixturesDir } = await attempt([
      "import { mkdirSync, renameSync, writeFileSync } from 'node:fs';",
      "const name = 'd'.repeat(200);",
      'mkdirSync(name);',
      'for (let level = 0; level < 30; level += 1) {',
      "  mkdirSync('next');",
      // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
      '  renameSync(name, `next/${name}`);',
      "  renameSync('next', name);",
      '}',
      "writeFileSync(process.env['MARKER'] ?? '', process.cwd());",
    ]);
    const marker = join(root, 'cwd.txt');
    const report = await gradeAttempt('typescript', solutionDir, fixturesDir, {
      env: { MARKER: marker },
      cases: [{ name: 'deep', args: [] }],
    });
    expect(report.cases).toEqual([{ name: 'deep', status: 'pass' }]);
    await expect(lstat(await readFile(marker, 'utf8'))).rejects.toThrow();
  });
});

describe('cleanUpCase', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-cleanup-'));
  });

  afterEach(async () => {
    await chmod(join(root, 'parent'), 0o700).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  });

  it('keeps the result once the directory is gone', async () => {
    const dir = join(root, 'case');
    await mkdir(join(dir, 'sub'), { recursive: true });
    expect(await cleanUpCase({ name: 'a', status: 'pass' }, dir)).toEqual({
      name: 'a',
      status: 'pass',
    });
    await expect(lstat(dir)).rejects.toThrow();
  });

  it.skipIf(process.getuid?.() === 0)(
    'fails the case, naming the directory it could not remove',
    async () => {
      const parent = join(root, 'parent');
      const dir = join(parent, 'case');
      await mkdir(dir, { recursive: true });
      await chmod(parent, 0o500);
      const result = await cleanUpCase(
        { name: 'a', status: 'fail', detail: 'expected exit 0, got 1' },
        dir,
      );
      expect(result.status).toBe('fail');
      expect(result.detail).toContain(
        `expected exit 0, got 1\ncould not remove ${dir}: `,
      );
      await expect(lstat(dir)).resolves.toBeDefined();
    },
  );
});

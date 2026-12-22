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
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Acceptance, Mode } from '../src/acceptance.ts';
import {
  cleanUpCase,
  evaluate,
  gradeAttempt,
  resolveCommand,
  runnerCommand,
  RUNNERS,
} from '../src/grade.ts';
import type { RunOutcome } from '../src/process.ts';
import type { TreeSource } from '../src/tree.ts';
import { parseManifest } from '../src/tree.ts';

/** Read, write, and search for the owner alone. */
const OWNER_ONLY = 0o700;
/** Read and search for the owner, so nothing inside can be removed. */
const READ_ONLY = 0o500;

function outcome(partial: Partial<RunOutcome>): RunOutcome {
  return {
    code: 0,
    stderr: Buffer.alloc(0),
    stdout: Buffer.alloc(0),
    timedOut: false,
    ...partial,
  };
}

describe('evaluate', () => {
  it('passes when stdout matches and the exit code is zero', () => {
    const result = evaluate(
      { name: 'basic' },
      outcome({ stdout: Buffer.from('hi\n') }),
      { expected: Buffer.from('hi\n') },
    );
    expect(result.status).toBe('pass');
  });

  it('fails a zero-exit case on a nonzero exit code', () => {
    const result = evaluate({ name: 'basic' }, outcome({ code: 1 }), {
      expected: Buffer.alloc(0),
    });
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected exit 0, got 1');
  });

  it('passes an error case that is expected to fail', () => {
    const result = evaluate(
      { exit: 'nonzero', name: 'no-arg' },
      outcome({ code: 1, stdout: Buffer.alloc(0) }),
      { expected: Buffer.alloc(0) },
    );
    expect(result.status).toBe('pass');
  });

  it('fails an error case that unexpectedly succeeds', () => {
    const result = evaluate(
      { exit: 'nonzero', name: 'no-arg' },
      outcome({ code: 0 }),
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected a non-zero exit, got 0');
  });

  it('checks a required stderr substring', () => {
    const miss = evaluate(
      { exit: 'nonzero', name: 'usage', stderr: ['usage'] },
      outcome({ code: 1, stderr: Buffer.from('boom') }),
    );
    expect(miss.status).toBe('fail');
    expect(miss.detail).toContain('stderr');

    const hit = evaluate(
      { exit: 'nonzero', name: 'usage', stderr: ['usage'] },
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
      outcome({ stdout: Buffer.from('usage: tool [-h]\n') }),
    );
    expect(miss.status).toBe('fail');
    expect(miss.detail).toContain('stdout did not contain "--count"');
    expect(miss.detail).toContain('usage: tool [-h]');

    const hit = evaluate(
      testCase,
      outcome({ stdout: Buffer.from('usage: tool [-h] [--count N]\n') }),
    );
    expect(hit.status).toBe('pass');
  });

  it('compares output as JSON values when the case asks', () => {
    const testCase = {
      compare: 'json' as const,
      expect: 'out.json',
      name: 'json',
    };
    const same = evaluate(
      testCase,
      outcome({ stdout: Buffer.from('{ "b": [1.0], "a": 1 }') }),
      { expected: Buffer.from('{"a":1,"b":[1]}\n') },
    );
    expect(same.status).toBe('pass');

    const different = evaluate(
      testCase,
      outcome({ stdout: Buffer.from('{"a":2}') }),
      { expected: Buffer.from('{"a":1}') },
    );
    expect(different.detail).toBe('JSON mismatch at $.a: expected 1, got 2');
  });

  it('fails when the process times out', () => {
    const result = evaluate(
      { name: 'basic' },
      outcome({ code: undefined, timedOut: true }),
      { expected: Buffer.alloc(0) },
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('timed out');
  });

  it('names the time limit a case ran out of', () => {
    const timeLimitMs = 250;
    const result = evaluate(
      { name: 'slow' },
      outcome({ code: undefined, timedOut: true }),
      { timeoutMs: timeLimitMs },
    );
    expect(result.detail).toBe(`timed out after ${String(timeLimitMs)}ms`);
  });

  it('fails on a byte mismatch and shows both sides', () => {
    const result = evaluate(
      { name: 'no-newline' },
      outcome({ stdout: Buffer.from('hi') }),
      { expected: Buffer.from('hi\n') },
    );
    expect(result.status).toBe('fail');
    expect(result.detail).toContain('expected (3 bytes)');
    expect(result.detail).toContain('(2 bytes)');
  });

  it('maps each language to an interpreter and entrypoint', () => {
    expect(RUNNERS.typescript).toStrictEqual({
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
    const directory = await mkdtemp(path.join(tmpdir(), 'dojo-runner-'));
    try {
      await mkdir(path.join(directory, 'node'));
      const bin = path.join(directory, 'bin');
      await mkdir(bin);
      await writeFile(path.join(bin, 'perl'), '#!/bin/sh\n', { mode: 0o755 });
      expect(
        runnerCommand('perl', { PATH: [directory, bin].join(path.delimiter) }),
      ).toStrictEqual({ command: path.join(bin, 'perl'), file: 'solution.pl' });
      // A directory that shares the interpreter's name is not a match.
      expect(runnerCommand('typescript', { PATH: directory }).command).toBe(
        'node',
      );
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });
});

describe('gradeAttempt (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-grade-test-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function setup(
    mode: Mode,
    solution: string,
  ): Promise<{
    acceptance: Acceptance;
    fixturesDirectory: string;
    solutionDirectory: string;
  }> {
    const solutionDirectory = path.join(root, 'typescript');
    const fixturesDirectory = path.join(root, 'fixtures');
    await mkdir(solutionDirectory, { recursive: true });
    await mkdir(fixturesDirectory, { recursive: true });
    await writeFile(
      path.join(solutionDirectory, 'package.json'),
      '{"type":"module"}\n',
    );
    await writeFile(
      path.join(solutionDirectory, 'solution.ts'),
      solution,
      'utf8',
    );
    await writeFile(
      path.join(fixturesDirectory, 'basic.in'),
      'hello\nworld\n',
      'utf8',
    );
    await writeFile(
      path.join(fixturesDirectory, 'basic.out'),
      'hello\nworld\n',
      'utf8',
    );
    const acceptance: Acceptance = {
      cases: [{ expect: 'basic.out', input: 'basic.in', name: 'basic' }],
      mode,
    };
    return {
      acceptance,
      fixturesDirectory,
      solutionDirectory,
    };
  }

  it('passes a correct stdin solution', async () => {
    const { acceptance, fixturesDirectory, solutionDirectory } = await setup(
      'stdin',
      "import { readFileSync } from 'node:fs';\n" +
        'process.stdout.write(readFileSync(0));\n',
    );
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toStrictEqual(['pass']);
  });

  it('passes a correct arg solution', async () => {
    const { acceptance, fixturesDirectory, solutionDirectory } = await setup(
      'arg',
      "import { readFileSync } from 'node:fs';\n" +
        'process.stdout.write(readFileSync(process.argv[2]));\n',
    );
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toStrictEqual(['pass']);
  });

  it('passes a correct fixed solution and fails a wrong one', async () => {
    const good = await setup(
      'fixed',
      "import { readFileSync } from 'node:fs';\n" +
        "process.stdout.write(readFileSync('input.txt'));\n",
    );
    const okReport = await gradeAttempt(
      {
        directory: good.solutionDirectory,
        fixturesDirectory: good.fixturesDirectory,
        language: 'typescript',
      },
      good.acceptance,
    );
    expect(okReport.cases[0]?.status).toBe('pass');

    await writeFile(
      path.join(good.solutionDirectory, 'solution.ts'),
      "process.stdout.write('nope');\n",
      'utf8',
    );
    const badReport = await gradeAttempt(
      {
        directory: good.solutionDirectory,
        fixturesDirectory: good.fixturesDirectory,
        language: 'typescript',
      },
      good.acceptance,
    );
    expect(badReport.cases[0]?.status).toBe('fail');
  });
});

describe('gradeAttempt case options (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-grade-options-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function attempt(
    solution: string,
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<{ fixturesDirectory: string; solutionDirectory: string }> {
    const solutionDirectory = path.join(root, 'typescript');
    const fixturesDirectory = path.join(root, 'fixtures');
    await mkdir(solutionDirectory, { recursive: true });
    await mkdir(fixturesDirectory, { recursive: true });
    await writeFile(
      path.join(solutionDirectory, 'package.json'),
      '{"type":"module"}\n',
    );
    await writeFile(
      path.join(solutionDirectory, 'solution.ts'),
      solution,
      'utf8',
    );
    await Promise.all(
      Object.entries(fixtures).map(async ([name, contents]) => {
        await writeFile(path.join(fixturesDirectory, name), contents, 'utf8');
      }),
    );
    return { fixturesDirectory, solutionDirectory };
  }

  it('layers the spec env and the case env over TZ=UTC', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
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
      cases: [
        {
          args: [],
          env: { CASE: 'case' },
          expect: 'layered.out',
          name: 'layered',
        },
        {
          args: [],

          // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
          env: { CASE: null, SPEC: null },
          expect: 'removed.out',
          name: 'removed',
        },
        {
          args: [],

          // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
          env: { CASE: null, TZ: 'Asia/Tokyo' },
          expect: 'zone.out',
          name: 'zone',
        },
      ],
      env: { CASE: 'spec', SPEC: 'spec' },
      mode: 'arg',
    };
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases).toStrictEqual([
      { name: 'layered', status: 'pass' },
      { name: 'removed', status: 'pass' },
      { name: 'zone', status: 'pass' },
    ]);
  });

  it('finds the interpreter before a case changes PATH', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
      // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
      "process.stdout.write(`${process.env.PATH ?? '-'}\\n`);\n",
      { 'path.out': '/nowhere\n' },
    );
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            args: [],
            env: { PATH: '/nowhere' },
            expect: 'path.out',
            name: 'path',
          },
        ],
        mode: 'arg',
      },
    );
    expect(report.cases).toStrictEqual([{ name: 'path', status: 'pass' }]);
  });

  it('stops a case at its own time limit', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
      'setTimeout(() => undefined, 5_000);\n',
    );
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [{ args: [], name: 'slow', timeoutMs: 300 }],
        mode: 'arg',
      },
    );
    expect(report.cases).toStrictEqual([
      { detail: 'timed out after 300ms', name: 'slow', status: 'fail' },
    ]);
  });
});

/** An inline tree from a manifest. */
function tree(manifest: Readonly<Record<string, unknown>>): TreeSource {
  const errors: string[] = [];
  const parsed = parseManifest(
    manifest,
    { isMetaAllowed: false, what: 'tree' },
    errors,
  );
  expect(errors).toStrictEqual([]);
  return { inline: parsed ?? [] };
}

describe('gradeAttempt trees and steps (typescript)', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-grade-trees-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function attempt(
    lines: readonly string[],
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<{ fixturesDirectory: string; solutionDirectory: string }> {
    const solutionDirectory = path.join(root, 'typescript');
    const fixturesDirectory = path.join(root, 'fixtures');
    await mkdir(solutionDirectory, { recursive: true });
    await mkdir(fixturesDirectory, { recursive: true });
    await writeFile(
      path.join(solutionDirectory, 'package.json'),
      '{"type":"module"}\n',
    );
    await writeFile(
      path.join(solutionDirectory, 'solution.ts'),
      lines.join('\n'),
    );
    await Promise.all(
      Object.entries(fixtures).map(async ([name, contents]) => {
        await mkdir(path.dirname(path.join(fixturesDirectory, name)), {
          recursive: true,
        });
        await writeFile(path.join(fixturesDirectory, name), contents, 'utf8');
      }),
    );
    return { fixturesDirectory, solutionDirectory };
  }

  it('starts each case from a fresh copy of its tree', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
      [
        "import { readdirSync, rmSync, statSync } from 'node:fs';",
        "const paths = readdirSync('.', { recursive: true, encoding: 'utf8' });",
        'const files = paths.filter((p) => statSync(p).isFile()).sort();',
        // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated solution.
        "process.stdout.write(files.map((p) => `${p}\\n`).join(''));",
        "for (const p of readdirSync('.')) rmSync(p, { recursive: true });",
      ],
      {
        'empty.out': '',
        'list.out': 'a.txt\ndocs/b.md\n',
        'project.meta.json': '{"empty/": {}}',
        'project/a.txt': 'a\n',
        'project/docs/b.md': 'b\n',
      },
    );
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            args: [],
            expect: 'list.out',
            expectTree: tree({}),
            name: 'first',
          },
          { args: [], expect: 'list.out', name: 'again' },
          { args: [], expect: 'empty.out', name: 'own-tree', tree: tree({}) },
        ],
        tree: { fixture: 'project' },
      },
    );
    expect(report.cases).toStrictEqual([
      { name: 'first', status: 'pass' },
      { name: 'again', status: 'pass' },
      { name: 'own-tree', status: 'pass' },
    ]);
  });

  it('checks the tree a run leaves behind', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt([
      "import { renameSync } from 'node:fs';",
      "renameSync('a.txt', 'b.txt');",
    ]);
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            args: [],
            expectTree: tree({ 'b.txt': 'alpha\n' }),
            name: 'renamed',
          },
          {
            args: [],
            expectTree: tree({ 'c.txt': 'alpha\n' }),
            name: 'wrong',
          },
          {
            args: [],
            expectTree: tree({}),
            ignore: ['*.txt'],
            name: 'ignored',
          },
        ],
        tree: tree({ 'a.txt': 'alpha\n' }),
      },
    );
    expect(report.cases).toStrictEqual([
      { name: 'renamed', status: 'pass' },
      {
        detail: [
          'tree does not match (1 missing, 1 extra)',
          '  missing  c.txt',
          '  extra    b.txt',
        ].join('\n'),
        name: 'wrong',
        status: 'fail',
      },
      { name: 'ignored', status: 'pass' },
    ]);
  });

  it('runs steps in one directory and names the step that fails', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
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
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            env: { WHO: 'case' },
            name: 'counts',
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
            env: { WHO: 'case' },
            name: 'repeats',
            steps: [
              { args: [], expect: 'one.out' },
              { args: [], expect: 'one.out' },
            ],
          },
        ],
      },
    );
    expect(report.cases[0]).toStrictEqual({ name: 'counts', status: 'pass' });
    expect(report.cases[1]?.status).toBe('fail');
    expect(report.cases[1]?.detail).toMatch(/^step 2: output mismatch/v);
  });

  it('gives every tree the same modes and times on any machine', async () => {
    const { fixturesDirectory, solutionDirectory } = await attempt(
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
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [{ args: [], expect: 'stat.out', name: 'stat' }],
        tree: tree({
          'a.txt': 'a',
          'dir/': {},
          'old.txt': {
            contents: 'o',
            mode: '600',
            mtime: '2020-01-01T00:00:00Z',
          },
        }),
      },
    );
    expect(report.cases).toStrictEqual([{ name: 'stat', status: 'pass' }]);
  });

  it('removes a case directory nested past the system path limit', async () => {
    // A copy that runs into itself through relative paths leaves a tree like
    // this: deeper than any absolute path to it can reach.
    const { fixturesDirectory, solutionDirectory } = await attempt([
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
    const marker = path.join(root, 'cwd.txt');
    const report = await gradeAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [{ args: [], name: 'deep' }],
        env: { MARKER: marker },
      },
    );
    expect(report.cases).toStrictEqual([{ name: 'deep', status: 'pass' }]);
    await expect(lstat(await readFile(marker, 'utf8'))).rejects.toThrow(
      'ENOENT',
    );
  });
});

describe('cleanUpCase', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-cleanup-'));
  });

  afterEach(async () => {
    try {
      await chmod(path.join(root, 'parent'), OWNER_ONLY);
    } catch {
      // Only the test that locks the parent directory makes one.
    }
    await rm(root, { force: true, recursive: true });
  });

  it('keeps the result once the directory is gone', async () => {
    const directory = path.join(root, 'case');
    await mkdir(path.join(directory, 'sub'), { recursive: true });
    await expect(
      cleanUpCase({ name: 'a', status: 'pass' }, directory),
    ).resolves.toStrictEqual({
      name: 'a',
      status: 'pass',
    });
    await expect(lstat(directory)).rejects.toThrow('ENOENT');
  });

  it.skipIf(typeof process.getuid === 'function' && process.getuid() === 0)(
    'fails the case, naming the directory it could not remove',
    async () => {
      const parent = path.join(root, 'parent');
      const directory = path.join(parent, 'case');
      await mkdir(directory, { recursive: true });
      await chmod(parent, READ_ONLY);
      const result = await cleanUpCase(
        { detail: 'expected exit 0, got 1', name: 'a', status: 'fail' },
        directory,
      );
      expect(result.status).toBe('fail');
      expect(result.detail).toContain(
        `expected exit 0, got 1\ncould not remove ${directory}: `,
      );
      await expect(lstat(directory)).resolves.toBeDefined();
    },
  );
});

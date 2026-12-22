import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  loadAcceptance,
  loadAcceptanceByKind,
  loadHttpAcceptance,
  validateAcceptance,
} from '../src/acceptance.ts';

/** The readyTimeoutMs that the http-good fixture sets. */
const FIXTURE_READY_TIMEOUT_MS = 3_000;
/** A number, where a spec wants a value of another type. */
const WRONG_TYPE = 2;

function directory(name: string): string {
  return fileURLToPath(new URL(`fixtures/acceptance/${name}`, import.meta.url));
}

describe('validateAcceptance', () => {
  it('accepts a well-formed spec with present fixtures', async () => {
    await expect(validateAcceptance(directory('good'))).resolves.toStrictEqual(
      [],
    );
  });

  it('reports a missing acceptance.json', async () => {
    const errors = await validateAcceptance(directory('does-not-exist'));
    expect(errors).toStrictEqual(['missing acceptance.json']);
  });

  it('rejects an unknown mode', async () => {
    const errors = await validateAcceptance(directory('bad-mode'));
    expect(errors.join(' ')).toContain('mode');
  });

  it('rejects a case referencing a missing fixture', async () => {
    const errors = await validateAcceptance(directory('missing-fixture'));
    expect(errors.join(' ')).toContain('missing fixture');
  });

  it('rejects an invalid exit expectation', async () => {
    const errors = await validateAcceptance(directory('bad-exit'));
    expect(errors.join(' ')).toContain('exit');
  });
});

describe('loadAcceptance', () => {
  it('returns the parsed spec for a well-formed file', async () => {
    const { acceptance, errors } = await loadAcceptance(directory('good'));
    expect(errors).toStrictEqual([]);
    expect(acceptance).toStrictEqual({
      cases: [{ expect: 'a.out', input: 'a.in', name: 'a' }],
      mode: 'stdin',
    });
  });

  it('parses a case with args, exit, and stderr expectations', async () => {
    const { acceptance, errors } = await loadAcceptance(directory('extended'));
    expect(errors).toStrictEqual([]);
    expect(acceptance?.cases[1]).toStrictEqual({
      args: [],
      exit: 'nonzero',
      expect: 'empty.out',
      name: 'no-arg',
      stderr: ['usage'],
    });
  });

  it('returns no spec when the acceptance file is missing', async () => {
    const result = await loadAcceptance(directory('does-not-exist'));
    expect(result.acceptance).toBeUndefined();
    expect(result.errors).toStrictEqual(['missing acceptance.json']);
  });

  it('returns no spec when the mode is invalid', async () => {
    const result = await loadAcceptance(directory('bad-mode'));
    expect(result.acceptance).toBeUndefined();
  });
});

describe('loadHttpAcceptance', () => {
  it('parses a well-formed http spec with inline and fixture bodies', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(
      directory('http-good'),
    );
    expect(errors).toStrictEqual([]);
    expect(acceptance?.readyTimeoutMs).toBe(FIXTURE_READY_TIMEOUT_MS);
    expect(acceptance?.cases).toStrictEqual([
      {
        expect: {
          body: 'Hello, Dojo!\n',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          status: 200,
        },
        name: 'root',
        request: { method: 'GET', path: '/' },
      },
      {
        expect: { bodyFixture: 'echo.out', status: 200 },
        name: 'echo',
        request: { bodyFixture: 'echo.in', method: 'POST', path: '/echo' },
      },
    ]);
  });

  it('rejects a request path without a leading slash', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(
      directory('http-bad-path'),
    );
    expect(acceptance).toBeUndefined();
    expect(errors.join(' ')).toContain('request.path');
  });

  it('reports a missing body fixture', async () => {
    const { errors } = await loadHttpAcceptance(
      directory('http-missing-fixture'),
    );
    expect(errors.join(' ')).toContain('missing fixture');
  });
});

describe('loadAcceptanceByKind', () => {
  it('tags a stdio spec with its kind', async () => {
    const { acceptance } = await loadAcceptanceByKind(
      directory('good'),
      'stdio',
    );
    expect(acceptance?.kind).toBe('stdio');
  });

  it('tags an http spec with its kind', async () => {
    const { acceptance } = await loadAcceptanceByKind(
      directory('http-good'),
      'http',
    );
    expect(acceptance?.kind).toBe('http');
  });

  it('validates http katas when asked for the http kind', async () => {
    await expect(
      validateAcceptance(directory('http-good'), 'http'),
    ).resolves.toStrictEqual([]);
    const errors = await validateAcceptance(directory('http-bad-path'), 'http');
    expect(errors.join(' ')).toContain('request.path');
  });
});

describe('case options', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-acceptance-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  /** Write a kata directory holding this spec and these fixtures. */
  async function kata(
    spec: unknown,
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    await mkdir(path.join(root, 'fixtures'), { recursive: true });
    await writeFile(path.join(root, 'acceptance.json'), JSON.stringify(spec));
    await Promise.all(
      Object.entries(fixtures).map(async ([name, contents]) => {
        await writeFile(path.join(root, 'fixtures', name), contents);
      }),
    );
    return root;
  }

  it('parses env, compare, stdoutContains, stderr lists, and timeoutMs', async () => {
    const { acceptance, errors } = await loadAcceptance(
      await kata(
        {
          cases: [
            {
              args: ['-h'],
              name: 'help',
              stdoutContains: 'usage: tool',
              timeoutMs: 2_000,
            },
            {
              args: [],
              compare: 'json',
              env: { APP_MODE: 'json', TZ: 'Asia/Tokyo' },
              expect: 'out.json',
              name: 'json',
            },
            {
              args: ['-x'],
              exit: 2,
              name: 'bad',
              stderr: ['tool', 'unknown'],
            },
          ],

          // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
          env: { APP_HOME: null },
          mode: 'arg',
        },
        { 'out.json': '{"ok": true}\n' },
      ),
    );
    expect(errors).toStrictEqual([]);
    expect(acceptance).toStrictEqual({
      cases: [
        {
          args: ['-h'],
          name: 'help',
          stdoutContains: ['usage: tool'],
          timeoutMs: 2_000,
        },
        {
          args: [],
          compare: 'json',
          env: { APP_MODE: 'json', TZ: 'Asia/Tokyo' },
          expect: 'out.json',
          name: 'json',
        },
        { args: ['-x'], exit: 2, name: 'bad', stderr: ['tool', 'unknown'] },
      ],

      // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
      env: { APP_HOME: null },
      mode: 'arg',
    });
  });

  it('rejects unknown keys in the spec and in a case', async () => {
    const errors = await validateAcceptance(
      await kata({
        cases: [{ args: [], name: 'a', stdoutContain: 'x' }],
        extra: true,
        mode: 'arg',
      }),
    );
    expect(errors).toContain('acceptance.json has an unknown key "extra"');
    expect(errors).toContain('case "a" has an unknown key "stdoutContain"');
  });

  it.each([
    [{ env: ['A=1'] }, 'case "a" "env" must be an object'],
    [{ env: { 'BAD-NAME': 'x' } }, 'invalid variable name "BAD-NAME"'],
    [{ env: { COUNT: 3 } }, 'must map COUNT to a string, or to null'],
    [{ timeoutMs: 0 }, '"timeoutMs" must be a whole number of milliseconds'],
    [{ timeoutMs: 1.5 }, '"timeoutMs" must be a whole number of milliseconds'],
    [{ timeoutMs: 60_001 }, 'from 1 to 60000'],
    [{ stdoutContains: [] }, '"stdoutContains" must be a non-empty string'],
    [{ stdoutContains: '' }, '"stdoutContains" must be a non-empty string'],
    [{ stderr: ['ok', WRONG_TYPE] }, '"stderr" must be a non-empty string'],
    [{ compare: 'yaml', expect: 'out.json' }, 'must be one of: bytes, json'],
    [{ compare: 'json' }, '"compare" needs an "expect" fixture'],
  ])('rejects the case option %j', async (option, message) => {
    const errors = await validateAcceptance(
      await kata(
        { cases: [{ args: [], name: 'a', ...option }], mode: 'arg' },
        { 'out.json': '{}' },
      ),
    );
    expect(errors.join('\n')).toContain(message);
  });

  it('rejects a JSON-compared fixture that is not JSON', async () => {
    const errors = await validateAcceptance(
      await kata(
        {
          cases: [{ args: [], compare: 'json', expect: 'out.json', name: 'a' }],
          mode: 'arg',
        },
        { 'out.json': '{oops' },
      ),
    );
    expect(errors.join('\n')).toContain(
      'case "a": fixture "out.json" is not valid JSON',
    );
  });

  it('parses an http spec env, a case timeout, and a JSON body', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(
      await kata({
        cases: [
          {
            expect: { body: '{"ok":true}', compare: 'json' },
            name: 'api',
            request: { path: '/api' },
            timeoutMs: 500,
          },
        ],

        // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
        env: { GREETING: 'hi', HOME: null },
      }),
    );
    expect(errors).toStrictEqual([]);
    expect(acceptance).toStrictEqual({
      cases: [
        {
          expect: { body: '{"ok":true}', compare: 'json' },
          name: 'api',
          request: { path: '/api' },
          timeoutMs: 500,
        },
      ],

      // eslint-disable-next-line unicorn/no-null -- In acceptance.json, null removes an environment variable.
      env: { GREETING: 'hi', HOME: null },
    });
  });

  it('keeps PORT for the grader', async () => {
    const errors = await validateAcceptance(
      await kata({
        cases: [{ expect: {}, name: 'a', request: { path: '/' } }],
        env: { PORT: '80' },
      }),
      'http',
    );
    expect(errors).toContain('"env" cannot set PORT, which the grader sets');
  });

  it('checks an http body comparison and unknown http keys', async () => {
    const errors = await validateAcceptance(
      await kata({
        cases: [
          {
            expect: { compare: 'json' },
            name: 'no-body',
            request: { path: '/' },
          },
          {
            expect: { body: '{oops', compare: 'json' },
            name: 'bad-body',
            request: { path: '/' },
          },
          {
            expect: {},
            name: 'typo',
            request: { bodyFixtures: 'x.in', path: '/' },
          },
        ],
      }),
      'http',
    );
    const text = errors.join('\n');
    expect(text).toContain(
      'case "no-body" "expect.compare" needs a "body" or a "bodyFixture"',
    );
    expect(text).toContain('case "bad-body" "expect.body" is not valid JSON');
    expect(text).toContain(
      'case "typo" "request" has an unknown key "bodyFixtures"',
    );
  });
});

describe('trees and steps', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-acceptance-trees-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  /** Write a kata holding this spec and these fixture files, which may be in directories. */
  async function kata(
    spec: unknown,
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    await mkdir(path.join(root, 'fixtures'), { recursive: true });
    await writeFile(path.join(root, 'acceptance.json'), JSON.stringify(spec));
    await Promise.all(
      Object.entries(fixtures).map(async ([name, contents]) => {
        await mkdir(path.dirname(path.join(root, 'fixtures', name)), {
          recursive: true,
        });
        await writeFile(path.join(root, 'fixtures', name), contents);
      }),
    );
    return root;
  }

  it('parses trees, expected trees, ignore patterns, and steps without a mode', async () => {
    const { acceptance, errors } = await loadAcceptance(
      await kata(
        {
          cases: [
            { args: ['.'], expect: 'list.out', name: 'list' },
            {
              args: ['.'],
              expectTree: 'project',
              ignore: '*.log',
              name: 'inline',
              tree: { 'a.txt': 'alpha\n', 'empty/': {} },
            },
            {
              env: { UNDO_LOG: '.undo' },
              name: 'undo',
              steps: [
                { args: ['--rename'] },
                { args: ['--undo'], exit: 0, expectTree: 'project' },
              ],
            },
          ],
          tree: 'project',
        },
        { 'list.out': 'a.txt\n', 'project/a.txt': 'alpha\n' },
      ),
    );
    expect(errors).toStrictEqual([]);
    expect(acceptance).toStrictEqual({
      cases: [
        { args: ['.'], expect: 'list.out', name: 'list' },
        {
          args: ['.'],
          expectTree: { fixture: 'project' },
          ignore: ['*.log'],
          name: 'inline',
          tree: {
            inline: [
              { contents: 'alpha\n', kind: 'file', path: 'a.txt' },
              { kind: 'dir', path: 'empty' },
            ],
          },
        },
        {
          env: { UNDO_LOG: '.undo' },
          name: 'undo',
          steps: [
            { args: ['--rename'] },
            { args: ['--undo'], exit: 0, expectTree: { fixture: 'project' } },
          ],
        },
      ],
      tree: { fixture: 'project' },
    });
  });

  it('needs a mode only when a case or a step has an input', async () => {
    const errors = await validateAcceptance(
      await kata(
        {
          cases: [
            { args: [], name: 'a' },
            { name: 'b', steps: [{ args: [] }, { input: 'b.in' }] },
          ],
        },
        { 'b.in': 'b\n' },
      ),
    );
    expect(errors).toStrictEqual([
      'a case has an "input", so "mode" must be one of: stdin, arg, fixed',
    ]);
  });

  it('reports a missing fixture tree once, however many cases name it', async () => {
    const errors = await validateAcceptance(
      await kata({
        cases: [
          { args: [], expectTree: 'project', name: 'a' },
          { args: [], expectTree: 'after', name: 'b' },
        ],
        tree: 'project',
      }),
    );
    expect(errors).toStrictEqual([
      'missing fixture tree "project"',
      'missing fixture tree "after"',
    ]);
  });

  it('checks the manifest beside a fixture tree', async () => {
    const errors = await validateAcceptance(
      await kata(
        { cases: [{ args: [], name: 'a' }], tree: 'project' },
        {
          'project.meta.json': '{"b.txt": {"mtime": "yesterday"}}',
          'project/a.txt': 'alpha\n',
        },
      ),
    );
    expect(errors).toStrictEqual([
      'project.meta.json "b.txt" "mtime" must be a UTC time such as "2024-03-01T12:00:00Z"',
    ]);
  });

  it.each([
    [
      { args: [], name: 'a', steps: [{ args: [] }] },
      'case "a" has "steps", so "args" belongs in a step',
    ],
    [{ name: 'a', steps: [] }, 'case "a" "steps" must be a non-empty array'],
    [{ name: 'a', steps: [WRONG_TYPE] }, 'case "a" step 1 must be an object'],
    [
      { name: 'a', steps: [{ args: [] }, { name: 'two' }] },
      'case "a" step 2 has an unknown key "name"',
    ],
    [
      { name: 'a', steps: [{ args: [], timeoutMs: 0 }] },
      'case "a" step 1 "timeoutMs" must be a whole number',
    ],
    [
      { args: [], ignore: ['*.log'], name: 'a' },
      'case "a" "ignore" needs an "expectTree"',
    ],
    [
      { args: [], expectTree: { '../x': 'y' }, name: 'a' },
      'case "a" "expectTree" has an invalid path "../x"',
    ],
    [
      { args: [], name: 'a', tree: 7 },
      'case "a" "tree" must name a fixture directory or map paths to entries',
    ],
  ])('rejects the case %j', async (testCase, message) => {
    const errors = await validateAcceptance(await kata({ cases: [testCase] }));
    expect(errors.join('\n')).toContain(message);
  });

  it('parses an http spec tree and a case that checks the server tree', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(
      await kata(
        {
          cases: [
            {
              expect: { status: 201 },
              expectTree: { 'a.txt': 'a' },
              ignore: ['*.tmp'],
              name: 'upload',
              request: { body: 'a', method: 'PUT', path: '/files/a.txt' },
            },
          ],
          tree: 'site',
        },
        { 'site/index.html': '<p>hi</p>\n' },
      ),
    );
    expect(errors).toStrictEqual([]);
    expect(acceptance).toStrictEqual({
      cases: [
        {
          expect: { status: 201 },
          expectTree: {
            inline: [{ contents: 'a', kind: 'file', path: 'a.txt' }],
          },
          ignore: ['*.tmp'],
          name: 'upload',
          request: { body: 'a', method: 'PUT', path: '/files/a.txt' },
        },
      ],
      tree: { fixture: 'site' },
    });
  });

  it('checks http tree fixtures and ignore patterns', async () => {
    const errors = await validateAcceptance(
      await kata({
        cases: [
          {
            expect: {},
            ignore: '*.tmp',
            name: 'a',
            request: { path: '/' },
          },
        ],
        tree: 'site',
      }),
      'http',
    );
    expect(errors).toStrictEqual([
      'case "a" "ignore" needs an "expectTree"',
      'missing fixture tree "site"',
    ]);
  });
});

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  loadAcceptance,
  loadAcceptanceByKind,
  loadHttpAcceptance,
  validateAcceptance,
} from '../src/acceptance.ts';

function dir(name: string): string {
  return fileURLToPath(
    new URL(`./fixtures/acceptance/${name}`, import.meta.url),
  );
}

describe('validateAcceptance', () => {
  it('accepts a well-formed spec with present fixtures', async () => {
    expect(await validateAcceptance(dir('good'))).toEqual([]);
  });

  it('reports a missing acceptance.json', async () => {
    const errors = await validateAcceptance(dir('does-not-exist'));
    expect(errors).toEqual(['missing acceptance.json']);
  });

  it('rejects an unknown mode', async () => {
    const errors = await validateAcceptance(dir('bad-mode'));
    expect(errors.join(' ')).toContain('mode');
  });

  it('rejects a case referencing a missing fixture', async () => {
    const errors = await validateAcceptance(dir('missing-fixture'));
    expect(errors.join(' ')).toContain('missing fixture');
  });

  it('rejects an invalid exit expectation', async () => {
    const errors = await validateAcceptance(dir('bad-exit'));
    expect(errors.join(' ')).toContain('exit');
  });
});

describe('loadAcceptance', () => {
  it('returns the parsed spec for a well-formed file', async () => {
    const { acceptance, errors } = await loadAcceptance(dir('good'));
    expect(errors).toEqual([]);
    expect(acceptance).toEqual({
      mode: 'stdin',
      cases: [{ name: 'a', input: 'a.in', expect: 'a.out' }],
    });
  });

  it('parses a case with args, exit, and stderr expectations', async () => {
    const { acceptance, errors } = await loadAcceptance(dir('extended'));
    expect(errors).toEqual([]);
    expect(acceptance?.cases[1]).toEqual({
      name: 'no-arg',
      args: [],
      exit: 'nonzero',
      expect: 'empty.out',
      stderr: ['usage'],
    });
  });

  it('returns a null spec when the acceptance file is missing', async () => {
    const result = await loadAcceptance(dir('does-not-exist'));
    expect(result.acceptance).toBeNull();
    expect(result.errors).toEqual(['missing acceptance.json']);
  });

  it('returns a null spec when the mode is invalid', async () => {
    const result = await loadAcceptance(dir('bad-mode'));
    expect(result.acceptance).toBeNull();
  });
});

describe('loadHttpAcceptance', () => {
  it('parses a well-formed http spec with inline and fixture bodies', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(dir('http-good'));
    expect(errors).toEqual([]);
    expect(acceptance?.readyTimeoutMs).toBe(3000);
    expect(acceptance?.cases).toEqual([
      {
        name: 'root',
        request: { method: 'GET', path: '/' },
        expect: {
          status: 200,
          body: 'Hello, Dojo!\n',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        },
      },
      {
        name: 'echo',
        request: { method: 'POST', path: '/echo', bodyFixture: 'echo.in' },
        expect: { status: 200, bodyFixture: 'echo.out' },
      },
    ]);
  });

  it('rejects a request path without a leading slash', async () => {
    const { acceptance, errors } = await loadHttpAcceptance(
      dir('http-bad-path'),
    );
    expect(acceptance).toBeNull();
    expect(errors.join(' ')).toContain('request.path');
  });

  it('reports a missing body fixture', async () => {
    const { errors } = await loadHttpAcceptance(dir('http-missing-fixture'));
    expect(errors.join(' ')).toContain('missing fixture');
  });
});

describe('loadAcceptanceByKind', () => {
  it('tags a stdio spec with its kind', async () => {
    const { acceptance } = await loadAcceptanceByKind(dir('good'), 'stdio');
    expect(acceptance?.kind).toBe('stdio');
  });

  it('tags an http spec with its kind', async () => {
    const { acceptance } = await loadAcceptanceByKind(dir('http-good'), 'http');
    expect(acceptance?.kind).toBe('http');
  });

  it('validates http katas when asked for the http kind', async () => {
    expect(await validateAcceptance(dir('http-good'), 'http')).toEqual([]);
    expect(
      (await validateAcceptance(dir('http-bad-path'), 'http')).join(' '),
    ).toContain('request.path');
  });
});

describe('case options', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-acceptance-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** Write a kata directory holding this spec and these fixtures. */
  async function kata(
    spec: unknown,
    fixtures: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    await mkdir(join(root, 'fixtures'), { recursive: true });
    await writeFile(join(root, 'acceptance.json'), JSON.stringify(spec));
    for (const [name, contents] of Object.entries(fixtures)) {
      await writeFile(join(root, 'fixtures', name), contents);
    }
    return root;
  }

  it('parses env, compare, stdoutContains, stderr lists, and timeoutMs', async () => {
    const { acceptance, errors } = await loadAcceptance(
      await kata(
        {
          mode: 'arg',
          env: { APP_HOME: null },
          cases: [
            {
              name: 'help',
              args: ['-h'],
              stdoutContains: 'usage: tool',
              timeoutMs: 2000,
            },
            {
              name: 'json',
              args: [],
              env: { APP_MODE: 'json', TZ: 'Asia/Tokyo' },
              expect: 'out.json',
              compare: 'json',
            },
            {
              name: 'bad',
              args: ['-x'],
              exit: 2,
              stderr: ['tool', 'unknown'],
            },
          ],
        },
        { 'out.json': '{"ok": true}\n' },
      ),
    );
    expect(errors).toEqual([]);
    expect(acceptance).toEqual({
      mode: 'arg',
      env: { APP_HOME: null },
      cases: [
        {
          name: 'help',
          args: ['-h'],
          stdoutContains: ['usage: tool'],
          timeoutMs: 2000,
        },
        {
          name: 'json',
          args: [],
          env: { APP_MODE: 'json', TZ: 'Asia/Tokyo' },
          expect: 'out.json',
          compare: 'json',
        },
        { name: 'bad', args: ['-x'], exit: 2, stderr: ['tool', 'unknown'] },
      ],
    });
  });

  it('rejects unknown keys in the spec and in a case', async () => {
    const errors = await validateAcceptance(
      await kata({
        mode: 'arg',
        extra: true,
        cases: [{ name: 'a', args: [], stdoutContain: 'x' }],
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
    [{ stderr: ['ok', 2] }, '"stderr" must be a non-empty string'],
    [{ expect: 'out.json', compare: 'yaml' }, 'must be one of: bytes, json'],
    [{ compare: 'json' }, '"compare" needs an "expect" fixture'],
  ])('rejects the case option %j', async (option, message) => {
    const errors = await validateAcceptance(
      await kata(
        { mode: 'arg', cases: [{ name: 'a', args: [], ...option }] },
        { 'out.json': '{}' },
      ),
    );
    expect(errors.join('\n')).toContain(message);
  });

  it('rejects a JSON-compared fixture that is not JSON', async () => {
    const errors = await validateAcceptance(
      await kata(
        {
          mode: 'arg',
          cases: [{ name: 'a', args: [], expect: 'out.json', compare: 'json' }],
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
        env: { GREETING: 'hi', HOME: null },
        cases: [
          {
            name: 'api',
            request: { path: '/api' },
            expect: { body: '{"ok":true}', compare: 'json' },
            timeoutMs: 500,
          },
        ],
      }),
    );
    expect(errors).toEqual([]);
    expect(acceptance).toEqual({
      env: { GREETING: 'hi', HOME: null },
      cases: [
        {
          name: 'api',
          request: { path: '/api' },
          expect: { body: '{"ok":true}', compare: 'json' },
          timeoutMs: 500,
        },
      ],
    });
  });

  it('keeps PORT for the grader', async () => {
    const errors = await validateAcceptance(
      await kata({
        env: { PORT: '80' },
        cases: [{ name: 'a', request: { path: '/' }, expect: {} }],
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
            name: 'no-body',
            request: { path: '/' },
            expect: { compare: 'json' },
          },
          {
            name: 'bad-body',
            request: { path: '/' },
            expect: { body: '{oops', compare: 'json' },
          },
          {
            name: 'typo',
            request: { path: '/', bodyFixtures: 'x.in' },
            expect: {},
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

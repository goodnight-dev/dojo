import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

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
      stderr: 'usage',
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

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { HttpAcceptance } from '../src/acceptance.ts';
import { attemptEnv, gradeHttpAttempt } from '../src/httpGrade.ts';

// A small server used as the "solution under test": GET / greets, POST /echo
// mirrors the request body, anything else is 404. Run via `node solution.ts`
// (Node strips the types; it is never type-checked here).
const SERVER = `import { createServer } from 'node:http';

const port = Number(process.env.PORT);
createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Hello, Dojo!\\n');
    return;
  }
  if (req.method === 'POST' && req.url === '/echo') {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.writeHead(200);
      res.end(Buffer.concat(chunks));
    });
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(port, '127.0.0.1');
`;

describe('gradeHttpAttempt', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dojo-http-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function solution(
    source: string,
  ): Promise<{ solutionDir: string; fixturesDir: string }> {
    const solutionDir = join(root, 'typescript');
    const fixturesDir = join(root, 'fixtures');
    await mkdir(solutionDir, { recursive: true });
    await mkdir(fixturesDir, { recursive: true });
    await writeFile(join(solutionDir, 'package.json'), '{"type":"module"}\n');
    await writeFile(join(solutionDir, 'solution.ts'), source, 'utf8');
    return { solutionDir, fixturesDir };
  }

  it('passes a correct server across status, body, and headers', async () => {
    const { solutionDir, fixturesDir } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          name: 'root',
          request: { path: '/' },
          expect: {
            status: 200,
            body: 'Hello, Dojo!\n',
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          },
        },
        {
          name: 'not-found',
          request: { path: '/nope' },
          expect: { status: 404 },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toEqual(['pass', 'pass']);
  });

  it('echoes a POST body back', async () => {
    const { solutionDir, fixturesDir } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          name: 'echo',
          request: { method: 'POST', path: '/echo', body: 'ping\n' },
          expect: { status: 200, body: 'ping\n' },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('pass');
  });

  it('fails a body mismatch and shows both sides', async () => {
    const { solutionDir, fixturesDir } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        { name: 'root', request: { path: '/' }, expect: { body: 'Goodbye\n' } },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('output mismatch');
  });

  it('fails a wrong status code', async () => {
    const { solutionDir, fixturesDir } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        { name: 'root', request: { path: '/' }, expect: { status: 201 } },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('expected status 201, got 200');
  });

  it('fails a missing header', async () => {
    const { solutionDir, fixturesDir } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          name: 'root',
          request: { path: '/' },
          expect: { headers: { 'content-type': 'application/json' } },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('header');
  });

  it('reports a server that exits before becoming ready', async () => {
    const { solutionDir, fixturesDir } = await solution('process.exit(1);\n');
    const acceptance: HttpAcceptance = {
      cases: [
        { name: 'root', request: { path: '/' }, expect: { status: 200 } },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
      { readyTimeoutMs: 1000 },
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('exited before becoming ready');
  });

  it('reports a server that never binds within the timeout', async () => {
    const { solutionDir, fixturesDir } = await solution(
      'setTimeout(() => undefined, 10_000);\n',
    );
    const acceptance: HttpAcceptance = {
      cases: [
        { name: 'root', request: { path: '/' }, expect: { status: 200 } },
      ],
    };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      acceptance,
      { readyTimeoutMs: 500 },
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('did not become ready');
  });
});

describe('attemptEnv', () => {
  it('leaves non-perl environments unchanged', () => {
    const base: NodeJS.ProcessEnv = { PORT: '1' };
    expect(attemptEnv('typescript', '/nowhere', base)).toBe(base);
  });

  it('leaves perl unchanged when no kata-local lib exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-perlenv-'));
    try {
      const base: NodeJS.ProcessEnv = { PORT: '1' };
      expect(attemptEnv('perl', dir, base)).toBe(base);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('prepends a kata-local perl lib to PERL5LIB', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-perlenv-'));
    try {
      const lib = join(dir, 'local', 'lib', 'perl5');
      await mkdir(lib, { recursive: true });
      const result = attemptEnv('perl', dir, { PERL5LIB: '/existing' });
      expect(result.PERL5LIB).toBe(`${lib}${delimiter}/existing`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

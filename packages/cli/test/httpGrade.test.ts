import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { HttpAcceptance } from '../src/acceptance.ts';
import { gradeHttpAttempt } from '../src/httpGrade.ts';
import { parseManifest } from '../src/tree.ts';
import type { TreeSource } from '../src/tree.ts';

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

// A server for the case options: /env reports two variables, /json answers
// with JSON spelled differently from the expected body, and /slow answers late.
const OPTIONS_SERVER = [
  "import { createServer } from 'node:http';",
  '',
  'createServer((req, res) => {',
  "  if (req.url === '/env') {",
  // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated server.
  "    res.end(`${process.env.GREETING ?? '-'} ${process.env.TZ ?? '-'}`);",
  "  } else if (req.url === '/json') {",
  '    res.end(\'{ "b": [1.0], "a": 2 }\');',
  "  } else if (req.url === '/slow') {",
  '    setTimeout(() => res.end(), 2_000);',
  '  } else {',
  '    res.writeHead(404);',
  '    res.end();',
  '  }',
  "}).listen(Number(process.env.PORT), '127.0.0.1');",
  '',
].join('\n');

const TREE_SERVER = [
  "import { readFileSync, writeFileSync } from 'node:fs';",
  "import { createServer } from 'node:http';",
  '',
  'createServer((req, res) => {',
  "  if (req.method === 'PUT') {",
  '    const chunks = [];',
  "    req.on('data', (chunk) => chunks.push(chunk));",
  "    req.on('end', () => {",
  // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated server.
  '      writeFileSync(`uploads${req.url}`, Buffer.concat(chunks));',
  '      res.writeHead(201);',
  '      res.end();',
  '    });',
  '    return;',
  '  }',
  // eslint-disable-next-line no-template-curly-in-string -- ${...} here is a template literal in the generated server.
  '  res.end(readFileSync(`public${req.url}`));',
  "}).listen(Number(process.env.PORT), '127.0.0.1');",
  '',
].join('\n');

/** An inline tree from a manifest. */
function tree(manifest: Readonly<Record<string, unknown>>): TreeSource {
  const parsed = parseManifest(manifest, 'tree', [], false);
  if (parsed === null) {
    throw new Error('invalid test manifest');
  }
  return { inline: parsed };
}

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
      { readyTimeoutMs: 1_000 },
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

  it('starts the server with the spec env and TZ=UTC', async () => {
    const { solutionDir, fixturesDir } = await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      {
        env: { GREETING: 'hello' },
        cases: [
          {
            name: 'env',
            request: { path: '/env' },
            expect: { body: 'hello UTC' },
          },
        ],
      },
    );
    expect(report.cases).toEqual([{ name: 'env', status: 'pass' }]);
  });

  it('compares a JSON body as a value only when asked', async () => {
    const { solutionDir, fixturesDir } = await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      {
        cases: [
          {
            name: 'as-json',
            request: { path: '/json' },
            expect: { body: '{"a":2,"b":[1]}', compare: 'json' },
          },
          {
            name: 'as-bytes',
            request: { path: '/json' },
            expect: { body: '{"a":2,"b":[1]}' },
          },
        ],
      },
    );
    expect(report.cases.map((entry) => entry.status)).toEqual(['pass', 'fail']);
  });

  it('stops a request at its case time limit', async () => {
    const { solutionDir, fixturesDir } = await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      {
        cases: [
          {
            name: 'slow',
            request: { path: '/slow' },
            expect: {},
            timeoutMs: 200,
          },
        ],
      },
    );
    expect(report.cases).toEqual([
      {
        name: 'slow',
        status: 'fail',
        detail: 'request timed out after 200ms',
      },
    ]);
  });
  it('serves from the spec tree and checks the tree a request leaves', async () => {
    const { solutionDir, fixturesDir } = await solution(TREE_SERVER);
    const site = { 'public/index.txt': 'hello\n', 'uploads/': {} };
    const report = await gradeHttpAttempt(
      'typescript',
      solutionDir,
      fixturesDir,
      {
        tree: tree(site),
        cases: [
          {
            name: 'serves',
            request: { path: '/index.txt' },
            expect: { body: 'hello\n' },
          },
          {
            name: 'stores',
            request: { method: 'PUT', path: '/a.txt', body: 'a' },
            expect: { status: 201 },
            expectTree: tree({ ...site, 'uploads/a.txt': 'a' }),
          },
          {
            name: 'checks',
            request: { method: 'PUT', path: '/b.txt', body: 'b' },
            expect: { status: 201 },
            expectTree: tree({ ...site, 'uploads/a.txt': 'a' }),
          },
        ],
      },
    );
    expect(report.cases).toEqual([
      { name: 'serves', status: 'pass' },
      { name: 'stores', status: 'pass' },
      {
        name: 'checks',
        status: 'fail',
        detail: 'tree does not match (1 extra)\n  extra    uploads/b.txt',
      },
    ]);
  });
});

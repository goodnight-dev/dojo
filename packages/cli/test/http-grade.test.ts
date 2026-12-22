import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { HttpAcceptance } from '../src/acceptance.ts';
import { gradeHttpAttempt } from '../src/http-grade.ts';
import type { TreeSource } from '../src/tree.ts';
import { parseManifest } from '../src/tree.ts';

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

// A server for the case options: `/env` reports two variables, `/json`
// answers with JSON spelled differently from the expected body, and `/slow`
// answers late.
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
  const errors: string[] = [];
  const parsed = parseManifest(
    manifest,
    { isMetaAllowed: false, what: 'tree' },
    errors,
  );
  if (parsed === undefined) {
    throw new Error('invalid test manifest');
  }
  return { inline: parsed };
}

describe('gradeHttpAttempt', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'dojo-http-test-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function solution(
    source: string,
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
      source,
      'utf8',
    );
    return { fixturesDirectory, solutionDirectory };
  }

  it('passes a correct server across status, body, and headers', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          expect: {
            body: 'Hello, Dojo!\n',
            headers: { 'content-type': 'text/plain; charset=utf-8' },
            status: 200,
          },
          name: 'root',
          request: { path: '/' },
        },
        {
          expect: { status: 404 },
          name: 'not-found',
          request: { path: '/nope' },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases.map((entry) => entry.status)).toStrictEqual([
      'pass',
      'pass',
    ]);
  });

  it('echoes a POST body back', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          expect: { body: 'ping\n', status: 200 },
          name: 'echo',
          request: { body: 'ping\n', method: 'POST', path: '/echo' },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('pass');
  });

  it('fails a body mismatch and shows both sides', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        { expect: { body: 'Goodbye\n' }, name: 'root', request: { path: '/' } },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('output mismatch');
  });

  it('fails a wrong status code', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        { expect: { status: 201 }, name: 'root', request: { path: '/' } },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('expected status 201, got 200');
  });

  it('fails a missing header', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(SERVER);
    const acceptance: HttpAcceptance = {
      cases: [
        {
          expect: { headers: { 'content-type': 'application/json' } },
          name: 'root',
          request: { path: '/' },
        },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('header');
  });

  it('reports a server that exits before becoming ready', async () => {
    const { fixturesDirectory, solutionDirectory } =
      await solution('process.exit(1);\n');
    const acceptance: HttpAcceptance = {
      cases: [
        { expect: { status: 200 }, name: 'root', request: { path: '/' } },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
      { readyTimeoutMs: 1_000 },
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('exited before becoming ready');
  });

  it('reports a server that never binds within the timeout', async () => {
    const { fixturesDirectory, solutionDirectory } = await solution(
      'setTimeout(() => undefined, 10_000);\n',
    );
    const acceptance: HttpAcceptance = {
      cases: [
        { expect: { status: 200 }, name: 'root', request: { path: '/' } },
      ],
    };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      acceptance,
      { readyTimeoutMs: 500 },
    );
    expect(report.cases[0]?.status).toBe('fail');
    expect(report.cases[0]?.detail).toContain('did not become ready');
  });

  it('starts the server with the spec env and TZ=UTC', async () => {
    const { fixturesDirectory, solutionDirectory } =
      await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            expect: { body: 'hello UTC' },
            name: 'env',
            request: { path: '/env' },
          },
        ],
        env: { GREETING: 'hello' },
      },
    );
    expect(report.cases).toStrictEqual([{ name: 'env', status: 'pass' }]);
  });

  it('compares a JSON body as a value only when asked', async () => {
    const { fixturesDirectory, solutionDirectory } =
      await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            expect: { body: '{"a":2,"b":[1]}', compare: 'json' },
            name: 'as-json',
            request: { path: '/json' },
          },
          {
            expect: { body: '{"a":2,"b":[1]}' },
            name: 'as-bytes',
            request: { path: '/json' },
          },
        ],
      },
    );
    expect(report.cases.map((entry) => entry.status)).toStrictEqual([
      'pass',
      'fail',
    ]);
  });

  it('stops a request at its case time limit', async () => {
    const { fixturesDirectory, solutionDirectory } =
      await solution(OPTIONS_SERVER);
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            expect: {},
            name: 'slow',
            request: { path: '/slow' },
            timeoutMs: 200,
          },
        ],
      },
    );
    expect(report.cases).toStrictEqual([
      {
        detail: 'request timed out after 200ms',
        name: 'slow',
        status: 'fail',
      },
    ]);
  });

  it('serves from the spec tree and checks the tree a request leaves', async () => {
    const { fixturesDirectory, solutionDirectory } =
      await solution(TREE_SERVER);
    const site = { 'public/index.txt': 'hello\n', 'uploads/': {} };
    const report = await gradeHttpAttempt(
      {
        directory: solutionDirectory,
        fixturesDirectory,
        language: 'typescript',
      },
      {
        cases: [
          {
            expect: { body: 'hello\n' },
            name: 'serves',
            request: { path: '/index.txt' },
          },
          {
            expect: { status: 201 },
            expectTree: tree({ ...site, 'uploads/a.txt': 'a' }),
            name: 'stores',
            request: { body: 'a', method: 'PUT', path: '/a.txt' },
          },
          {
            expect: { status: 201 },
            expectTree: tree({ ...site, 'uploads/a.txt': 'a' }),
            name: 'checks',
            request: { body: 'b', method: 'PUT', path: '/b.txt' },
          },
        ],
        tree: tree(site),
      },
    );
    expect(report.cases).toStrictEqual([
      { name: 'serves', status: 'pass' },
      { name: 'stores', status: 'pass' },
      {
        detail: 'tree does not match (1 extra)\n  extra    uploads/b.txt',
        name: 'checks',
        status: 'fail',
      },
    ]);
  });
});

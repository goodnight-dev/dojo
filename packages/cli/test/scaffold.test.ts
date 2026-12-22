import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';

import type { Language } from '../src/kata.ts';
import type { ScaffoldContext, ScaffoldFile } from '../src/scaffold.ts';
import {
  resolveLanguages,
  scaffoldFiles,
  scaffoldKata,
} from '../src/scaffold.ts';

const ALL: readonly Language[] = ['typescript', 'python', 'perl'];
const CONTEXT: ScaffoldContext = {
  id: '01-io/01-read-a-file',
  kind: 'stdio',
  title: 'Read a File',
};
const HTTP_CONTEXT: ScaffoldContext = {
  id: '11-serve/01-hello',
  kind: 'http',
  title: 'Hello Server',
};

function contentsOf(language: Language, name: string): string {
  const match = scaffoldFiles(CONTEXT, language).find(
    (file) => file.name === name,
  );
  if (match === undefined) {
    throw new Error(`no scaffold file named "${name}" for ${language}`);
  }
  return match.contents;
}

function names(language: Language): readonly string[] {
  return scaffoldFiles(CONTEXT, language).map((file) => file.name);
}

describe('resolveLanguages', () => {
  it('defaults to every declared language when none are requested', () => {
    expect(resolveLanguages(ALL, [])).toStrictEqual({
      languages: ALL,
      ok: true,
    });
  });

  it('keeps a requested subset in the kata order', () => {
    expect(resolveLanguages(ALL, ['perl', 'typescript'])).toStrictEqual({
      languages: ['typescript', 'perl'],
      ok: true,
    });
  });

  it('rejects an unknown language', () => {
    const result = resolveLanguages(ALL, ['go']);
    assert(!result.ok, 'expected "go" to be rejected');
    expect(result.error).toContain('unknown language "go"');
  });

  it('rejects a language the kata does not declare', () => {
    const result = resolveLanguages(['typescript'], ['python']);
    assert(!result.ok, 'expected "python" to be rejected');
    expect(result.error).toContain('does not list language "python"');
  });
});

describe('scaffoldFiles', () => {
  it('emits a manifest and an entrypoint per language', () => {
    expect(names('typescript')).toStrictEqual([
      'package.json',
      'tsconfig.json',
      'solution.ts',
    ]);
    expect(names('python')).toStrictEqual(['pyproject.toml', 'solution.py']);
    expect(names('perl')).toStrictEqual(['cpanfile', 'solution.pl']);
  });

  it('derives a valid package name and embeds the kata id', () => {
    const manifest = contentsOf('typescript', 'package.json');
    expect(() => {
      JSON.parse(manifest);
    }).not.toThrow();
    expect(manifest).toContain('"name": "dojo-01-io-01-read-a-file"');
    expect(manifest).toContain('"type": "module"');
    expect(contentsOf('typescript', 'solution.ts')).toContain(
      '01-io/01-read-a-file: Read a File',
    );
  });

  it('pins the perl stub to a modern language version', () => {
    const pl = contentsOf('perl', 'solution.pl');
    expect(pl.startsWith('#!/usr/bin/env perl')).toBe(true);
    expect(pl).toContain('use v5.42;');
  });

  it('gives the perl stub a main sub and a call, like the others', () => {
    const pl = contentsOf('perl', 'solution.pl');
    expect(pl).toContain('sub main {');
    expect(pl).toContain('main();');
  });

  it('gives the typescript attempt a tsconfig that extends the base', () => {
    const tsconfig = contentsOf('typescript', 'tsconfig.json');
    expect(() => {
      JSON.parse(tsconfig);
    }).not.toThrow();
    expect(tsconfig).toContain('tsconfig.base.json');
    expect(tsconfig).toContain('"types": ["node"]');
  });
});

function httpContents(language: Language, name: string): string {
  const match = scaffoldFiles(HTTP_CONTEXT, language).find(
    (file) => file.name === name,
  );
  if (match === undefined) {
    throw new Error(`no scaffold file named "${name}" for ${language}`);
  }
  return match.contents;
}

describe('scaffoldFiles (http)', () => {
  it('keeps the same file names as the stdio kind', () => {
    expect(
      scaffoldFiles(HTTP_CONTEXT, 'typescript').map((f) => f.name),
    ).toStrictEqual(['package.json', 'tsconfig.json', 'solution.ts']);
    expect(
      scaffoldFiles(HTTP_CONTEXT, 'python').map((f) => f.name),
    ).toStrictEqual(['pyproject.toml', 'solution.py']);
    expect(
      scaffoldFiles(HTTP_CONTEXT, 'perl').map((f) => f.name),
    ).toStrictEqual(['cpanfile', 'solution.pl']);
  });

  it('scaffolds a node:http server bound to $PORT for typescript', () => {
    const ts = httpContents('typescript', 'solution.ts');
    expect(ts).toContain("from 'node:http'");
    expect(ts).toContain("process.env['PORT']");
    expect(ts).toContain("listen(port, '127.0.0.1')");
  });

  it('scaffolds an http.server bound to $PORT for python', () => {
    const py = httpContents('python', 'solution.py');
    expect(py).toContain('from http.server import');
    expect(py).toContain('os.environ["PORT"]');
    expect(py).toContain('def do_GET');
  });

  it('declares HTTP::Daemon for perl and reads $ENV{PORT}', () => {
    const pl = httpContents('perl', 'solution.pl');
    expect(pl).toContain('use v5.42;');
    expect(pl).toContain('use HTTP::Daemon');
    expect(pl).toContain('$ENV{PORT}');
    expect(httpContents('perl', 'cpanfile')).toContain(
      "requires 'HTTP::Daemon';",
    );
  });
});

function entrypoint(context: ScaffoldContext, language: Language): string {
  const file = scaffoldFiles(context, language, { bare: true }).find(
    (candidate) => candidate.name.startsWith('solution.'),
  );
  if (file === undefined) {
    throw new Error(`no entrypoint for ${language}`);
  }
  return file.contents;
}

function header(prefix: string, run: string): string {
  return [
    `${prefix} 01-io/01-read-a-file: Read a File`,
    `${prefix} Prompt: katas/01-io/01-read-a-file/kata.md`,
    `${prefix} Run: ${run}`,
    '',
  ].join('\n');
}

describe('scaffoldFiles (bare)', () => {
  it('leaves only the header comment in each entrypoint', () => {
    expect(entrypoint(CONTEXT, 'typescript')).toBe(
      header('//', 'node solution.ts'),
    );
    expect(entrypoint(CONTEXT, 'python')).toBe(
      header('#', 'python solution.py'),
    );
    expect(entrypoint(CONTEXT, 'perl')).toBe(
      `#!/usr/bin/env perl\n${header('#', 'perl solution.pl')}`,
    );
  });

  it('writes no server for an http kata, but says how to run one', () => {
    for (const language of ALL) {
      const contents = entrypoint(HTTP_CONTEXT, language);
      expect(contents).toContain('Run: PORT=8080 ');
      expect(contents).not.toMatch(/createServer|HTTPServer|HTTP::Daemon/v);
    }
  });

  it('keeps every manifest as a full scaffold writes it', () => {
    for (const context of [CONTEXT, HTTP_CONTEXT]) {
      for (const language of ALL) {
        const manifests = (isBare: boolean): readonly ScaffoldFile[] =>
          scaffoldFiles(context, language, { bare: isBare }).filter(
            (file) => !file.name.startsWith('solution.'),
          );
        expect(manifests(true)).toStrictEqual(manifests(false));
      }
    }
  });
});

describe('scaffoldKata', () => {
  let destination: string;

  beforeEach(async () => {
    destination = await mkdtemp(path.join(tmpdir(), 'dojo-scaffold-'));
  });

  afterEach(async () => {
    await rm(destination, { force: true, recursive: true });
  });

  it('creates each language directory with its files', async () => {
    const result = await scaffoldKata(CONTEXT, ALL, {
      destinationDirectory: destination,
    });
    expect(result.created.map((entry) => entry.language)).toStrictEqual(ALL);
    expect(result.skipped).toStrictEqual([]);
    const solution = await readFile(
      path.join(destination, 'perl', 'solution.pl'),
      'utf8',
    );
    expect(solution).toContain('use v5.42;');
  });

  it('writes bare entrypoints when asked', async () => {
    await scaffoldKata(CONTEXT, ['python'], {
      bare: true,
      destinationDirectory: destination,
    });
    const solution = await readFile(
      path.join(destination, 'python', 'solution.py'),
      'utf8',
    );
    expect(solution).toBe(
      [
        '# 01-io/01-read-a-file: Read a File',
        '# Prompt: katas/01-io/01-read-a-file/kata.md',
        '# Run: python solution.py',
        '',
      ].join('\n'),
    );
  });

  it('skips an existing language directory without clobbering it', async () => {
    await mkdir(path.join(destination, 'typescript'), { recursive: true });
    await writeFile(
      path.join(destination, 'typescript', 'solution.ts'),
      'mine',
      'utf8',
    );

    const result = await scaffoldKata(CONTEXT, ['typescript', 'python'], {
      destinationDirectory: destination,
    });
    expect(result.created.map((entry) => entry.language)).toStrictEqual([
      'python',
    ]);
    expect(result.skipped.map((entry) => entry.language)).toStrictEqual([
      'typescript',
    ]);

    const kept = await readFile(
      path.join(destination, 'typescript', 'solution.ts'),
      'utf8',
    );
    expect(kept).toBe('mine');
  });
});

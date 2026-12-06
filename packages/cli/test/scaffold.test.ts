import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Language } from '../src/kata.ts';
import {
  resolveLanguages,
  scaffoldFiles,
  scaffoldKata,
} from '../src/scaffold.ts';
import type { ScaffoldContext, ScaffoldFile } from '../src/scaffold.ts';

const ALL: readonly Language[] = ['typescript', 'python', 'perl'];
const CONTEXT: ScaffoldContext = {
  id: '01-io/01-read-a-file',
  title: 'Read a File',
  kind: 'stdio',
};
const HTTP_CONTEXT: ScaffoldContext = {
  id: '11-serve/01-hello',
  title: 'Hello Server',
  kind: 'http',
};

function names(language: Language): readonly string[] {
  return scaffoldFiles(CONTEXT, language).map((file) => file.name);
}

function contentsOf(language: Language, name: string): string {
  const match = scaffoldFiles(CONTEXT, language).find(
    (file) => file.name === name,
  );
  if (match === undefined) {
    throw new Error(`no scaffold file named "${name}" for ${language}`);
  }
  return match.contents;
}

describe('resolveLanguages', () => {
  it('defaults to every declared language when none are requested', () => {
    expect(resolveLanguages(ALL, [])).toEqual({ ok: true, languages: ALL });
  });

  it('keeps a requested subset in the kata order', () => {
    expect(resolveLanguages(ALL, ['perl', 'typescript'])).toEqual({
      ok: true,
      languages: ['typescript', 'perl'],
    });
  });

  it('rejects an unknown language', () => {
    const result = resolveLanguages(ALL, ['go']);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('unknown language "go"');
    }
  });

  it('rejects a language the kata does not declare', () => {
    const result = resolveLanguages(['typescript'], ['python']);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('does not list language "python"');
    }
  });
});

describe('scaffoldFiles', () => {
  it('emits a manifest and an entrypoint per language', () => {
    expect(names('typescript')).toEqual([
      'package.json',
      'tsconfig.json',
      'solution.ts',
    ]);
    expect(names('python')).toEqual(['pyproject.toml', 'solution.py']);
    expect(names('perl')).toEqual(['cpanfile', 'solution.pl']);
  });

  it('derives a valid package name and embeds the kata id', () => {
    const pkg = contentsOf('typescript', 'package.json');
    expect(() => {
      JSON.parse(pkg);
    }).not.toThrow();
    expect(pkg).toContain('"name": "dojo-01-io-01-read-a-file"');
    expect(pkg).toContain('"type": "module"');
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

describe('scaffoldFiles (http)', () => {
  function httpContents(language: Language, name: string): string {
    const match = scaffoldFiles(HTTP_CONTEXT, language).find(
      (file) => file.name === name,
    );
    if (match === undefined) {
      throw new Error(`no scaffold file named "${name}" for ${language}`);
    }
    return match.contents;
  }

  it('keeps the same file names as the stdio kind', () => {
    expect(
      scaffoldFiles(HTTP_CONTEXT, 'typescript').map((f) => f.name),
    ).toEqual(['package.json', 'tsconfig.json', 'solution.ts']);
    expect(scaffoldFiles(HTTP_CONTEXT, 'python').map((f) => f.name)).toEqual([
      'pyproject.toml',
      'solution.py',
    ]);
    expect(scaffoldFiles(HTTP_CONTEXT, 'perl').map((f) => f.name)).toEqual([
      'cpanfile',
      'solution.pl',
    ]);
  });

  it('scaffolds a node:http server bound to $PORT for typescript', () => {
    const ts = httpContents('typescript', 'solution.ts');
    expect(ts).toContain("from 'node:http'");
    expect(ts).toContain('process.env.PORT');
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

describe('scaffoldFiles (bare)', () => {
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
      expect(contents).not.toMatch(/createServer|HTTPServer|HTTP::Daemon/);
    }
  });

  it('keeps every manifest as a full scaffold writes it', () => {
    for (const context of [CONTEXT, HTTP_CONTEXT]) {
      for (const language of ALL) {
        const manifests = (bare: boolean): readonly ScaffoldFile[] =>
          scaffoldFiles(context, language, { bare }).filter(
            (file) => !file.name.startsWith('solution.'),
          );
        expect(manifests(true)).toEqual(manifests(false));
      }
    }
  });
});

describe('scaffoldKata', () => {
  let dest: string;

  beforeEach(async () => {
    dest = await mkdtemp(join(tmpdir(), 'dojo-scaffold-'));
  });

  afterEach(async () => {
    await rm(dest, { recursive: true, force: true });
  });

  it('creates each language directory with its files', async () => {
    const result = await scaffoldKata(CONTEXT, ALL, dest);
    expect(result.created.map((entry) => entry.language)).toEqual(ALL);
    expect(result.skipped).toEqual([]);
    const solution = await readFile(join(dest, 'perl', 'solution.pl'), 'utf8');
    expect(solution).toContain('use v5.42;');
  });

  it('writes bare entrypoints when asked', async () => {
    await scaffoldKata(CONTEXT, ['python'], dest, { bare: true });
    const solution = await readFile(
      join(dest, 'python', 'solution.py'),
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
    await mkdir(join(dest, 'typescript'), { recursive: true });
    await writeFile(join(dest, 'typescript', 'solution.ts'), 'mine', 'utf8');

    const result = await scaffoldKata(CONTEXT, ['typescript', 'python'], dest);
    expect(result.created.map((entry) => entry.language)).toEqual(['python']);
    expect(result.skipped.map((entry) => entry.language)).toEqual([
      'typescript',
    ]);

    const kept = await readFile(
      join(dest, 'typescript', 'solution.ts'),
      'utf8',
    );
    expect(kept).toBe('mine');
  });
});

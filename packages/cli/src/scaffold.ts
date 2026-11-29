import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { kebabCase } from '@goodnight-dev/string';

import { LANGUAGES } from './kata.ts';
import type { Language } from './kata.ts';

export interface ScaffoldContext {
  readonly id: string;
  readonly title: string;
}

export interface ScaffoldFile {
  readonly name: string;
  readonly contents: string;
}

export interface ScaffoldEntry {
  readonly language: Language;
  readonly dir: string;
}

export interface ScaffoldResult {
  readonly created: readonly ScaffoldEntry[];
  readonly skipped: readonly ScaffoldEntry[];
}

export type LanguageSelection =
  | { readonly ok: true; readonly languages: readonly Language[] }
  | { readonly ok: false; readonly error: string };

/**
 * Decide which languages to scaffold. With no explicit request, scaffold
 * every language the kata declares. Otherwise honor the request, rejecting
 * anything unknown or not declared by the kata, and return the survivors in
 * the kata's own order.
 */
export function resolveLanguages(
  declared: readonly Language[],
  requested: readonly string[],
): LanguageSelection {
  if (requested.length === 0) {
    return { ok: true, languages: declared };
  }
  const declaredSet = new Set<string>(declared);
  for (const name of requested) {
    if (!isLanguage(name)) {
      return {
        ok: false,
        error: `unknown language "${name}"; known: ${LANGUAGES.join(', ')}`,
      };
    }
    if (!declaredSet.has(name)) {
      return {
        ok: false,
        error: `kata does not list language "${name}"; declared: ${declared.join(', ')}`,
      };
    }
  }
  const requestedSet = new Set<string>(requested);
  return {
    ok: true,
    languages: declared.filter((lang) => requestedSet.has(lang)),
  };
}

/** Starter files for one language: its manifest(s) and an entrypoint. */
export function scaffoldFiles(
  context: ScaffoldContext,
  language: Language,
): readonly ScaffoldFile[] {
  switch (language) {
    case 'typescript':
      return typescriptFiles(context);
    case 'python':
      return pythonFiles(context);
    case 'perl':
      return perlFiles(context);
  }
}

/**
 * Write starter files for each language into `destDir/<language>`. An
 * existing language directory is left untouched, so work in progress is
 * never clobbered.
 */
export async function scaffoldKata(
  context: ScaffoldContext,
  languages: readonly Language[],
  destDir: string,
): Promise<ScaffoldResult> {
  const created: ScaffoldEntry[] = [];
  const skipped: ScaffoldEntry[] = [];
  for (const language of languages) {
    const dir = join(destDir, language);
    if (await pathExists(dir)) {
      skipped.push({ language, dir });
      continue;
    }
    await mkdir(dir, { recursive: true });
    for (const file of scaffoldFiles(context, language)) {
      await writeFile(join(dir, file.name), file.contents, 'utf8');
    }
    created.push({ language, dir });
  }
  return { created, skipped };
}

function typescriptFiles(context: ScaffoldContext): readonly ScaffoldFile[] {
  const solution = `${comment(context, '//', 'node solution.ts')}

async function main(): Promise<void> {
  // TODO: solve the kata
}

await main();
`;
  const manifest = `{
  "name": "${packageName(context.id)}",
  "version": "0.0.0",
  "private": true,
  "type": "module"
}
`;
  const tsconfig = `{
  "extends": "../../../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["solution.ts"]
}
`;
  return [
    { name: 'package.json', contents: manifest },
    { name: 'tsconfig.json', contents: tsconfig },
    { name: 'solution.ts', contents: solution },
  ];
}

function pythonFiles(context: ScaffoldContext): readonly ScaffoldFile[] {
  const solution = `${comment(context, '#', 'python solution.py')}


def main() -> None:
    # TODO: solve the kata
    pass


if __name__ == "__main__":
    main()
`;
  const manifest = `[project]
name = "${packageName(context.id)}"
version = "0.0.0"
requires-python = ">=3.14"
dependencies = []
`;
  return [
    { name: 'pyproject.toml', contents: manifest },
    { name: 'solution.py', contents: solution },
  ];
}

function perlFiles(context: ScaffoldContext): readonly ScaffoldFile[] {
  const solution = `#!/usr/bin/env perl
${comment(context, '#', 'perl solution.pl')}

use v5.42;

# TODO: solve the kata
sub main {
    return 0;
}

main();
`;
  const manifest = `# Declare this kata's CPAN dependencies here, then run: cpm install
# Core modules need no entry.
`;
  return [
    { name: 'cpanfile', contents: manifest },
    { name: 'solution.pl', contents: solution },
  ];
}

function comment(
  context: ScaffoldContext,
  prefix: string,
  run: string,
): string {
  return [
    `${context.id}: ${context.title}`,
    `Prompt: katas/${context.id}/kata.md`,
    `Run: ${run}`,
  ]
    .map((line) => `${prefix} ${line}`)
    .join('\n');
}

function packageName(id: string): string {
  return `dojo-${kebabCase(id)}`;
}

function isLanguage(value: string): value is Language {
  return (LANGUAGES as readonly string[]).includes(value);
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

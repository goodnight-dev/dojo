import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { kebabCase } from '@goodnight-dev/string';

import { LANGUAGES } from './kata.ts';
import type { Kind, Language } from './kata.ts';

export interface ScaffoldContext {
  readonly id: string;
  readonly title: string;
  readonly kind: Kind;
}

export interface ScaffoldOptions {
  /**
   * Give each entrypoint only its header comment, for a closed-book solve:
   * the `main` skeleton, or an http kata's server, is left to memory.
   */
  readonly bare?: boolean;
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
  options: ScaffoldOptions = {},
): readonly ScaffoldFile[] {
  const bare = options.bare ?? false;
  switch (language) {
    case 'typescript':
      return typescriptFiles(context, bare);
    case 'python':
      return pythonFiles(context, bare);
    case 'perl':
      return perlFiles(context, bare);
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
  options: ScaffoldOptions = {},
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
    for (const file of scaffoldFiles(context, language, options)) {
      await writeFile(join(dir, file.name), file.contents, 'utf8');
    }
    created.push({ language, dir });
  }
  return { created, skipped };
}

function typescriptFiles(
  context: ScaffoldContext,
  bare: boolean,
): readonly ScaffoldFile[] {
  let solution: string;
  if (bare) {
    solution = `${comment(context, '//', runLine(context, 'node solution.ts'))}\n`;
  } else if (context.kind === 'http') {
    solution = typescriptHttpSolution(context);
  } else {
    solution = typescriptStdioSolution(context);
  }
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

function typescriptStdioSolution(context: ScaffoldContext): string {
  return `${comment(context, '//', 'node solution.ts')}

async function main(): Promise<void> {
  // TODO: solve the kata
}

await main();
`;
}

function typescriptHttpSolution(context: ScaffoldContext): string {
  return `${comment(context, '//', 'PORT=8080 node solution.ts')}
import { createServer } from 'node:http';

const port = Number(process.env.PORT);

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    // TODO: respond as the kata requires
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('TODO\\n');
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(port, '127.0.0.1');
`;
}

function pythonFiles(
  context: ScaffoldContext,
  bare: boolean,
): readonly ScaffoldFile[] {
  let solution: string;
  if (bare) {
    solution = `${comment(context, '#', runLine(context, 'python solution.py'))}\n`;
  } else if (context.kind === 'http') {
    solution = pythonHttpSolution(context);
  } else {
    solution = pythonStdioSolution(context);
  }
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

function pythonStdioSolution(context: ScaffoldContext): string {
  return `${comment(context, '#', 'python solution.py')}


def main() -> None:
    # TODO: solve the kata
    pass


if __name__ == "__main__":
    main()
`;
}

function pythonHttpSolution(context: ScaffoldContext): string {
  return `${comment(context, '#', 'PORT=8080 python solution.py')}
import os
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    # http.server dispatches to a method named do_<HTTP-VERB>.
    def do_GET(self) -> None:
        # TODO: respond as the kata requires
        self.send_response(404)
        self.end_headers()


def main() -> None:
    port = int(os.environ["PORT"])
    server = HTTPServer(("127.0.0.1", port), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
`;
}

function perlFiles(
  context: ScaffoldContext,
  bare: boolean,
): readonly ScaffoldFile[] {
  const http = context.kind === 'http';
  let solution: string;
  if (bare) {
    solution = `#!/usr/bin/env perl\n${comment(context, '#', runLine(context, 'perl solution.pl'))}\n`;
  } else if (http) {
    solution = perlHttpSolution(context);
  } else {
    solution = perlStdioSolution(context);
  }
  return [
    {
      name: 'cpanfile',
      contents: http ? PERL_HTTP_CPANFILE : PERL_STDIO_CPANFILE,
    },
    { name: 'solution.pl', contents: solution },
  ];
}

function perlStdioSolution(context: ScaffoldContext): string {
  return `#!/usr/bin/env perl
${comment(context, '#', 'perl solution.pl')}

use v5.42;

# TODO: solve the kata
sub main {
    return 0;
}

main();
`;
}

function perlHttpSolution(context: ScaffoldContext): string {
  return `#!/usr/bin/env perl
${comment(context, '#', 'PORT=8080 perl solution.pl')}

use v5.42;

use Carp         qw(croak);
use HTTP::Daemon ();
use HTTP::Status qw(:constants);

sub main {
    my $daemon = HTTP::Daemon->new(
        LocalAddr => '127.0.0.1',
        LocalPort => $ENV{PORT},
    ) or croak "Could not bind to port $ENV{PORT}: $!";

    while ( my $conn = $daemon->accept ) {
        while ( my $req = $conn->get_request ) {
            $conn->send_error(RC_NOT_FOUND);    # TODO: route and respond
        }
    }
    return 0;
}

main();
`;
}

const PERL_STDIO_CPANFILE = `# Declare this kata's CPAN dependencies here, then run: cpm install
# Core modules need no entry.
`;

const PERL_HTTP_CPANFILE = `# This kata's CPAN dependencies. Install them into ./local with: cpm install
requires 'HTTP::Daemon';
`;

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

/** The command that runs an entrypoint by hand; a server needs a port. */
function runLine(context: ScaffoldContext, command: string): string {
  return context.kind === 'http' ? `PORT=8080 ${command}` : command;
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

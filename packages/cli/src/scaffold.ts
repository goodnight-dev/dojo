import { kebabCase } from '@goodnight-dev/utils/string';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { isMember } from './fields.ts';
import type { Kind, Language } from './kata.ts';
import { LANGUAGES } from './kata.ts';

export type LanguageSelection =
  | { readonly error: string; readonly ok: false }
  | { readonly languages: readonly Language[]; readonly ok: true };

export interface ScaffoldContext {
  readonly id: string;
  readonly kind: Kind;
  readonly title: string;
}

export interface ScaffoldEntry {
  readonly directory: string;
  readonly language: Language;
}

export interface ScaffoldFile {
  readonly contents: string;
  readonly name: string;
}

/** Where `scaffoldKata` writes each language's directory, and how. */
export interface ScaffoldKataOptions extends ScaffoldOptions {
  readonly destinationDirectory: string;
}

export interface ScaffoldOptions {
  /**
   * Give each entrypoint only its header comment, for a closed-book solve:
   * the `main` skeleton, or an `http` kata's server, is left to memory.
   */
  readonly bare?: boolean;
}

export interface ScaffoldResult {
  readonly created: readonly ScaffoldEntry[];
  readonly skipped: readonly ScaffoldEntry[];
}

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
    return { languages: declared, ok: true };
  }
  const declaredSet = new Set<string>(declared);
  for (const name of requested) {
    if (!isMember(LANGUAGES, name)) {
      return {
        error: `unknown language "${name}"; known: ${LANGUAGES.join(', ')}`,
        ok: false,
      };
    }
    if (!declaredSet.has(name)) {
      return {
        error: `kata does not list language "${name}"; declared: ${declared.join(', ')}`,
        ok: false,
      };
    }
  }
  const requestedSet = new Set<string>(requested);
  return {
    languages: declared.filter((lang) => requestedSet.has(lang)),
    ok: true,
  };
}

/** Starter files for one language: its manifest(s) and an entrypoint. */
export function scaffoldFiles(
  context: ScaffoldContext,
  language: Language,
  options: ScaffoldOptions = {},
): readonly ScaffoldFile[] {
  const files = {
    perl: perlFiles,
    python: pythonFiles,
    typescript: typescriptFiles,
  };
  return files[language](context, options.bare ?? false);
}

/**
 * Write starter files for each language into `destinationDirectory/<language>`.
 * An existing language directory is left untouched, so work in progress is
 * never clobbered.
 */
export async function scaffoldKata(
  context: ScaffoldContext,
  languages: readonly Language[],
  { destinationDirectory, ...options }: ScaffoldKataOptions,
): Promise<ScaffoldResult> {
  const outcomes = await Promise.all(
    languages.map(async (language) => {
      const entry = {
        directory: path.join(destinationDirectory, language),
        language,
      };
      if (await doesPathExist(entry.directory)) {
        return { entry, isCreated: false };
      }
      await mkdir(entry.directory, { recursive: true });
      await Promise.all(
        scaffoldFiles(context, language, options).map(async (file) => {
          await writeFile(
            path.join(entry.directory, file.name),
            file.contents,
            'utf8',
          );
        }),
      );
      return { entry, isCreated: true };
    }),
  );
  return {
    created: outcomes
      .filter((outcome) => outcome.isCreated)
      .map((outcome) => outcome.entry),
    skipped: outcomes
      .filter((outcome) => !outcome.isCreated)
      .map((outcome) => outcome.entry),
  };
}

function perlFiles(
  context: ScaffoldContext,
  isBare: boolean,
): readonly ScaffoldFile[] {
  const isHttp = context.kind === 'http';
  let solution: string;
  if (isBare) {
    solution = `#!/usr/bin/env perl\n${comment(context, '#', runLine(context, 'perl solution.pl'))}\n`;
  } else if (isHttp) {
    solution = perlHttpSolution(context);
  } else {
    solution = perlStdioSolution(context);
  }
  return [
    {
      contents: isHttp ? PERL_HTTP_CPANFILE : PERL_STDIO_CPANFILE,
      name: 'cpanfile',
    },
    { contents: solution, name: 'solution.pl' },
  ];
}

/* eslint-disable unicorn/no-incorrect-template-string-interpolation -- This
   template is a Perl program, where $ENV{PORT} reads Perl's environment hash. */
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
            $conn->send_error(RC_NOT_FOUND);    # Route and respond here.
        }
    }
    return 0;
}

main();
`;
}
/* eslint-enable unicorn/no-incorrect-template-string-interpolation -- The
   Perl program ends here. */

function perlStdioSolution(context: ScaffoldContext): string {
  return `#!/usr/bin/env perl
${comment(context, '#', 'perl solution.pl')}

use v5.42;

# Solve the kata here.
sub main {
    return 0;
}

main();
`;
}

function pythonFiles(
  context: ScaffoldContext,
  isBare: boolean,
): readonly ScaffoldFile[] {
  let solution: string;
  if (isBare) {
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
    { contents: manifest, name: 'pyproject.toml' },
    { contents: solution, name: 'solution.py' },
  ];
}

function pythonHttpSolution(context: ScaffoldContext): string {
  return `${comment(context, '#', 'PORT=8080 python solution.py')}
import os
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    # http.server dispatches to a method named do_<HTTP-VERB>.
    def do_GET(self) -> None:
        # Respond as the kata requires.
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

function pythonStdioSolution(context: ScaffoldContext): string {
  return `${comment(context, '#', 'python solution.py')}


def main() -> None:
    # Solve the kata here.
    pass


if __name__ == "__main__":
    main()
`;
}

function typescriptFiles(
  context: ScaffoldContext,
  isBare: boolean,
): readonly ScaffoldFile[] {
  let solution: string;
  if (isBare) {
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
    { contents: manifest, name: 'package.json' },
    { contents: tsconfig, name: 'tsconfig.json' },
    { contents: solution, name: 'solution.ts' },
  ];
}

function typescriptHttpSolution(context: ScaffoldContext): string {
  return String.raw`${comment(context, '//', 'PORT=8080 node solution.ts')}
import { createServer } from 'node:http';

const port = Number(process.env['PORT']);
const OK = 200;
const NOT_FOUND = 404;

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/') {
    // Respond as the kata requires.
    response.writeHead(OK, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('TODO\n');
    return;
  }
  response.writeHead(NOT_FOUND);
  response.end();
});

server.listen(port, '127.0.0.1');
`;
}

function typescriptStdioSolution(context: ScaffoldContext): string {
  return `${comment(context, '//', 'node solution.ts')}

async function main(): Promise<void> {
  // Solve the kata here.
}

await main();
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

async function doesPathExist(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function packageName(id: string): string {
  return `dojo-${kebabCase(id)}`;
}

/** The command that runs an entrypoint by hand; a server needs a port. */
function runLine(context: ScaffoldContext, command: string): string {
  return context.kind === 'http' ? `PORT=8080 ${command}` : command;
}

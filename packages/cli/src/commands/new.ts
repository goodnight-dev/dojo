import path from 'node:path';
import { parseArgs } from 'node:util';

import { USAGE_ERROR } from '../exit.ts';
import { loadKata } from '../kata.ts';
import { findRepositoryRoot, katasDirectory, matDirectory } from '../paths.ts';
import { resolveLanguages, scaffoldKata } from '../scaffold.ts';

export async function create(argv: readonly string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      bare: { type: 'boolean' },
      language: { multiple: true, short: 'l', type: 'string' },
    },
  });

  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write(
      'usage: dojo new <kata-id> [--language <lang>] [--bare]\n',
    );
    return USAGE_ERROR;
  }

  const root = findRepositoryRoot();
  const result = await loadKata(katasDirectory(root), id);
  if (result === undefined) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === undefined) {
    process.stderr.write(`Kata "${id}" is invalid; run: dojo validate ${id}\n`);
    return 1;
  }

  const { kata } = result;
  const selection = resolveLanguages(
    kata.meta.languages,
    values.language ?? [],
  );
  if (!selection.ok) {
    process.stderr.write(`error: ${selection.error}\n`);
    return USAGE_ERROR;
  }

  const destinationDirectory = path.join(
    matDirectory(root),
    kata.chapter,
    kata.slug,
  );
  const { created, skipped } = await scaffoldKata(
    { id: kata.id, kind: kata.meta.kind, title: kata.meta.title },
    selection.languages,
    destinationDirectory,
    { bare: values.bare ?? false },
  );

  for (const entry of created) {
    process.stdout.write(`created ${path.relative(root, entry.directory)}\n`);
  }
  for (const entry of skipped) {
    process.stdout.write(
      `skipped ${path.relative(root, entry.directory)} (exists)\n`,
    );
  }
  if (created.length === 0) {
    process.stdout.write('Nothing to scaffold; all target languages exist.\n');
  }
  return 0;
}

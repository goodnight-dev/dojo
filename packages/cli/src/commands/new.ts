import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

import { loadKata } from '../kata.ts';
import { findRepoRoot, katasDir, matDir } from '../paths.ts';
import { resolveLanguages, scaffoldKata } from '../scaffold.ts';

export async function create(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      language: { type: 'string', short: 'l', multiple: true },
      bare: { type: 'boolean' },
    },
    allowPositionals: true,
  });

  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write(
      'usage: dojo new <kata-id> [--language <lang>] [--bare]\n',
    );
    return 2;
  }

  const root = findRepoRoot();
  const result = await loadKata(katasDir(root), id);
  if (result === null) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === null) {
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
    return 2;
  }

  const destDir = join(matDir(root), kata.chapter, kata.slug);
  const { created, skipped } = await scaffoldKata(
    { id: kata.id, title: kata.meta.title, kind: kata.meta.kind },
    selection.languages,
    destDir,
    { bare: values.bare ?? false },
  );

  for (const entry of created) {
    process.stdout.write(`created ${relative(root, entry.dir)}\n`);
  }
  for (const entry of skipped) {
    process.stdout.write(`skipped ${relative(root, entry.dir)} (exists)\n`);
  }
  if (created.length === 0) {
    process.stdout.write('Nothing to scaffold; all target languages exist.\n');
  }
  return 0;
}

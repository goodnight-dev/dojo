import { parseArgs } from 'node:util';

import { loadKata } from '../kata.ts';
import { katasDir } from '../paths.ts';

export async function show(argv: readonly string[]): Promise<number> {
  const { positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
  });
  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write('usage: dojo show <kata-id>\n');
    return 2;
  }

  const result = await loadKata(katasDir(), id);
  if (result === null) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === null) {
    process.stderr.write(`Kata "${id}" is invalid:\n`);
    for (const message of result.errors) {
      process.stderr.write(`  - ${message}\n`);
    }
    return 1;
  }

  const { meta, body } = result.kata;
  const out = process.stdout;
  out.write(`${meta.title}\n`);
  out.write(`id:        ${result.kata.id}\n`);
  out.write(`kind:      ${meta.kind}\n`);
  out.write(`belt:      ${meta.belt}\n`);
  out.write(`topics:    ${meta.topics.join(', ')}\n`);
  out.write(`languages: ${meta.languages.join(', ')}\n`);
  if (meta.services.length > 0) {
    out.write(`services:  ${meta.services.join(', ')}\n`);
  }
  out.write(`\n${body}\n`);
  return 0;
}

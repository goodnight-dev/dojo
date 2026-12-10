import { parseArgs } from 'node:util';

import { USAGE_ERROR } from '../exit.ts';
import { loadKata, omitSections } from '../kata.ts';
import { katasDirectory } from '../paths.ts';

/** The sections a closed-book solve goes without. */
const CLOSED_BOOK_HIDDEN = ['Stretch Goals', 'References'] as const;

export async function show(argv: readonly string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      closed: { type: 'boolean' },
    },
  });
  const id = positionals[0];
  if (id === undefined) {
    process.stderr.write('usage: dojo show <kata-id> [--closed]\n');
    return USAGE_ERROR;
  }

  const result = await loadKata(katasDirectory(), id);
  if (result === undefined) {
    process.stderr.write(`Kata not found: ${id}\n`);
    return 1;
  }
  if (result.kata === undefined) {
    process.stderr.write(`Kata "${id}" is invalid:\n`);
    for (const message of result.errors) {
      process.stderr.write(`  - ${message}\n`);
    }
    return 1;
  }

  const { body, meta } = result.kata;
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
  const text =
    (values.closed ?? false) ? omitSections(body, CLOSED_BOOK_HIDDEN) : body;
  out.write(`\n${text}\n`);
  return 0;
}

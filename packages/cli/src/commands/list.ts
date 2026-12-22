import { parseArgs } from 'node:util';

import { isMember } from '../fields.ts';
import type { Kata } from '../kata.ts';
import { discoverKatas } from '../kata.ts';
import { katasDirectory } from '../paths.ts';

interface Filters {
  readonly belt?: string;
  readonly kind?: string;
  readonly lang?: string;
  readonly topic?: string;
}

export async function list(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    allowPositionals: false,
    args: [...argv],
    options: {
      belt: { type: 'string' },
      ids: { type: 'boolean' },
      kind: { type: 'string' },
      lang: { type: 'string' },
      topic: { type: 'string' },
    },
  });

  const results = await discoverKatas(katasDirectory());
  const katas = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== undefined)
    .filter((kata) => doesMatch(kata, values));

  if (values.ids ?? false) {
    for (const kata of katas) {
      process.stdout.write(`${kata.id}\n`);
    }
    return 0;
  }

  if (katas.length === 0) {
    process.stdout.write('No katas found.\n');
    return 0;
  }

  for (const kata of katas) {
    const { belt, kind, title } = kata.meta;
    process.stdout.write(`${kata.id}  [${belt}/${kind}]  ${title}\n`);
  }
  return 0;
}

function doesMatch(kata: Kata, filters: Filters): boolean {
  const { meta } = kata;
  if (filters.kind !== undefined && meta.kind !== filters.kind) {
    return false;
  }
  if (filters.belt !== undefined && meta.belt !== filters.belt) {
    return false;
  }
  if (filters.topic !== undefined && !meta.topics.includes(filters.topic)) {
    return false;
  }
  if (filters.lang !== undefined && !isMember(meta.languages, filters.lang)) {
    return false;
  }
  return true;
}

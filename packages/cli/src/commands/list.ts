import { parseArgs } from 'node:util';

import { discoverKatas } from '../kata.ts';
import type { Kata } from '../kata.ts';
import { katasDir } from '../paths.ts';

interface Filters {
  readonly kind?: string;
  readonly belt?: string;
  readonly topic?: string;
  readonly lang?: string;
}

export async function list(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      kind: { type: 'string' },
      belt: { type: 'string' },
      topic: { type: 'string' },
      lang: { type: 'string' },
      ids: { type: 'boolean' },
    },
    allowPositionals: false,
  });

  const results = await discoverKatas(katasDir());
  const katas = results
    .map((result) => result.kata)
    .filter((kata): kata is Kata => kata !== null)
    .filter((kata) => matches(kata, values));

  if (values.ids === true) {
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

function matches(kata: Kata, filters: Filters): boolean {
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
  if (
    filters.lang !== undefined &&
    !(meta.languages as readonly string[]).includes(filters.lang)
  ) {
    return false;
  }
  return true;
}

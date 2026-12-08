import { parseArgs } from 'node:util';

import { discoverKatas } from '../kata.ts';
import { katasDirectory } from '../paths.ts';

export async function validate(argv: readonly string[]): Promise<number> {
  const { positionals } = parseArgs({
    allowPositionals: true,
    args: [...argv],
  });
  const only = positionals[0];

  const results = await discoverKatas(katasDirectory());
  const scoped =
    only === undefined
      ? results
      : results.filter((result) => result.id === only);

  if (only !== undefined && scoped.length === 0) {
    process.stderr.write(`Kata not found: ${only}\n`);
    return 1;
  }

  let invalid = 0;
  for (const result of scoped) {
    if (result.errors.length === 0) {
      continue;
    }
    invalid += 1;
    process.stderr.write(`${result.id}\n`);
    for (const message of result.errors) {
      process.stderr.write(`  - ${message}\n`);
    }
  }

  if (invalid === 0) {
    process.stdout.write(`All ${String(scoped.length)} kata(s) valid.\n`);
    return 0;
  }
  process.stderr.write(
    `\n${String(invalid)} of ${String(scoped.length)} kata(s) invalid.\n`,
  );
  return 1;
}

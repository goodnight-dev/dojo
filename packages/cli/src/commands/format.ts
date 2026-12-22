import { parseArgs } from 'node:util';

import { runToolchain } from '../lintformat.ts';

export async function format(argv: readonly string[]): Promise<number> {
  parseArgs({ allowPositionals: true, args: [...argv] });
  return await runToolchain('format');
}

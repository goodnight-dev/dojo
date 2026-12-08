// 01-io/02-file-from-arg: Read a File from an Argument
// Prompt: katas/01-io/02-file-from-arg/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';

// process.argv holds node and this script before the arguments.
const FILENAME_INDEX = 2;

async function main(): Promise<void> {
  const filename = process.argv[FILENAME_INDEX];
  if (filename === undefined || filename === '') {
    process.stderr.write('Usage: node solution.ts <filename>\n');
    process.exitCode = 1;
    return;
  }
  try {
    const data = await readFile(filename);
    process.stdout.write(data);
  } catch {
    process.stderr.write(`Error reading file ${filename}\n`);
    process.exitCode = 1;
  }
}

await main();

// 01-io/02-file-from-arg: Read a File from an Argument
// Prompt: katas/01-io/02-file-from-arg/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';

async function main(): Promise<void> {
  const filename = process.argv[2];
  if (filename === undefined || filename === '') {
    process.stderr.write('Usage: node solution.ts <filename>\n');
    process.exit(1);
  }
  try {
    const data = await readFile(filename);
    process.stdout.write(data);
  } catch {
    process.stderr.write(`Error reading file ${filename}\n`);
    process.exit(1);
  }
}

await main();

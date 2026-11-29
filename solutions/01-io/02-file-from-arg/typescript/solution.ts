// 01-io/02-file-from-arg: Read a File from an Argument
// Prompt: katas/01-io/02-file-from-arg/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';

async function main(): Promise<void> {
  const filename = process.argv[2];
  if (!filename) {
    console.error('Usage: node solution.ts <filename>');
    process.exit(1);
  }
  try {
    const data = await readFile(filename);
    process.stdout.write(data);
  } catch {
    console.error(`Error reading file ${filename}`);
    process.exit(1);
  }
}

await main();

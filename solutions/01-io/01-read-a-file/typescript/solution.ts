// 01-io/01-read-a-file: Read a File
// Prompt: katas/01-io/01-read-a-file/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';

async function main(): Promise<void> {
  try {
    const fileContents = await readFile('input.txt');
    process.stdout.write(fileContents);
  } catch (error) {
    process.stderr.write(`Error reading file: ${String(error)}\n`);
    process.exitCode = 1;
  }
}

await main();

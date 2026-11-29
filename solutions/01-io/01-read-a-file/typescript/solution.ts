// 01-io/01-read-a-file: Read a File
// Prompt: katas/01-io/01-read-a-file/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';

async function main(): Promise<void> {
  try {
    const fileContents = await readFile('input.txt');
    process.stdout.write(fileContents);
  } catch (error) {
    console.error('Error reading file:', error);
    process.exit(1);
  }
}

await main();

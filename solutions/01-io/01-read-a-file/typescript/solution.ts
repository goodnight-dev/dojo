// 01-io/01-read-a-file: Read a File
// Prompt: katas/01-io/01-read-a-file/kata.md
// Run: node solution.ts
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stdout } from 'node:process';

async function main(): Promise<void> {
  const filePath = resolve('input.txt');
  try {
    const fileContents = await readFile(filePath);
    stdout.write(fileContents);
  } catch (error) {
    console.error('Error reading file:', error);
    process.exit(1);
  }
}

await main();

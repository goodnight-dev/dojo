#!/usr/bin/env node
import { activate } from './commands/activate.ts';
import { clean } from './commands/clean.ts';
import { completions } from './commands/completions.ts';
import { format } from './commands/format.ts';
import { grade } from './commands/grade.ts';
import { lint } from './commands/lint.ts';
import { list } from './commands/list.ts';
import { create } from './commands/new.ts';
import { next } from './commands/next.ts';
import { promote } from './commands/promote.ts';
import { show } from './commands/show.ts';
import { validate } from './commands/validate.ts';
import { errorMessage } from './error-message.ts';
import { USAGE_ERROR } from './exit.ts';
import { ignoreBrokenPipe } from './output.ts';

// A command gives its exit code: at once, or once the work it awaits is done.
type Command = (argv: readonly string[]) => number | Promise<number>;

const COMMANDS = new Map<string, Command>([
  ['activate', activate],
  ['clean', clean],
  ['completions', completions],
  ['format', format],
  ['grade', grade],
  ['lint', lint],
  ['list', list],
  ['new', create],
  ['next', next],
  ['promote', promote],
  ['show', show],
  ['validate', validate],
]);

const USAGE = `dojo - polyglot kata system

Usage: dojo <command> [options]

Commands:
  activate [shell]
  clean [kata-id] [--force]
  completions [shell]
  format
  grade [kata-id] [--language <lang>] [--solutions]
  lint
  list [--kind <k>] [--belt <b>] [--topic <t>] [--lang <l>] [--ids]
  new <kata-id> [--language <lang>] [--bare]
  next [--skip]
  promote <kata-id> [--language <lang>] [--force]
  show <kata-id> [--closed]
  validate [kata-id]
`;

/** process.argv holds node and this script before the command's arguments. */
const ARGUMENTS_START = 2;

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined) {
    process.stdout.write(USAGE);
    return USAGE_ERROR;
  }
  if (command === '--help' || command === '-h') {
    process.stdout.write(USAGE);
    return 0;
  }
  const handler = COMMANDS.get(command);
  if (handler === undefined) {
    process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
    return USAGE_ERROR;
  }
  return await handler(rest);
}

ignoreBrokenPipe(process.stdout);
ignoreBrokenPipe(process.stderr);

try {
  process.exitCode = await main(process.argv.slice(ARGUMENTS_START));
} catch (error) {
  process.stderr.write(`Error: ${errorMessage(error)}\n`);
  process.exitCode = 1;
}

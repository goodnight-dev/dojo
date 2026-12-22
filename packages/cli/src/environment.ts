import { existsSync } from 'node:fs';
import path from 'node:path';

import type { EnvironmentChanges } from './acceptance.ts';
import type { Language } from './kata.ts';

/**
 * Build the environment for an attempt. For Perl, put a kata-local CPAN install
 * (`<attemptDirectory>/local/lib/perl5`, where `cpm install` writes) on
 * `PERL5LIB`, so a solution's declared modules resolve. Other languages run
 * unchanged.
 */
export function attemptEnvironment(
  language: Language,
  attemptDirectory: string,
  base: Readonly<NodeJS.ProcessEnv>,
): Readonly<NodeJS.ProcessEnv> {
  if (language !== 'perl') {
    return base;
  }
  const libraryDirectory = path.join(attemptDirectory, 'local', 'lib', 'perl5');
  if (!existsSync(libraryDirectory)) {
    return base;
  }
  const existing = base['PERL5LIB'];
  const searchPath =
    existing === undefined || existing === ''
      ? libraryDirectory
      : `${libraryDirectory}${path.delimiter}${existing}`;
  return { ...base, PERL5LIB: searchPath };
}

/**
 * The environment every graded process starts from: the toolchain environment
 * (or the ambient one when mise is unavailable) with `TZ` pinned to UTC, so
 * dates and times format the same way on every machine.
 */
export function gradingEnvironment(
  base: Readonly<NodeJS.ProcessEnv> | undefined,
): Readonly<NodeJS.ProcessEnv> {
  return { ...(base ?? process.env), TZ: 'UTC' };
}

/**
 * Apply a spec's or a case's environment changes: a string sets a variable and
 * null removes it. Returns a new environment and leaves `base` untouched.
 */
export function withEnvironment(
  base: Readonly<NodeJS.ProcessEnv>,
  changes: EnvironmentChanges | undefined,
): Readonly<NodeJS.ProcessEnv> {
  if (changes === undefined) {
    return base;
  }
  const environment: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (changes[key] !== null) {
      environment[key] = value;
    }
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value !== null) {
      environment[key] = value;
    }
  }
  return environment;
}

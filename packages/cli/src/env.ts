import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import type { EnvChanges } from './acceptance.ts';
import type { Language } from './kata.ts';

/**
 * Build the environment for an attempt. For Perl, put a kata-local CPAN install
 * (`<attemptDir>/local/lib/perl5`, where `cpm install` writes) on `PERL5LIB`, so
 * a solution's declared modules resolve. Other languages run unchanged.
 */
export function attemptEnv(
  language: Language,
  attemptDir: string,
  base: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (language !== 'perl') {
    return base;
  }
  const libDir = join(attemptDir, 'local', 'lib', 'perl5');
  if (!existsSync(libDir)) {
    return base;
  }
  const existing = base.PERL5LIB;
  const PERL5LIB =
    existing !== undefined && existing !== ''
      ? `${libDir}${delimiter}${existing}`
      : libDir;
  return { ...base, PERL5LIB };
}

/**
 * The environment every graded process starts from: the toolchain environment
 * (or the ambient one when mise is unavailable) with `TZ` pinned to UTC, so
 * dates and times format the same way on every machine.
 */
export function gradingEnv(
  base: NodeJS.ProcessEnv | undefined,
): NodeJS.ProcessEnv {
  return { ...(base ?? process.env), TZ: 'UTC' };
}

/**
 * Apply a spec's or a case's environment changes: a string sets a variable and
 * null removes it. Returns a new environment and leaves `base` untouched.
 */
export function withEnv(
  base: NodeJS.ProcessEnv,
  changes: EnvChanges | undefined,
): NodeJS.ProcessEnv {
  if (changes === undefined) {
    return base;
  }
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (changes[key] !== null) {
      env[key] = value;
    }
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value !== null) {
      env[key] = value;
    }
  }
  return env;
}

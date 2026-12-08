import { describe, expect, it } from 'vitest';

import { resolveShell } from '../src/activate.ts';

describe('resolveShell', () => {
  it('prefers an explicit shell argument', () => {
    expect(resolveShell('fish', '/bin/zsh')).toBe('fish');
  });

  it('infers the shell from $SHELL when no argument is given', () => {
    expect(resolveShell(undefined, '/bin/zsh')).toBe('zsh');
    expect(resolveShell(undefined, '/usr/local/bin/bash')).toBe('bash');
  });

  it('treats an empty argument as absent and falls back to $SHELL', () => {
    expect(resolveShell('', '/bin/zsh')).toBe('zsh');
  });

  it('returns undefined when neither is available', () => {
    expect(resolveShell(undefined, undefined)).toBeUndefined();
    expect(resolveShell(undefined, '')).toBeUndefined();
  });
});

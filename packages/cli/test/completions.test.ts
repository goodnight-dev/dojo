import { describe, expect, it } from 'vitest';

import { COMPLETION_SHELLS, completionScript } from '../src/completions.ts';

describe('completionScript', () => {
  it('emits a zsh script that completes via dojo list --ids', () => {
    const script = completionScript('zsh');
    expect(script).toBeDefined();
    expect(script).toContain('compdef _dojo dojo');
    expect(script).toContain('dojo list --ids');
    expect(script).toContain('grade|show|validate|new|promote');
  });

  it('emits a bash script that completes via dojo list --ids', () => {
    const script = completionScript('bash');
    expect(script).toBeDefined();
    expect(script).toContain('complete -F _dojo dojo');
    expect(script).toContain('compgen -W');
    expect(script).toContain('dojo list --ids');
  });

  it('returns undefined for an unsupported shell', () => {
    expect(completionScript('fish')).toBeUndefined();
  });

  it('lists the shells it supports', () => {
    expect([...COMPLETION_SHELLS]).toStrictEqual(['zsh', 'bash']);
  });
});

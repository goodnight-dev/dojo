import { describe, expect, it } from 'vitest';

import { errorMessage } from '../src/error-message.ts';

describe('errorMessage', () => {
  it("gives an Error's message", () => {
    expect(errorMessage(new Error('no such file'))).toBe('no such file');
  });

  it('gives a thrown string as it is', () => {
    expect(errorMessage('stopped')).toBe('stopped');
  });

  it('shows any other thrown value as util.inspect does', () => {
    expect(errorMessage({ code: 'EACCES' })).toBe("{ code: 'EACCES' }");
  });
});

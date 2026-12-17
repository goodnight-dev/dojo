import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import { ignoreBrokenPipe } from '../src/output.ts';

/** An error as Node reports a failed write, with the system's error code. */
function writeError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`write ${code}`), { code, syscall: 'write' });
}

describe('ignoreBrokenPipe', () => {
  it('ignores EPIPE each time the stream reports it', () => {
    const stream = new Writable();
    ignoreBrokenPipe(stream);
    // Node's standard streams report EPIPE again on each later write.
    expect(() => {
      stream.emit('error', writeError('EPIPE'));
      stream.emit('error', writeError('EPIPE'));
    }).not.toThrow();
  });

  it('throws any other write error again', () => {
    const stream = new Writable();
    ignoreBrokenPipe(stream);
    const error = writeError('EIO');
    expect(() => stream.emit('error', error)).toThrow(error);
  });

  it('throws an error without a code again', () => {
    const stream = new Writable();
    ignoreBrokenPipe(stream);
    const error = new Error('not a system error');
    expect(() => stream.emit('error', error)).toThrow(error);
  });
});

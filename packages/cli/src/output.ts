import type { Writable } from 'node:stream';

/**
 * Keep a failed write to `stream` from ending the process once its reader has
 * gone.
 *
 * Node ignores SIGPIPE, so when the program reading the CLI's output exits
 * before the CLI has written everything, as `true` does at once and `head -1`
 * does once it has its line, the next write fails with EPIPE and the stream
 * emits an `'error'` event. Unhandled, that event is an uncaught exception:
 * Node prints a stack trace and exits with 1, whatever the command returned.
 * With this listener, the command finishes and exits with its own code.
 *
 * The listener stays on, since Node's standard streams are writable again by
 * the time the event fires, and a later write reports EPIPE once more. Any
 * other error is thrown again and ends the process, as before.
 */
export function ignoreBrokenPipe(stream: Writable): void {
  stream.on('error', (error) => {
    if (!('code' in error) || error.code !== 'EPIPE') {
      throw error;
    }
  });
}

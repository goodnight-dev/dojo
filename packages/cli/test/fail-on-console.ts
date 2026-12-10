import { format } from 'node:util';
import { afterAll, afterEach, expect } from 'vitest';

/**
 * A test that writes to the console fails. The CLI writes through
 * `process.stdout` and `process.stderr`, so console output during a test is a
 * debugging line left behind, or a warning from Node or a dependency. Each
 * method is replaced outright rather than spied on, so neither `restoreMocks`
 * nor a test's own `vi.restoreAllMocks()` can undo the check. A test that
 * expects console output mocks the method it checks, with `vi.spyOn`.
 */
const METHODS = ['debug', 'error', 'info', 'log', 'trace', 'warn'] as const;

/** What was written since the last check. */
const written: string[] = [];

function recorder(
  method: (typeof METHODS)[number],
): (...data: readonly unknown[]) => void {
  return (...data) => {
    written.push(`console.${method}: ${format(...data)}`);
  };
}

for (const method of METHODS) {
  Object.defineProperty(console, method, {
    configurable: true,
    value: recorder(method),
    writable: true,
  });
}

afterEach(() => {
  expect(
    written.splice(0),
    'the test, or a hook before it, wrote to the console',
  ).toStrictEqual([]);
});

// The file's own afterAll hooks run before this one.
afterAll(() => {
  expect(written.splice(0), 'a hook wrote to the console').toStrictEqual([]);
});

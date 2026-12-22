import { inspect } from 'node:util';

/**
 * The message of a caught value: an Error's message, a thrown string as it
 * is, and any other value as `util.inspect` shows it, where `String()` would
 * print `[object Object]` for an object.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : inspect(error);
}

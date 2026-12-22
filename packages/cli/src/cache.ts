import { isRecord } from '@goodnight-dev/utils/predicate';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { byCodeUnit } from './order.ts';
import { matDirectory, stateFile } from './paths.ts';

/** Spaces per level in the cache file, which stays readable. */
const JSON_INDENT = 2;

export interface CacheEntry {
  readonly fingerprint: string;
  readonly gradedAt: string;
  readonly pass: boolean;
}

export interface CacheSession {
  /** Forget every result. */
  readonly clear: () => void;
  /** Forget one kata's result. */
  readonly drop: (id: string) => void;
  /** Persist accumulated changes to disk. */
  readonly flush: () => void;
  /** Cached pass result when fresh, else undefined (the caller must grade). */
  readonly lookup: (id: string) => undefined | { readonly pass: boolean };
  /** Store a fresh grade result for `id`. */
  readonly record: (id: string, didPass: boolean) => void;
}

export interface FileStamp {
  readonly mtimeMs: number;
  readonly path: string;
}

/**
 * A grade to record: whether the attempt passed, the fingerprint of the files
 * graded, and when it was graded, which is now unless given.
 */
export interface Grade {
  readonly didPass: boolean;
  readonly fingerprint: string;
  readonly gradedAt?: Date;
}

export type GradeCache = Readonly<Record<string, CacheEntry>>;

/** Order-independent fingerprint of an attempt's files by relative path + mtime. */
export function fingerprint(stamps: readonly FileStamp[]): string {
  const canonical = stamps
    .map((stamp) => `${stamp.path}:${String(stamp.mtimeMs)}`)
    .toSorted(byCodeUnit)
    .join('\n');
  return createHash('sha256').update(canonical).digest('hex');
}

/** A cache entry is usable only when present and still fingerprint-matched. */
export function isFresh(
  entry: CacheEntry | undefined,
  current: string,
): entry is CacheEntry {
  return entry?.fingerprint === current;
}

/**
 * Open the grade cache as a unit of work: read it once, mutate in memory, and
 * `flush` the result. `grade` writes it, `next` reads it to skip re-grading an
 * unchanged attempt, and `clean` clears it. Freshness is keyed on the mtimes of
 * the mat attempt, so editing a solution without re-grading is a cache miss.
 */
export function openCache(root: string): CacheSession {
  const file = stateFile(root);
  let cache = readCache(file);
  const stampOf = (id: string): string => {
    const attempt = path.join(matDirectory(root), id);
    return fingerprint(stampDirectory(attempt));
  };
  return {
    clear() {
      cache = {};
    },
    drop(id) {
      cache = withoutEntry(cache, id);
    },
    flush() {
      writeCache(file, cache);
    },
    lookup(id) {
      const entry = cache[id];
      return isFresh(entry, stampOf(id)) ? { pass: entry.pass } : undefined;
    },
    record(id, pass) {
      cache = recordGrade(cache, id, {
        didPass: pass,
        fingerprint: stampOf(id),
      });
    },
  };
}

/** Parse the on-disk cache, discarding anything malformed. */
export function parseCache(text: string): GradeCache {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (!isRecord(raw)) {
    return {};
  }
  const out: Record<string, CacheEntry> = {};
  for (const [id, value] of Object.entries(raw)) {
    if (isCacheEntry(value)) {
      out[id] = value;
    }
  }
  return out;
}

export function readCache(file: string): GradeCache {
  if (!existsSync(file)) {
    return {};
  }
  try {
    return parseCache(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** Record (or replace) a kata's grade result, returning a new cache. */
export function recordGrade(
  cache: GradeCache,
  id: string,
  { didPass, fingerprint: fingerprintValue, gradedAt = new Date() }: Grade,
): GradeCache {
  return {
    ...cache,
    [id]: {
      fingerprint: fingerprintValue,
      gradedAt: gradedAt.toISOString(),
      pass: didPass,
    },
  };
}

export function serializeCache(cache: GradeCache): string {
  return `${JSON.stringify(cache, undefined, JSON_INDENT)}\n`;
}

/** Stat every file under `directory` (recursively) for fingerprinting. */
export function stampDirectory(directory: string): FileStamp[] {
  if (!existsSync(directory)) {
    return [];
  }
  const stamps: FileStamp[] = [];
  const walk = (current: string): void => {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        stamps.push({
          mtimeMs: statSync(full).mtimeMs,
          path: path.relative(directory, full),
        });
      }
    }
  };
  walk(directory);
  return stamps;
}

/** Drop a kata's entry, returning a new cache (unchanged when absent). */
export function withoutEntry(cache: GradeCache, id: string): GradeCache {
  if (!Object.hasOwn(cache, id)) {
    return cache;
  }
  const next: Record<string, CacheEntry> = {};
  for (const [key, entry] of Object.entries(cache)) {
    if (key !== id) {
      next[key] = entry;
    }
  }
  return next;
}

export function writeCache(file: string, cache: GradeCache): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, serializeCache(cache));
}

function isCacheEntry(value: unknown): value is CacheEntry {
  return (
    isRecord(value) &&
    typeof value['pass'] === 'boolean' &&
    typeof value['fingerprint'] === 'string' &&
    typeof value['gradedAt'] === 'string'
  );
}

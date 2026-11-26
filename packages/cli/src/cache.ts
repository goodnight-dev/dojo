import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { matDir, stateFile } from './paths.ts';

export interface CacheEntry {
  readonly pass: boolean;
  readonly fingerprint: string;
  readonly gradedAt: string;
}

export type GradeCache = Readonly<Record<string, CacheEntry>>;

export interface FileStamp {
  readonly path: string;
  readonly mtimeMs: number;
}

// --- pure core -------------------------------------------------------------

/** Order-independent fingerprint of an attempt's files by relative path + mtime. */
export function fingerprint(stamps: readonly FileStamp[]): string {
  const canonical = stamps
    .map((stamp) => `${stamp.path}:${String(stamp.mtimeMs)}`)
    .sort()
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

/** Record (or replace) a kata's grade result, returning a new cache. */
export function recordGrade(
  cache: GradeCache,
  id: string,
  pass: boolean,
  fingerprintValue: string,
  now: Date = new Date(),
): GradeCache {
  return {
    ...cache,
    [id]: { pass, fingerprint: fingerprintValue, gradedAt: now.toISOString() },
  };
}

/** Drop a kata's entry, returning a new cache (unchanged when absent). */
export function withoutEntry(cache: GradeCache, id: string): GradeCache {
  if (!(id in cache)) {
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

/** Parse the on-disk cache, discarding anything malformed. */
export function parseCache(text: string): GradeCache {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const record = raw as Record<string, unknown>;
  const out: Record<string, CacheEntry> = {};
  for (const [id, value] of Object.entries(record)) {
    if (isCacheEntry(value)) {
      out[id] = value;
    }
  }
  return out;
}

export function serializeCache(cache: GradeCache): string {
  return `${JSON.stringify(cache, null, 2)}\n`;
}

function isCacheEntry(value: unknown): value is CacheEntry {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.pass === 'boolean' &&
    typeof record.fingerprint === 'string' &&
    typeof record.gradedAt === 'string'
  );
}

// --- filesystem shell ------------------------------------------------------

/** Stat every file under `dir` (recursively) for fingerprinting. */
export function stampDir(dir: string): FileStamp[] {
  if (!existsSync(dir)) {
    return [];
  }
  const stamps: FileStamp[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        stamps.push({
          path: relative(dir, full),
          mtimeMs: statSync(full).mtimeMs,
        });
      }
    }
  };
  walk(dir);
  return stamps;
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

export function writeCache(file: string, cache: GradeCache): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, serializeCache(cache));
}

// --- session ---------------------------------------------------------------

export interface CacheSession {
  /** Cached pass result when fresh, else null (the caller must grade). */
  lookup(id: string): { readonly pass: boolean } | null;
  /** Store a fresh grade result for `id`. */
  record(id: string, pass: boolean): void;
  /** Forget one kata's result. */
  drop(id: string): void;
  /** Forget every result. */
  clear(): void;
  /** Persist accumulated changes to disk. */
  flush(): void;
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
  const stampOf = (id: string): string =>
    fingerprint(stampDir(join(matDir(root), id)));
  return {
    lookup(id) {
      const entry = cache[id];
      return isFresh(entry, stampOf(id)) ? { pass: entry.pass } : null;
    },
    record(id, pass) {
      cache = recordGrade(cache, id, pass, stampOf(id));
    },
    drop(id) {
      cache = withoutEntry(cache, id);
    },
    clear() {
      cache = {};
    },
    flush() {
      writeCache(file, cache);
    },
  };
}

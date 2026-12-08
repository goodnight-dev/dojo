import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { validateAcceptance } from './acceptance.ts';
import { parseFrontmatter } from './frontmatter.ts';
import type { Frontmatter, FrontmatterValue } from './frontmatter.ts';

export const KINDS = ['stdio', 'http'] as const;
export type Kind = (typeof KINDS)[number];

export const BELTS = [
  'white',
  'yellow',
  'orange',
  'green',
  'blue',
  'purple',
  'brown',
  'black',
] as const;
export type Belt = (typeof BELTS)[number];

export const LANGUAGES = ['typescript', 'python', 'perl'] as const;
export type Language = (typeof LANGUAGES)[number];

export const REQUIRED_SECTIONS = [
  'Problem',
  'Constraints',
  'Examples',
  'Acceptance Criteria',
] as const;

const DIR_PATTERN = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export interface KataMeta {
  readonly title: string;
  readonly kind: Kind;
  readonly belt: Belt;
  readonly topics: readonly string[];
  readonly languages: readonly Language[];
  readonly services: readonly string[];
  readonly estimate: string | null;
  readonly source: string | null;
}

export interface Kata {
  readonly id: string;
  readonly chapter: string;
  readonly slug: string;
  readonly path: string;
  readonly meta: KataMeta;
  readonly sections: readonly string[];
  readonly body: string;
}

export interface KataResult {
  readonly id: string;
  readonly path: string;
  readonly kata: Kata | null;
  readonly errors: readonly string[];
}

/** Parse and validate one kata from its directory names and raw document. */
export function buildKata(
  chapter: string,
  slug: string,
  path: string,
  source: string,
): KataResult {
  const id = `${chapter}/${slug}`;
  const errors: string[] = [];

  if (!DIR_PATTERN.test(chapter)) {
    errors.push(`chapter directory "${chapter}" must match NN-slug`);
  }
  if (!DIR_PATTERN.test(slug)) {
    errors.push(`kata directory "${slug}" must match NN-slug`);
  }

  const parsed = parseOrError(source);
  if (typeof parsed === 'string') {
    errors.push(parsed);
    return { id, path, kata: null, errors };
  }

  const meta = validateMeta(parsed.data, errors);
  const sections = parseSections(parsed.body);
  for (const required of REQUIRED_SECTIONS) {
    if (!sections.includes(required)) {
      errors.push(`missing required section "## ${required}"`);
    }
  }

  if (meta === null || errors.length > 0) {
    return { id, path, kata: null, errors };
  }
  return {
    id,
    path,
    errors,
    kata: { id, chapter, slug, path, meta, sections, body: parsed.body },
  };
}

export async function discoverKatas(
  dir: string,
): Promise<readonly KataResult[]> {
  const results: KataResult[] = [];
  const chapters = [...(await listDirs(dir))].sort();
  for (const chapter of chapters) {
    const slugs = [...(await listDirs(join(dir, chapter)))].sort();
    for (const slug of slugs) {
      const kataPath = join(dir, chapter, slug, 'kata.md');
      const source = await readFileOrNull(kataPath);
      if (source === null) {
        results.push({
          id: `${chapter}/${slug}`,
          path: kataPath,
          kata: null,
          errors: ['missing kata.md'],
        });
        continue;
      }
      const base = buildKata(chapter, slug, kataPath, source);
      results.push(await withAcceptance(base, join(dir, chapter, slug)));
    }
  }
  return results;
}

async function withAcceptance(
  base: KataResult,
  kataDir: string,
): Promise<KataResult> {
  const kind = base.kata?.meta.kind;
  if (kind === undefined) {
    return base;
  }
  const extra = await validateAcceptance(kataDir, kind);
  if (extra.length === 0) {
    return base;
  }
  return { ...base, kata: null, errors: [...base.errors, ...extra] };
}

export async function loadKata(
  dir: string,
  id: string,
): Promise<KataResult | null> {
  const results = await discoverKatas(dir);
  return results.find((result) => result.id === id) ?? null;
}

export function parseSections(body: string): readonly string[] {
  const sections: string[] = [];
  for (const line of body.split('\n')) {
    const heading = headingText(line);
    if (heading !== undefined) {
      sections.push(heading);
    }
  }
  return sections;
}

/**
 * A kata body without the named sections, each running from its `## `
 * heading to the next one or the end. A `## ` line inside a fenced code
 * block is not a heading. Everything else is kept as it was.
 */
export function omitSections(body: string, names: readonly string[]): string {
  const omitted = new Set(names);
  const kept: string[] = [];
  let fence: string | null = null;
  let skipping = false;
  for (const line of body.split('\n')) {
    if (fence === null) {
      const heading = headingText(line);
      if (heading !== undefined) {
        skipping = omitted.has(heading);
      }
      fence = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1] ?? null;
    } else if (closesFence(line, fence)) {
      fence = null;
    }
    if (!skipping) {
      kept.push(line);
    }
  }
  return kept.join('\n');
}

/**
 * The text of a `## ` heading, trimmed, or undefined when `line` is not one.
 * A single unbounded quantifier keeps the match linear in the line's length.
 */
function headingText(line: string): string | undefined {
  return /^##(\s.*)/su.exec(line)?.[1]?.trim();
}

/** Whether `line` closes a code block opened by `fence`, such as "```". */
function closesFence(line: string, fence: string): boolean {
  const marker = fence.charAt(0);
  const run = /^ {0,3}(`+|~+)\s*$/u.exec(line)?.[1];
  return run?.startsWith(marker) === true && run.length >= fence.length;
}

function parseOrError(source: string): Frontmatter | string {
  try {
    return parseFrontmatter(source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function validateMeta(
  data: Readonly<Record<string, FrontmatterValue>>,
  errors: string[],
): KataMeta | null {
  const known = new Set<string>(KNOWN_KEYS);
  for (const key of Object.keys(data)) {
    if (!known.has(key)) {
      errors.push(`unknown front-matter key "${key}"`);
    }
  }

  const title = asString(data, 'title', errors);
  const kind = asEnum(data, 'kind', KINDS, errors);
  const belt = asEnum(data, 'belt', BELTS, errors);
  const topics = asStringArray(data, 'topics', errors, true);
  const languages = asLanguageArray(data, 'languages', errors);
  const services = asStringArray(data, 'services', errors, false) ?? [];
  const estimate = asOptionalString(data, 'estimate', errors);
  const source = asOptionalString(data, 'source', errors);

  if (
    title === null ||
    kind === null ||
    belt === null ||
    topics === null ||
    languages === null
  ) {
    return null;
  }
  return { title, kind, belt, topics, languages, services, estimate, source };
}

const KNOWN_KEYS = [
  'title',
  'kind',
  'belt',
  'topics',
  'languages',
  'services',
  'estimate',
  'source',
] as const;

function asString(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: string[],
): string | null {
  const value = data[key];
  if (value === undefined) {
    errors.push(`missing required key "${key}"`);
    return null;
  }
  if (typeof value !== 'string') {
    errors.push(`"${key}" must be a string`);
    return null;
  }
  if (value === '') {
    errors.push(`"${key}" must not be empty`);
    return null;
  }
  return value;
}

function asOptionalString(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: string[],
): string | null {
  const value = data[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    errors.push(`"${key}" must be a string or null`);
    return null;
  }
  return value;
}

function asEnum<T extends string>(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  allowed: readonly T[],
  errors: string[],
): T | null {
  const value = data[key];
  if (value === undefined) {
    errors.push(`missing required key "${key}"`);
    return null;
  }
  if (typeof value !== 'string' || !isMember(allowed, value)) {
    errors.push(`"${key}" must be one of: ${allowed.join(', ')}`);
    return null;
  }
  return value;
}

function asStringArray(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: string[],
  required: boolean,
): readonly string[] | null {
  const value = data[key];
  if (value === undefined) {
    if (required) {
      errors.push(`missing required key "${key}"`);
    }
    return null;
  }
  if (typeof value === 'string' || value === null) {
    errors.push(`"${key}" must be an array`);
    return null;
  }
  if (required && value.length === 0) {
    errors.push(`"${key}" must not be empty`);
    return null;
  }
  return value;
}

function asLanguageArray(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: string[],
): readonly Language[] | null {
  const value = asStringArray(data, key, errors, true);
  if (value === null) {
    return null;
  }
  const invalid = value.filter((item) => !isMember(LANGUAGES, item));
  if (invalid.length > 0) {
    errors.push(`"${key}" has unknown languages: ${invalid.join(', ')}`);
    return null;
  }
  // Every item is a language now; the filter narrows the type to match.
  return value.filter((item) => isMember(LANGUAGES, item));
}

function isMember<T extends string>(
  allowed: readonly T[],
  value: string,
): value is T {
  return (allowed as readonly string[]).includes(value);
}

async function listDirs(dir: string): Promise<readonly string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function readFileOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

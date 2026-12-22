import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { validateAcceptance } from './acceptance.ts';
import { errorMessage } from './error-message.ts';
import type { ErrorList } from './fields.ts';
import { isMember } from './fields.ts';
import type { Frontmatter, FrontmatterValue } from './frontmatter.ts';
import { parseFrontmatter } from './frontmatter.ts';
import { byCodeUnit } from './order.ts';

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

const DIR_PATTERN = /^\d{2}-[0-9a-z]+(?:-[0-9a-z]+)*$/v;

export interface Kata {
  readonly body: string;
  readonly chapter: string;
  readonly id: string;
  readonly meta: KataMeta;
  readonly path: string;
  readonly sections: readonly string[];
  readonly slug: string;
}

export interface KataMeta {
  readonly belt: Belt;
  readonly estimate: string | undefined;
  readonly kind: Kind;
  readonly languages: readonly Language[];
  readonly services: readonly string[];
  readonly source: string | undefined;
  readonly title: string;
  readonly topics: readonly string[];
}

/**
 * Where a kata's document is: the names of its chapter's directory and its
 * own, and its path.
 */
export interface KataPlace {
  readonly chapter: string;
  readonly kataPath: string;
  readonly slug: string;
}

export interface KataResult {
  readonly errors: readonly string[];
  readonly id: string;
  readonly kata: Kata | undefined;
  readonly path: string;
}

/** A frontmatter key, and the values it may have. */
interface EnumField<T extends string> {
  readonly allowed: readonly T[];
  readonly key: string;
}

/** A frontmatter key holding a list, and whether it must hold an item. */
interface ListField {
  readonly isRequired: boolean;
  readonly key: string;
}

/** Parse and validate one kata from its raw document and where it is. */
export function buildKata(
  source: string,
  { chapter, kataPath, slug }: KataPlace,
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
    return { errors, id, kata: undefined, path: kataPath };
  }

  const meta = validateMeta(parsed.data, errors);
  const sections = parseSections(parsed.body);
  for (const required of REQUIRED_SECTIONS) {
    if (!sections.includes(required)) {
      errors.push(`missing required section "## ${required}"`);
    }
  }

  if (meta === undefined || errors.length > 0) {
    return { errors, id, kata: undefined, path: kataPath };
  }
  return {
    errors,
    id,
    kata: {
      body: parsed.body,
      chapter,
      id,
      meta,
      path: kataPath,
      sections,
      slug,
    },
    path: kataPath,
  };
}

export async function discoverKatas(
  directory: string,
): Promise<readonly KataResult[]> {
  const chapterNames = await listDirectories(directory);
  const chapters = chapterNames.toSorted(byCodeUnit);
  const byChapter = await Promise.all(
    chapters.map(async (chapter) => {
      const slugNames = await listDirectories(path.join(directory, chapter));
      const slugs = slugNames.toSorted(byCodeUnit);
      return await Promise.all(
        slugs.map(async (slug) => await loadKataAt(directory, chapter, slug)),
      );
    }),
  );
  return byChapter.flat();
}

export async function loadKata(
  directory: string,
  id: string,
): Promise<KataResult | undefined> {
  const results = await discoverKatas(directory);
  return results.find((result) => result.id === id);
}

/**
 * A kata body without the named sections, each running from its `## `
 * heading to the next one or the end. A `## ` line inside a fenced code
 * block is not a heading. Everything else is kept as it was.
 */
export function omitSections(body: string, names: readonly string[]): string {
  const omitted = new Set(names);
  const kept: string[] = [];
  let fence: string | undefined;
  let isSkipping = false;
  for (const line of body.split('\n')) {
    if (fence === undefined) {
      const heading = headingText(line);
      if (heading !== undefined) {
        isSkipping = omitted.has(heading);
      }
      fence = /^ {0,3}(?<fence>`{3,}|~{3,})/v.exec(line)?.groups?.['fence'];
    } else if (doesCloseFence(line, fence)) {
      fence = undefined;
    }
    if (!isSkipping) {
      kept.push(line);
    }
  }
  return kept.join('\n');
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

/** Whether `line` closes a code block opened by `fence`, such as "```". */
function doesCloseFence(line: string, fence: string): boolean {
  const marker = fence.charAt(0);
  const run = /^ {0,3}(?<run>`+|~+)\s*$/v.exec(line)?.groups?.['run'];
  return (
    run !== undefined && run.startsWith(marker) && run.length >= fence.length
  );
}

/**
 * The text of a `## ` heading, trimmed, or undefined when `line` is not one.
 * A single unbounded quantifier keeps the match linear in the line's length.
 */
function headingText(line: string): string | undefined {
  return /^##(?<text>\s.*)/sv.exec(line)?.groups?.['text']?.trim();
}

/** Load and check the kata in `directory/chapter/slug`. */
async function loadKataAt(
  directory: string,
  chapter: string,
  slug: string,
): Promise<KataResult> {
  const kataPath = path.join(directory, chapter, slug, 'kata.md');
  const source = await readFileOrUndefined(kataPath);
  if (source === undefined) {
    return {
      errors: ['missing kata.md'],
      id: `${chapter}/${slug}`,
      kata: undefined,
      path: kataPath,
    };
  }
  const base = buildKata(source, { chapter, kataPath, slug });
  return await withAcceptance(base, path.join(directory, chapter, slug));
}

function parseOrError(source: string): Frontmatter | string {
  try {
    return parseFrontmatter(source);
  } catch (error) {
    return errorMessage(error);
  }
}

function validateMeta(
  data: Readonly<Record<string, FrontmatterValue>>,
  errors: ErrorList,
): KataMeta | undefined {
  const known = new Set<string>(KNOWN_KEYS);
  for (const key of Object.keys(data)) {
    if (!known.has(key)) {
      errors.push(`unknown front-matter key "${key}"`);
    }
  }

  const title = asString(data, 'title', errors);
  const kind = asEnum(data, { allowed: KINDS, key: 'kind' }, errors);
  const belt = asEnum(data, { allowed: BELTS, key: 'belt' }, errors);
  const topics = asStringArray(
    data,
    { isRequired: true, key: 'topics' },
    errors,
  );
  const languages = asLanguageArray(data, 'languages', errors);
  const services =
    asStringArray(data, { isRequired: false, key: 'services' }, errors) ?? [];
  const estimate = asOptionalString(data, 'estimate', errors);
  const source = asOptionalString(data, 'source', errors);

  return title === undefined ||
    kind === undefined ||
    belt === undefined ||
    topics === undefined ||
    languages === undefined
    ? undefined
    : { belt, estimate, kind, languages, services, source, title, topics };
}

async function withAcceptance(
  base: KataResult,
  kataDirectory: string,
): Promise<KataResult> {
  const kind = base.kata?.meta.kind;
  if (kind === undefined) {
    return base;
  }
  const extra = await validateAcceptance(kataDirectory, kind);
  return extra.length === 0
    ? base
    : { ...base, errors: [...base.errors, ...extra], kata: undefined };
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

function asEnum<T extends string>(
  data: Readonly<Record<string, FrontmatterValue>>,
  { allowed, key }: EnumField<T>,
  errors: ErrorList,
): T | undefined {
  const value = data[key];
  if (value === undefined) {
    errors.push(`missing required key "${key}"`);
    return undefined;
  }
  if (typeof value !== 'string' || !isMember(allowed, value)) {
    errors.push(`"${key}" must be one of: ${allowed.join(', ')}`);
    return undefined;
  }
  return value;
}

function asLanguageArray(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: ErrorList,
): readonly Language[] | undefined {
  const value = asStringArray(data, { isRequired: true, key }, errors);
  if (value === undefined) {
    return undefined;
  }
  const invalid = value.filter((item) => !isMember(LANGUAGES, item));
  if (invalid.length > 0) {
    errors.push(`"${key}" has unknown languages: ${invalid.join(', ')}`);
    return undefined;
  }
  // Every item is a language now; the filter narrows the type to match.
  return value.filter((item) => isMember(LANGUAGES, item));
}

function asOptionalString(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: ErrorList,
): string | undefined {
  const value = data[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    errors.push(`"${key}" must be a string or null`);
    return undefined;
  }
  return value;
}

function asString(
  data: Readonly<Record<string, FrontmatterValue>>,
  key: string,
  errors: ErrorList,
): string | undefined {
  const value = data[key];
  if (value === undefined) {
    errors.push(`missing required key "${key}"`);
    return undefined;
  }
  if (typeof value !== 'string') {
    errors.push(`"${key}" must be a string`);
    return undefined;
  }
  if (value === '') {
    errors.push(`"${key}" must not be empty`);
    return undefined;
  }
  return value;
}

function asStringArray(
  data: Readonly<Record<string, FrontmatterValue>>,
  { isRequired, key }: ListField,
  errors: ErrorList,
): readonly string[] | undefined {
  const value = data[key];
  if (value === undefined) {
    if (isRequired) {
      errors.push(`missing required key "${key}"`);
    }
    return undefined;
  }
  if (typeof value === 'string' || value === null) {
    errors.push(`"${key}" must be an array`);
    return undefined;
  }
  if (isRequired && value.length === 0) {
    errors.push(`"${key}" must not be empty`);
    return undefined;
  }
  return value;
}

async function listDirectories(directory: string): Promise<readonly string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function readFileOrUndefined(
  filePath: string,
): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

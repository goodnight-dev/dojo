import { isRecord } from '@goodnight-dev/utils/predicate';
import type { Stats } from 'node:fs';
import {
  chmod,
  constants,
  copyFile,
  lstat,
  lutimes,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import { errorMessage } from './error-message.ts';
import type { ErrorList } from './fields.ts';
import { allInSequence, inSequence } from './sequence.ts';

/**
 * The modification time of every path in a copied tree unless its manifest
 * sets one: 2000-01-01T00:00:00Z, in seconds since the epoch.
 */
export const DEFAULT_MTIME = 946_684_800;
const DEFAULT_FILE_MODE = 0o644;
const DEFAULT_DIR_MODE = 0o755;
/** Read, write, and search for the owner alone, so it can clear a directory. */
const OWNER_ONLY_MODE = 0o700;
/** The permission bits of a mode, without the file type. */
const PERMISSION_BITS = 0o777;
const MS_PER_SECOND = 1_000;
/** A mode is written as three octal digits, such as 644. */
const OCTAL_RADIX = 8;
const MODE_DIGITS = 3;
/** How many paths a tree mismatch lists before it stops. */
const MAX_LISTED = 10;
/**
 * The longest directory path, in bytes, that clearing a tree descends into.
 * With a name of up to 255 bytes added, every path it touches stays under the
 * smallest system limit, macOS's 1024 bytes.
 */
const MAX_CLEARED_PATH = 512;
/**
 * How a file the walk listed is opened: a link put in its place fails the
 * open instead of being followed, and a FIFO opens without waiting for a
 * writer. Windows has neither flag, and `|` reads a missing one as 0.
 */
const OPEN_FILE_FLAGS =
  constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

export interface DirectoryEntry extends EntryBase {
  readonly kind: 'dir';
}

export interface FileEntry extends EntryBase {
  readonly contents: string;
  readonly kind: 'file';
}

/** A path as found on disk after a run. */
export interface FoundNode {
  readonly contents?: Buffer;
  readonly mode: number;
  readonly mtime: number;
  readonly target?: string;
  readonly type: NodeType;
}

export interface LinkEntry extends EntryBase {
  readonly kind: 'symlink';
  readonly target: string;
}

/** A manifest's entries, in path order. */
export type Manifest = readonly TreeEntry[];

/**
 * How a manifest is read: what an error calls it, and whether an entry may set
 * only the mode or time of a file already there, as beside a fixture directory.
 */
export interface ManifestOptions {
  readonly isMetaAllowed: boolean;
  readonly what: string;
}

/** The mode or time of a file that the fixture directory already holds. */
export interface MetaEntry extends EntryBase {
  readonly kind: 'meta';
}

/** What a path holds. */
export type NodeType = 'dir' | 'file' | 'other' | 'symlink';

/** A tree ready to copy into a directory or to compare with one. */
export interface Tree {
  /** The fixture directory to copy, if the tree has one. */
  readonly dir: string | undefined;
  readonly manifest: Manifest;
}

export interface TreeDifference {
  readonly change: 'changed' | 'extra' | 'missing';
  readonly detail?: string;
  /** The path, with a trailing "/" for a directory. */
  readonly path: string;
}

export type TreeEntry = DirectoryEntry | FileEntry | LinkEntry | MetaEntry;

/**
 * Where a tree comes from: a directory under fixtures/, with the manifest
 * beside it if there is one, or an inline manifest.
 */
export type TreeSource =
  { readonly fixture: string } | { readonly inline: Manifest };

/** A path as an expected tree describes it; mode and time only if declared. */
// eslint-disable-next-line functional/type-declaration-immutability -- `contents` is a Buffer, which has no read-only form.
export interface WantedNode {
  readonly contents?: Buffer;
  readonly mode?: number;
  readonly mtime?: number;
  readonly target?: string;
  readonly type: NodeType;
}

interface EntryBase {
  /** Permission bits, such as 0o644. Never set on a link. */
  readonly mode?: number;
  /** Modification time, in seconds since the epoch. */
  readonly mtime?: number;
  /** Relative and "/"-separated, without a trailing "/". */
  readonly path: string;
}

/** An optional field's parsed value; a parser returns undefined if invalid. */
interface Optional<T> {
  readonly value: T | undefined;
}

const ENTRY_KEYS = new Set(['contents', 'mode', 'mtime', 'symlink']);
const MODE_PATTERN = /^[0-7]{3}$/v;
const MTIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/v;
const CHANGES = ['missing', 'extra', 'changed'] as const;
const CHANGE_WIDTH = Math.max(...CHANGES.map((change) => change.length));
const TYPE_NAMES: Readonly<Record<NodeType, string>> = {
  dir: 'a directory',
  file: 'a file',
  other: 'a special file',
  symlink: 'a symbolic link',
};
/**
 * Error codes that mean a path changed after the walk listed it: it is gone
 * (ENOENT, or ENOTDIR once a directory above it is no longer one), a link
 * stands where a file was (ELOOP, from O_NOFOLLOW), or a link is no longer
 * one (EINVAL, from readlink).
 */
const CHANGED_CODES = new Set(['EINVAL', 'ELOOP', 'ENOENT', 'ENOTDIR']);

/** The paths a fixture directory holds, and what an error calls its manifest. */
interface DirectoryListing {
  readonly found: Readonly<ReadonlyMap<string, NodeType>>;
  readonly what: string;
}

/** What an object entry in a manifest declares. */
interface EntryFields {
  readonly contents: string | undefined;
  readonly mode: number | undefined;
  readonly mtime: number | undefined;
  readonly target: string | undefined;
}

/** An entry's key in its manifest, and how the manifest is read. */
interface EntryKey extends ManifestOptions {
  readonly key: string;
}

/** Where an entry sits, and what it may be. */
interface EntryPlace {
  readonly entryPath: string;
  readonly isDirectory: boolean;
  readonly isMetaAllowed: boolean;
  readonly label: string;
}

/** What a link entry declares, its target among it. */
interface LinkFields extends EntryFields {
  readonly target: string;
}

/**
 * The stack `drain` takes items off. It only takes them, so it uses `pop`
 * alone; the stack's owner may push more on meanwhile.
 */
interface Stack<T> {
  readonly pop: () => T | undefined;
}

interface Typed {
  readonly isDirectory: () => boolean;
  readonly isFile: () => boolean;
  readonly isSymbolicLink: () => boolean;
}

/**
 * Check a fixture tree for `dojo validate`: its directory exists and holds
 * only files and directories, and its manifest, if any, is valid and fits the
 * directory.
 */
export async function checkFixtureTree(
  fixturesDirectory: string,
  name: string,
  errors: ErrorList,
): Promise<void> {
  const directory = path.join(fixturesDirectory, name);
  let stats: Stats;
  try {
    stats = await lstat(directory);
  } catch {
    errors.push(`missing fixture tree "${name}"`);
    return;
  }
  if (!stats.isDirectory()) {
    errors.push(`fixture tree "${name}" is not a directory`);
    return;
  }
  const found = await walk(directory);
  for (const [entryPath, type] of found) {
    if (type === 'symlink') {
      errors.push(
        `fixture tree "${name}" holds a symbolic link, "${entryPath}"; declare it in ${manifestFile(name)} instead`,
      );
    } else if (type === 'other') {
      errors.push(
        `fixture tree "${name}" holds "${entryPath}", which is neither a file nor a directory`,
      );
    }
  }
  const manifest = await readManifestFile(fixturesDirectory, name, errors);
  const entries = manifest ?? [];
  for (const entry of entries) {
    checkAgainstDirectory(entry, { found, what: manifestFile(name) }, errors);
  }
}

/**
 * Compare the tree under `root` with an expected tree, leaving out paths that
 * match an `ignore` pattern. Returns undefined when they match, or the
 * differences, listed by path.
 */
export async function compareTree(
  root: string,
  expected: Tree,
  ignore: readonly string[] = [],
): Promise<string | undefined> {
  let differences: TreeDifference[];
  try {
    differences = diffTrees(
      await readExpected(expected, ignore),
      await readFound(root, ignore),
    );
  } catch (error) {
    return `could not read the tree: ${errorMessage(error)}`;
  }
  return differences.length === 0
    ? undefined
    : describeTreeDifferences(differences);
}

/** Summarize tree differences: counts, then up to MAX_LISTED paths. */
export function describeTreeDifferences(
  differences: readonly TreeDifference[],
): string {
  const ordered = CHANGES.flatMap((change) =>
    differences.filter((difference) => difference.change === change),
  );
  const counts = CHANGES.map((change) => ({
    change,
    count: differences.filter((difference) => difference.change === change)
      .length,
  }))
    .filter(({ count }) => count > 0)
    .map(({ change, count }) => `${String(count)} ${change}`);
  const lines = ordered
    .slice(0, MAX_LISTED)
    .map(
      ({ change, detail, path: entryPath }) =>
        `  ${change.padEnd(CHANGE_WIDTH)}  ${entryPath}${detail === undefined ? '' : `: ${detail}`}`,
    );
  if (ordered.length > MAX_LISTED) {
    lines.push(`  … and ${String(ordered.length - MAX_LISTED)} more`);
  }
  return [`tree does not match (${counts.join(', ')})`, ...lines].join('\n');
}

/**
 * Compare an expected tree with the tree found, path by path. A missing or
 * extra directory, or a path whose type changed, is reported once, without
 * the paths below it.
 */
export function diffTrees(
  expected: Readonly<ReadonlyMap<string, WantedNode>>,
  found: Readonly<ReadonlyMap<string, FoundNode>>,
): TreeDifference[] {
  const paths = [...new Set([...expected.keys(), ...found.keys()])].toSorted(
    byteOrder,
  );
  const covered = new Set<string>();
  const differences: TreeDifference[] = [];
  for (const entryPath of paths) {
    if (ancestors(entryPath).some((ancestor) => covered.has(ancestor))) {
      continue;
    }
    const want = expected.get(entryPath);
    const got = found.get(entryPath);
    if (want === undefined) {
      if (got !== undefined) {
        differences.push({ change: 'extra', path: shown(entryPath, got.type) });
        covered.add(entryPath);
      }
      continue;
    }
    if (got === undefined) {
      differences.push({
        change: 'missing',
        path: shown(entryPath, want.type),
      });
      covered.add(entryPath);
      continue;
    }
    const detail = nodeDifference(want, got);
    if (detail === undefined) {
      continue;
    }

    differences.push({
      change: 'changed',
      detail,
      path: shown(entryPath, want.type),
    });
    if (want.type !== got.type) {
      covered.add(entryPath);
    }
  }
  return differences;
}

/**
 * Whether a relative path matches a glob pattern. `*` and `?` match within a
 * path segment, `**` matches any number of whole segments, and both match
 * names that start with a dot. Everything else matches itself.
 */
export function doesMatchGlob(pattern: string, entryPath: string): boolean {
  return doesMatchSegments(pattern.split('/'), entryPath.split('/'));
}

/** Load a tree for grading. Its spec was validated, so a bad manifest throws. */
export async function loadTree(
  fixturesDirectory: string,
  source: TreeSource,
): Promise<Tree> {
  if ('inline' in source) {
    return { dir: undefined, manifest: source.inline };
  }
  const errors: string[] = [];
  const manifest = await readManifestFile(
    fixturesDirectory,
    source.fixture,
    errors,
  );
  if (manifest === undefined) {
    throw new Error(errors.join('\n'));
  }
  return { dir: path.join(fixturesDirectory, source.fixture), manifest };
}

/** The manifest file that sits beside a fixture directory. */
export function manifestFile(name: string): string {
  return `${name}.meta.json`;
}

/**
 * Copy a tree into `destination`, then normalize it: files get mode 644,
 * directories 755, and every path DEFAULT_MTIME, unless the manifest says
 * otherwise.
 */
export async function materializeTree(
  tree: Tree,
  destination: string,
): Promise<void> {
  if (tree.dir !== undefined) {
    await copyDirectory(tree.dir, destination);
  }
  await Promise.all(
    tree.manifest.map(async (entry) => {
      await createEntry(destination, entry);
    }),
  );
  await normalize(destination, tree.manifest);
}

/**
 * Parse a manifest: an object mapping relative paths to entries. A path that
 * ends in "/" is a directory. A string is a file's text; an object can give a
 * file's `contents`, a link's `symlink` target, a `mode` (three octal digits),
 * and an `mtime` (UTC, to the second). With `isMetaAllowed`, as beside a
 * fixture directory, an entry may set only the mode or time of a file already
 * there.
 */
export function parseManifest(
  value: Readonly<Record<string, unknown>>,
  { isMetaAllowed, what }: ManifestOptions,
  errors: ErrorList,
): Manifest | undefined {
  const entries: TreeEntry[] = [];
  let isValid = true;
  for (const [key, raw] of Object.entries(value)) {
    const entry = readEntry(raw, { isMetaAllowed, key, what }, errors);
    if (entry === undefined) {
      isValid = false;
    } else {
      entries.push(entry);
    }
  }
  return isValid && hasValidShape(entries, what, errors)
    ? entries.toSorted((a, b) => byteOrder(a.path, b.path))
    : undefined;
}

/**
 * Parse an optional `ignore`: a glob pattern or a list of them, each a
 * relative path.
 */
export function readIgnore(
  value: unknown,
  what: string,
  errors: ErrorList,
): Optional<readonly string[]> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  const patterns = typeof value === 'string' ? [value] : value;
  if (
    isStringList(patterns) &&
    patterns.length > 0 &&
    patterns.every((pattern) => isTreePath(pattern) && !pattern.endsWith('/'))
  ) {
    return { value: patterns };
  }
  errors.push(
    `${what} must be a glob pattern or a list of them, such as "**/*.log"`,
  );
  return undefined;
}

/**
 * Parse an optional `tree` or `expectTree`: the name of a directory under
 * fixtures/, or an inline manifest.
 */
export function readTreeSource(
  value: unknown,
  what: string,
  errors: ErrorList,
): Optional<TreeSource> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string') {
    if (isTreePath(value) && !value.endsWith('/')) {
      return { value: { fixture: value } };
    }
    errors.push(
      `${what} must name a directory under fixtures/, such as "root"`,
    );
    return undefined;
  }
  if (isRecord(value)) {
    const manifest = parseManifest(
      value,
      { isMetaAllowed: false, what },
      errors,
    );
    return manifest === undefined ? undefined : { value: { inline: manifest } };
  }
  errors.push(`${what} must name a fixture directory or map paths to entries`);
  return undefined;
}

/**
 * Delete a directory tree. If that fails, because a directory's mode keeps its
 * owner out, as a manifest or a solution may set, or because the tree is
 * nested past the system's path limit, as a copy that runs into itself leaves
 * it, clear the way (see `clearTree`) and try again.
 */
export async function removeTree(targetPath: string): Promise<void> {
  try {
    await rm(targetPath, { force: true, recursive: true });
  } catch {
    await clearTree(targetPath);
    await rm(targetPath, { force: true, recursive: true });
  }
}

/**
 * Remove a tree while an error is already on its way up: a failure here must
 * not take that error's place.
 */
export async function removeTreeQuietly(targetPath: string): Promise<void> {
  try {
    await removeTree(targetPath);
  } catch {
    // The error being handled matters more than a leftover directory.
  }
}

/** The directories above a relative path, outermost first. */
function ancestors(entryPath: string): string[] {
  const parts = entryPath.split('/');
  return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** Compare by UTF-8 bytes, which is code-point order. */
function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/** Check that a manifest entry fits the fixture directory beside it. */
function checkAgainstDirectory(
  entry: TreeEntry,
  { found, what }: DirectoryListing,
  errors: ErrorList,
): void {
  const key = entry.kind === 'dir' ? `${entry.path}/` : entry.path;
  const label = `${what} ${JSON.stringify(key)}`;
  const blocker = ancestors(entry.path).find((ancestor) => {
    const type = found.get(ancestor);
    return type !== undefined && type !== 'dir';
  });
  if (blocker !== undefined) {
    errors.push(
      `${label} is inside ${JSON.stringify(blocker)}, which is a file in the directory`,
    );
    return;
  }
  const existing = found.get(entry.path);
  if (entry.kind === 'dir') {
    if (existing !== undefined && existing !== 'dir') {
      errors.push(`${label} is a file in the directory`);
    }
  } else if (entry.kind === 'meta') {
    if (existing === 'dir') {
      errors.push(`${label} is a directory; end it with "/"`);
    } else if (existing !== 'file') {
      errors.push(`${label} is not a file in the directory`);
    }
  } else if (existing !== undefined) {
    errors.push(`${label} is already in the directory`);
  }
}

/**
 * Restore the owner's access to `directory`, and return its subdirectories,
 * each moved up to the top of `root` first if its path has grown too long.
 */
async function clearDirectory(
  root: string,
  directory: string,
): Promise<string[]> {
  await chmod(directory, OWNER_ONLY_MODE);
  const names = await readdir(directory);
  const subdirectories = await allInSequence(
    names,
    async (name): Promise<string | undefined> => {
      const fullPath = path.join(directory, name);
      const stats = await lstat(fullPath);
      if (!stats.isDirectory()) {
        return undefined;
      }
      if (Buffer.byteLength(fullPath) <= MAX_CLEARED_PATH) {
        return fullPath;
      }
      const moved = path.join(await mkdtemp(path.join(root, 'deep-')), name);
      await rename(fullPath, moved);
      return moved;
    },
  );
  return subdirectories.filter((entry) => entry !== undefined);
}

/**
 * Restore the owner's access to every directory under `root`, and move each
 * directory nested past MAX_CLEARED_PATH up into a new directory at the top,
 * so that no path left to delete is too long for the system.
 */
async function clearTree(root: string): Promise<void> {
  const pending = [root];
  // Each directory's subdirectories join the stack before the next is taken.
  const cleared = inSequence(
    drain(pending),
    async (directory) => await clearDirectory(root, directory),
  );
  for await (const subdirectories of cleared) {
    pending.push(...subdirectories);
  }
}

/** How a file's contents differ, if they were read on both sides. */
function contentsDifference(
  want: WantedNode,
  got: FoundNode,
): string | undefined {
  if (
    want.contents === undefined ||
    got.contents === undefined ||
    want.contents.equals(got.contents)
  ) {
    return undefined;
  }
  const at = firstDifference(want.contents, got.contents);
  return `contents differ at byte ${String(at)} (expected ${String(
    want.contents.length,
  )} bytes, got ${String(got.contents.length)})`;
}

async function copyDirectory(
  source: string,
  destination: string,
): Promise<void> {
  const entries = await readdir(source, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const from = path.join(source, entry.name);
      const to = path.join(destination, entry.name);
      if (entry.isDirectory()) {
        await mkdir(to, { recursive: true });
        await copyDirectory(from, to);
      } else if (entry.isFile()) {
        await copyFile(from, to);
      }
    }),
  );
}

async function createEntry(root: string, entry: TreeEntry): Promise<void> {
  const target = path.join(root, entry.path);
  switch (entry.kind) {
    case 'dir': {
      await mkdir(target, { recursive: true });
      break;
    }
    case 'file': {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, entry.contents);
      break;
    }
    case 'meta': {
      // Metadata only; the entry it describes is created on its own.
      break;
    }
    case 'symlink': {
      await mkdir(path.dirname(target), { recursive: true });
      await symlink(entry.target, target);
      break;
    }
  }
}

function declaredMeta(
  mode: number | undefined,
  mtime: number | undefined,
): { readonly mode?: number; readonly mtime?: number } {
  return {
    ...(mode !== undefined && { mode }),
    ...(mtime !== undefined && { mtime }),
  };
}

/**
 * The node a manifest entry declares, given the node already expected at its
 * path. A `meta` entry with no node there declares none.
 */
function declaredNode(
  entry: TreeEntry,
  expected: undefined | WantedNode,
): undefined | WantedNode {
  const declared = declaredMeta(entry.mode, entry.mtime);
  let node: undefined | WantedNode;
  switch (entry.kind) {
    case 'dir': {
      node = { type: 'dir', ...declared };
      break;
    }
    case 'file': {
      const contents = Buffer.from(entry.contents);
      node = { contents, type: 'file', ...declared };
      break;
    }
    case 'meta': {
      node = expected === undefined ? undefined : { ...expected, ...declared };
      break;
    }
    case 'symlink': {
      node = { target: entry.target, type: 'symlink', ...declared };
      break;
    }
  }
  return node;
}

function depth(entryPath: string): number {
  return entryPath.split('/').length;
}

function doesMatchSegments(
  pattern: readonly string[],
  parts: readonly string[],
): boolean {
  const [head, ...rest] = pattern;
  if (head === undefined) {
    return parts.length === 0;
  }
  if (head === '**') {
    for (let skip = 0; skip <= parts.length; skip += 1) {
      if (doesMatchSegments(rest, parts.slice(skip))) {
        return true;
      }
    }
    return false;
  }
  const [part, ...others] = parts;
  return (
    part !== undefined &&
    segmentPattern(head).test(part) &&
    doesMatchSegments(rest, others)
  );
}

/** Whether a link at `path` to `target` points inside the tree. */
function doesStayInside(entryPath: string, target: string): boolean {
  if (target === '' || target.startsWith('/') || target.includes('\0')) {
    return false;
  }
  const resolved = path.posix.normalize(
    path.posix.join(path.posix.dirname(entryPath), target),
  );
  return resolved !== '..' && !resolved.startsWith('../');
}

/** Take items off the end of `stack` until it is empty, new ones included. */
function* drain<T>(stack: Stack<T>): Generator<T, void, undefined> {
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    yield item;
  }
}

/** The entry that an object entry's fields describe, by where it sits. */
function entryFromFields(
  fields: EntryFields,
  place: EntryPlace,
  errors: ErrorList,
): TreeEntry | undefined {
  const { contents, target } = fields;
  const { entryPath, label } = place;
  const declared = declaredMeta(fields.mode, fields.mtime);
  if (place.isDirectory) {
    if (contents !== undefined || target !== undefined) {
      errors.push(
        `${label} is a directory, so it cannot have "contents" or "symlink"`,
      );
      return undefined;
    }
    return { kind: 'dir', path: entryPath, ...declared };
  }
  if (contents !== undefined && target !== undefined) {
    errors.push(`${label} cannot have both "contents" and "symlink"`);
    return undefined;
  }
  if (target !== undefined) {
    return readLinkEntry({ ...fields, target }, place, errors);
  }
  if (contents !== undefined) {
    return { contents, kind: 'file', path: entryPath, ...declared };
  }
  return readMetaEntry(fields, place, errors);
}

function firstDifference(a: Buffer, b: Buffer): number {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if (a[index] !== b[index]) {
      return index;
    }
  }
  return length;
}

function formatUtc(seconds: number): string {
  return new Date(seconds * MS_PER_SECOND)
    .toISOString()
    .replace(/\.\d+Z$/v, 'Z');
}

/** Reject a path declared twice, or a path inside one that is not a directory. */
function hasValidShape(
  entries: readonly TreeEntry[],
  what: string,
  errors: ErrorList,
): boolean {
  const kinds = new Map<string, TreeEntry['kind']>();
  let isValid = true;
  for (const entry of entries) {
    if (kinds.has(entry.path)) {
      errors.push(`${what} declares ${JSON.stringify(entry.path)} twice`);
      isValid = false;
    }
    kinds.set(entry.path, entry.kind);
  }
  for (const entry of entries) {
    for (const ancestor of ancestors(entry.path)) {
      const kind = kinds.get(ancestor);
      if (kind === undefined || kind === 'dir') {
        continue;
      }

      errors.push(
        `${what} ${JSON.stringify(ancestor)} is not a directory, so it cannot hold ${JSON.stringify(entry.path)}`,
      );
      isValid = false;
    }
  }
  return isValid;
}

/** Whether an error means the path changed after the walk listed it. */
function isChange(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    CHANGED_CODES.has(error.code)
  );
}

function isIgnored(entryPath: string, ignore: readonly string[]): boolean {
  return [...ancestors(entryPath), entryPath].some((candidate) =>
    ignore.some((pattern) => doesMatchGlob(pattern, candidate)),
  );
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === 'string')
  );
}

/** A relative "/"-separated path with no empty, ".", or ".." part. */
function isTreePath(entryPath: string): boolean {
  const body = entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;
  return (
    body !== '' &&
    !body.includes('\\') &&
    !body.includes('\0') &&
    body.split('/').every((part) => !['', '.', '..'].includes(part))
  );
}

/** How a link's target differs from the one declared. */
function linkDifference(want: WantedNode, got: FoundNode): string | undefined {
  if (want.target === undefined || want.target === got.target) {
    return undefined;
  }
  return `expected a link to ${JSON.stringify(want.target)}, got ${JSON.stringify(
    got.target ?? '',
  )}`;
}

/** How a declared mode or time differs from the one found. */
function metaDifference(want: WantedNode, got: FoundNode): string | undefined {
  if (want.mode !== undefined && want.mode !== got.mode) {
    return `expected mode ${octal(want.mode)}, got ${octal(got.mode)}`;
  }
  if (want.mtime !== undefined && want.mtime !== got.mtime) {
    return `expected mtime ${formatUtc(want.mtime)}, got ${formatUtc(got.mtime)}`;
  }
  return undefined;
}

function nodeDifference(want: WantedNode, got: FoundNode): string | undefined {
  return want.type === got.type
    ? (contentsDifference(want, got) ??
        linkDifference(want, got) ??
        metaDifference(want, got))
    : `expected ${TYPE_NAMES[want.type]}, got ${TYPE_NAMES[got.type]}`;
}

/** A node of `type` with the mode and time that `stats` holds. */
function nodeFromStats(stats: Stats, type: NodeType): FoundNode {
  return {
    mode: stats.mode & PERMISSION_BITS,
    mtime: Math.floor(stats.mtimeMs / MS_PER_SECOND),
    type,
  };
}

function nodeType(entry: Typed): NodeType {
  if (entry.isSymbolicLink()) {
    return 'symlink';
  }
  if (entry.isDirectory()) {
    return 'dir';
  }
  return entry.isFile() ? 'file' : 'other';
}

async function normalize(root: string, manifest: Manifest): Promise<void> {
  const declared = new Map(manifest.map((entry) => [entry.path, entry]));
  const paths = [...(await walk(root))];
  // Times first: setting a mode never changes a time, and a directory whose
  // new mode shuts out its owner would block the paths below it.
  await Promise.all(
    paths.map(async ([entryPath, type]) => {
      const seconds = declared.get(entryPath)?.mtime ?? DEFAULT_MTIME;
      const full = path.join(root, entryPath);
      if (type === 'symlink') {
        await lutimes(full, seconds, seconds);
      } else {
        await utimes(full, seconds, seconds);
      }
    }),
  );
  await utimes(root, DEFAULT_MTIME, DEFAULT_MTIME);
  // Deepest first, so a directory's mode is set after its contents' modes.
  paths.sort(([a], [b]) => depth(b) - depth(a));
  await allInSequence(paths, async ([entryPath, type]) => {
    if (type === 'symlink') {
      return;
    }
    const fallback = type === 'dir' ? DEFAULT_DIR_MODE : DEFAULT_FILE_MODE;
    await chmod(
      path.join(root, entryPath),
      declared.get(entryPath)?.mode ?? fallback,
    );
  });
}

function octal(mode: number): string {
  return mode.toString(OCTAL_RADIX).padStart(MODE_DIGITS, '0');
}

/** Epoch seconds for a time written YYYY-MM-DDTHH:MM:SSZ, or undefined. */
function parseUtc(text: string): number | undefined {
  if (!MTIME_PATTERN.test(text)) {
    return undefined;
  }
  const seconds = Date.parse(text) / MS_PER_SECOND;
  // A date such as 2024-02-30 may roll over into March; a real one formats
  // back to the same text.
  return Number.isNaN(seconds) || formatUtc(seconds) !== text
    ? undefined
    : seconds;
}

function readEntry(
  raw: unknown,
  { isMetaAllowed, key, what }: EntryKey,
  errors: ErrorList,
): TreeEntry | undefined {
  if (!isTreePath(key)) {
    errors.push(`${what} has an invalid path ${JSON.stringify(key)}`);
    return undefined;
  }
  const label = `${what} ${JSON.stringify(key)}`;
  const isDirectory = key.endsWith('/');
  const entryPath = isDirectory ? key.slice(0, -1) : key;
  if (typeof raw !== 'string') {
    const fields = readEntryFields(raw, label, errors);
    return fields === undefined
      ? undefined
      : entryFromFields(
          fields,
          { entryPath, isDirectory, isMetaAllowed, label },
          errors,
        );
  }
  if (isDirectory) {
    errors.push(`${label} is a directory, so it cannot have contents`);
    return undefined;
  }
  return { contents: raw, kind: 'file', path: entryPath };
}

/** Read the keys of an object entry, reporting each one that is wrong. */
function readEntryFields(
  raw: unknown,
  label: string,
  errors: ErrorList,
): EntryFields | undefined {
  if (!isRecord(raw)) {
    errors.push(`${label} must be a string or an object`);
    return undefined;
  }
  const unknown = Object.keys(raw).filter((name) => !ENTRY_KEYS.has(name));
  for (const name of unknown) {
    errors.push(`${label} has an unknown key "${name}"`);
  }
  const mode = readMode(raw['mode'], label, errors);
  const mtime = readMtime(raw['mtime'], label, errors);
  const { contents, symlink: target } = raw;
  if (mode === undefined || mtime === undefined || unknown.length > 0) {
    return undefined;
  }
  if (!isOptionalString(contents) || !isOptionalString(target)) {
    errors.push(`${label} "contents" and "symlink" must be strings`);
    return undefined;
  }
  return { contents, mode: mode.value, mtime: mtime.value, target };
}

/**
 * Every path an expected tree describes: the fixture directory's files and
 * directories, then the manifest's entries, with only the modes and times the
 * manifest declares.
 */
async function readExpected(
  tree: Tree,
  ignore: readonly string[],
): Promise<Map<string, WantedNode>> {
  const nodes = new Map<string, WantedNode>();
  if (tree.dir !== undefined) {
    const directory = tree.dir;
    const walked = await walk(directory);
    const read = await Promise.all(
      Array.from(
        walked,
        async ([entryPath, type]): Promise<[string, WantedNode]> => [
          entryPath,
          type === 'file'
            ? {
                contents: await readFile(path.join(directory, entryPath)),
                type,
              }
            : { type },
        ],
      ),
    );
    for (const [entryPath, node] of read) {
      nodes.set(entryPath, node);
    }
  }
  for (const entry of tree.manifest) {
    for (const ancestor of ancestors(entry.path)) {
      if (!nodes.has(ancestor)) {
        nodes.set(ancestor, { type: 'dir' });
      }
    }
    const node = declaredNode(entry, nodes.get(entry.path));
    if (node !== undefined) {
      nodes.set(entry.path, node);
    }
  }
  // Deleting the key a Map iteration is on is safe; it skips nothing else.
  for (const entryPath of nodes.keys()) {
    if (!isIgnored(entryPath, ignore)) {
      continue;
    }
    nodes.delete(entryPath);
  }
  return nodes;
}

/**
 * A file's type, mode, time, and bytes, all from one open, or undefined if
 * something other than a file, such as a FIFO, now stands at the path.
 */
async function readFileNode(full: string): Promise<FoundNode | undefined> {
  const handle = await open(full, OPEN_FILE_FLAGS);
  try {
    const stats = await handle.stat();
    return stats.isFile()
      ? { ...nodeFromStats(stats, 'file'), contents: await handle.readFile() }
      : undefined;
  } finally {
    await handle.close();
  }
}

/** Every path under `root`: its type, a file's bytes, a link's target, its mode and its time. */
async function readFound(
  root: string,
  ignore: readonly string[],
): Promise<Map<string, FoundNode>> {
  const walked = await walk(root, ignore);
  const read = await Promise.all(
    Array.from(
      walked,
      async ([entryPath, type]): Promise<[string, FoundNode]> => [
        entryPath,
        await readNode(root, entryPath, type),
      ],
    ),
  );
  return new Map(read);
}

/** A link entry: it has no mode of its own, and its target stays inside. */
function readLinkEntry(
  { mode, mtime, target }: LinkFields,
  { entryPath, label }: EntryPlace,
  errors: ErrorList,
): TreeEntry | undefined {
  if (mode !== undefined) {
    errors.push(`${label} is a link, so it cannot have a "mode"`);
    return undefined;
  }
  if (!doesStayInside(entryPath, target)) {
    errors.push(
      `${label} "symlink" must be a relative path that stays inside the tree`,
    );
    return undefined;
  }
  return {
    kind: 'symlink',
    path: entryPath,
    target,
    ...declaredMeta(mode, mtime),
  };
}

/** Read and parse the manifest beside a fixture directory; none is empty. */
async function readManifestFile(
  fixturesDirectory: string,
  name: string,
  errors: ErrorList,
): Promise<Manifest | undefined> {
  const file = manifestFile(name);
  let raw: string;
  try {
    raw = await readFile(path.join(fixturesDirectory, file), 'utf8');
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    errors.push(`${file} is not valid JSON: ${errorMessage(error)}`);
    return undefined;
  }
  if (!isRecord(parsed)) {
    errors.push(`${file} must be a JSON object`);
    return undefined;
  }
  return parseManifest(parsed, { isMetaAllowed: true, what: file }, errors);
}

/** An entry that only sets the mode or time of a path the fixture has. */
function readMetaEntry(
  fields: EntryFields,
  { entryPath, isMetaAllowed, label }: EntryPlace,
  errors: ErrorList,
): TreeEntry | undefined {
  if (!isMetaAllowed) {
    errors.push(
      `${label} needs "contents" or "symlink", or a "/" at the end for a directory`,
    );
    return undefined;
  }
  if (fields.mode === undefined && fields.mtime === undefined) {
    errors.push(`${label} sets nothing; give it a "mode" or an "mtime"`);
    return undefined;
  }
  return {
    kind: 'meta',
    path: entryPath,
    ...declaredMeta(fields.mode, fields.mtime),
  };
}

function readMode(
  value: unknown,
  label: string,
  errors: ErrorList,
): Optional<number> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value === 'string' && MODE_PATTERN.test(value)) {
    return { value: Number.parseInt(value, 8) };
  }
  errors.push(`${label} "mode" must be three octal digits, such as "644"`);
  return undefined;
}

function readMtime(
  value: unknown,
  label: string,
  errors: ErrorList,
): Optional<number> | undefined {
  if (value === undefined) {
    return { value: undefined };
  }
  const seconds = typeof value === 'string' ? parseUtc(value) : undefined;
  if (seconds !== undefined) {
    return { value: seconds };
  }
  errors.push(
    `${label} "mtime" must be a UTC time such as "2024-03-01T12:00:00Z"`,
  );
  return undefined;
}

/**
 * One path's type, mode, and time, with a file's bytes or a link's target.
 * Throws if the path is gone, or is no longer the type the walk found: then
 * something is still changing the tree.
 */
async function readNode(
  root: string,
  entryPath: string,
  type: NodeType,
): Promise<FoundNode> {
  const full = path.join(root, entryPath);
  let node: FoundNode | undefined;
  try {
    node =
      type === 'file'
        ? await readFileNode(full)
        : await readOtherNode(full, type);
  } catch (error) {
    if (!isChange(error)) {
      throw error;
    }
  }
  if (node === undefined) {
    throw new Error(
      `${JSON.stringify(shown(entryPath, type))} changed during the read`,
    );
  }
  return node;
}

/**
 * A directory's, link's, or special file's mode and time, with a link's
 * target, or undefined if the path is no longer of that type.
 */
async function readOtherNode(
  full: string,
  type: NodeType,
): Promise<FoundNode | undefined> {
  const stats = await lstat(full);
  if (nodeType(stats) !== type) {
    return undefined;
  }
  const node = nodeFromStats(stats, type);
  return type === 'symlink' ? { ...node, target: await readlink(full) } : node;
}

function segmentPattern(segment: string): RegExp {
  let source = '';
  for (const char of segment) {
    if (char === '*') {
      source += '.*';
    } else if (char === '?') {
      source += '.';
    } else {
      source += char.replace(/[$\(\)*+.\/?\[\\\]^\{\|\}]/gv, '\\$&');
    }
  }
  return new RegExp(`^${source}$`, 'sv');
}

function shown(entryPath: string, type: NodeType): string {
  return type === 'dir' ? `${entryPath}/` : entryPath;
}

/**
 * Every path under `root`, relative and "/"-separated, with what it holds.
 * Links are not followed. A path that matches an `ignore` pattern is left
 * out, with everything below it.
 */
async function walk(
  root: string,
  ignore: readonly string[] = [],
): Promise<Map<string, NodeType>> {
  const found = new Map<string, NodeType>();
  const visit = async (relative: string): Promise<void> => {
    const directory = relative === '' ? root : path.join(root, relative);
    const entries = await readdir(directory, { withFileTypes: true });
    await allInSequence(entries, async (entry) => {
      const entryPath =
        relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (ignore.some((pattern) => doesMatchGlob(pattern, entryPath))) {
        return;
      }
      const type = nodeType(entry);
      found.set(entryPath, type);
      if (type === 'dir') {
        await visit(entryPath);
      }
    });
  };
  await visit('');
  return found;
}

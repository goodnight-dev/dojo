export interface Frontmatter {
  readonly body: string;
  readonly data: Readonly<Record<string, FrontmatterValue>>;
}

// eslint-disable-next-line unicorn/no-null -- A front-matter null is a value of its own, as in YAML.
export type FrontmatterValue = null | readonly string[] | string;

export class FrontmatterError extends Error {
  readonly line: number | undefined;

  constructor(message: string, line?: number) {
    super(line === undefined ? message : `line ${String(line)}: ${message}`);
    this.name = 'FrontmatterError';
    this.line = line;
  }
}

const DELIMITER = '---';

/**
 * Parse the leading `---` delimited front matter from a kata document.
 *
 * The accepted grammar is a deliberately small subset: one `key: value` per
 * line, where a value is a scalar, the literal `null`, or an inline array
 * such as `[a, b, c]`. This keeps the kata format dependency-free to parse.
 */
export function parseFrontmatter(source: string): Frontmatter {
  const lines = source.split('\n');
  if (lines[0]?.trim() !== DELIMITER) {
    throw new FrontmatterError('missing opening "---" delimiter', 1);
  }
  const end = lines.findIndex(
    (line, index) => index > 0 && line.trim() === DELIMITER,
  );
  if (end === -1) {
    throw new FrontmatterError('missing closing "---" delimiter');
  }

  const data: Record<string, FrontmatterValue> = {};
  for (let index = 1; index < end; index += 1) {
    const entry = splitLine(lines[index] ?? '', index + 1);
    if (entry === undefined) {
      continue;
    }
    const [key, rawValue] = entry;
    if (Object.hasOwn(data, key)) {
      throw new FrontmatterError(`duplicate key "${key}"`, index + 1);
    }
    data[key] = parseValue(rawValue.trim(), index + 1);
  }

  const body = lines
    .slice(end + 1)
    .join('\n')
    .replace(/^\n+/v, '');
  return { body, data };
}

function parseValue(raw: string, line: number): FrontmatterValue {
  if (raw === '') {
    throw new FrontmatterError('missing value', line);
  }
  if (raw === 'null') {
    // eslint-disable-next-line unicorn/no-null -- A front-matter null is a value of its own, as in YAML.
    return null;
  }
  if (raw.startsWith('[')) {
    if (!raw.endsWith(']')) {
      throw new FrontmatterError('unterminated array', line);
    }
    const inner = raw.slice(1, -1).trim();
    if (inner === '') {
      return [];
    }
    return inner.split(',').map((item) => {
      const value = item.trim();
      if (value === '') {
        throw new FrontmatterError('empty array item', line);
      }
      return unquote(value);
    });
  }
  return unquote(raw);
}

/** A front-matter line's key and raw value, or undefined for a blank line. */
function splitLine(
  raw: string,
  lineNumber: number,
): [string, string] | undefined {
  if (raw.trim() === '') {
    return undefined;
  }
  const match = /^(?<key>[A-Za-z][\w\-]*):(?<value>.*)$/v.exec(raw);
  if (match === null) {
    throw new FrontmatterError('expected "key: value"', lineNumber);
  }
  const key = match.groups?.['key'];
  const rawValue = match.groups?.['value'];
  if (key === undefined || rawValue === undefined) {
    throw new FrontmatterError('malformed line', lineNumber);
  }
  return [key, rawValue];
}

function unquote(value: string): string {
  const isQuoted =
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"));
  return isQuoted ? value.slice(1, -1) : value;
}

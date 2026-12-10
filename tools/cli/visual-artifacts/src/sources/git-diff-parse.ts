export interface DiffLine {
  readonly t: '+' | '-' | ' ';
  readonly o?: number;
  readonly n?: number;
  readonly x: string;
}

export interface DiffHunk {
  readonly header: string;
  readonly old_start: number;
  readonly old_lines: number;
  readonly new_start: number;
  readonly new_lines: number;
  readonly lines: readonly DiffLine[];
}

export interface FileDiff {
  readonly old_path: string;
  readonly new_path: string;
  readonly binary: boolean;
  readonly hunks: readonly DiffHunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;
const OCTAL_ESCAPE = /^\\([0-7]{1,3})/u;
const ESCAPE_MAP: Record<string, string> = {
  '\\': '\\',
  '"': '"',
  t: '\t',
  n: '\n',
  r: '\r',
  a: '\u0007',
  b: '\b',
  f: '\f',
  v: '\v',
};

function decodeQuotedPath(value: string): string {
  const bytes: number[] = [];
  let index = 0;
  while (index < value.length) {
    const octal = OCTAL_ESCAPE.exec(value.slice(index));
    const digits = octal?.[1];
    if (octal !== null && digits !== undefined) {
      bytes.push(Number.parseInt(digits, 8));
      index += octal[0].length;
      continue;
    }
    const char = value.charAt(index);
    if (char === '\\' && index + 1 < value.length) {
      const escaped = value.slice(index + 1, index + 2);
      bytes.push((ESCAPE_MAP[escaped] ?? escaped).charCodeAt(0));
      index += 2;
      continue;
    }
    bytes.push(char.charCodeAt(0));
    index += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}

function headerPath(value: string): string {
  if (value === '/dev/null') {
    return '/dev/null';
  }
  const decoded =
    value.startsWith('"') && value.endsWith('"')
      ? decodeQuotedPath(value.slice(1, -1))
      : value;
  return decoded.replace(/^[ab]\//u, '');
}

interface MutableHunk {
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  lines: DiffLine[];
  nextOld: number;
  nextNew: number;
}

interface MutableFile {
  old_path: string;
  new_path: string;
  binary: boolean;
  hunks: MutableHunk[];
}

export function parseUnifiedDiff(text: string): readonly FileDiff[] {
  const lines = text.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  const files: MutableFile[] = [];
  let file: MutableFile | null = null;
  let hunk: MutableHunk | null = null;
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('diff --git ')) {
      file = { old_path: '', new_path: '', binary: false, hunks: [] };
      files.push(file);
      hunk = null;
      continue;
    }
    if (file === null) {
      continue;
    }
    if (line.startsWith('--- ')) {
      file.old_path = headerPath(line.slice(4));
      continue;
    }
    if (line.startsWith('+++ ')) {
      file.new_path = headerPath(line.slice(4));
      continue;
    }
    if (line.startsWith('rename from ')) {
      file.old_path = line.slice('rename from '.length);
      continue;
    }
    if (line.startsWith('rename to ')) {
      file.new_path = line.slice('rename to '.length);
      continue;
    }
    if (
      line.startsWith('Binary files ') ||
      line === 'GIT binary patch' ||
      line.startsWith('GIT binary patch')
    ) {
      file.binary = true;
      hunk = null;
      continue;
    }
    const header = HUNK_HEADER.exec(line);
    if (header !== null) {
      const oldStart = Number(header[1]);
      const newStart = Number(header[3]);
      hunk = {
        header: line,
        old_start: oldStart,
        old_lines: Number(header[2] ?? '1'),
        new_start: newStart,
        new_lines: Number(header[4] ?? '1'),
        lines: [],
        nextOld: oldStart,
        nextNew: newStart,
      };
      file.hunks.push(hunk);
      continue;
    }
    if (hunk === null || line.startsWith('\\')) {
      continue;
    }
    const marker = line.charAt(0);
    const content = line.slice(1);
    if (marker === '+') {
      hunk.lines.push({ t: '+', n: hunk.nextNew, x: content });
      hunk.nextNew += 1;
    } else if (marker === '-') {
      hunk.lines.push({ t: '-', o: hunk.nextOld, x: content });
      hunk.nextOld += 1;
    } else if (marker === ' ') {
      hunk.lines.push({
        t: ' ',
        o: hunk.nextOld,
        n: hunk.nextNew,
        x: content,
      });
      hunk.nextOld += 1;
      hunk.nextNew += 1;
    }
  }
  return files;
}

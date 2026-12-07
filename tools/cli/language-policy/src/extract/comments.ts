import type { ExtractedString } from './shared';

export type { ExtractedString } from './shared';

const HASH_COMMENT = /(?:^|\s)#/;

/**
 * Trích comment `#` của các ngôn ngữ dùng hash (yaml, toml, dotenv,
 * Dockerfile). Dấu `#` mở comment khi nằm đầu dòng hoặc sau khoảng trắng;
 * dòng shebang bị bỏ qua. Giá trị như `COLOR=#ff0000` không bao giờ khớp vì
 * dấu `#` của nó không có khoảng trắng đứng trước.
 * @param content - Nội dung file.
 * @returns Các comment kèm vị trí 1-based bên trong `content`.
 */
export function extractHashComments(content: string): ExtractedString[] {
  const out: ExtractedString[] = [];
  const lines = content.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) break;
    const isShebang = i === 0 && line.startsWith('#!');
    if (!isShebang) {
      const match = HASH_COMMENT.exec(line);
      if (match) {
        const hash = match.index + match[0].length - 1;
        out.push({
          text: line.slice(hash + 1),
          line: i + 1,
          column: hash + 2,
          offset: offset + hash + 1,
        });
      }
    }
    offset += line.length + 1;
  }
  return out;
}

/**
 * Trích comment dòng và khối của JSONC/JSON5 trong khi theo dõi chuỗi double-quoted,
 * để dấu mở comment nằm trong giá trị chuỗi vẫn giữ nguyên literal.
 * @param content - Nội dung file.
 * @returns Các comment kèm vị trí 1-based bên trong `content`.
 */
export function extractJsoncComments(content: string): ExtractedString[] {
  const out: ExtractedString[] = [];
  let line = 1;
  let lineStart = 0;
  let inString = false;
  for (let i = 0; i < content.length;) {
    const ch = content[i];
    const next = content[i + 1];
    if (ch === '\n') {
      line += 1;
      lineStart = i + 1;
      i += 1;
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = content.indexOf('\n', i);
      const stop = end === -1 ? content.length : end;
      out.push({
        text: content.slice(i + 2, stop),
        line,
        column: i - lineStart + 3,
        offset: i + 2,
      });
      i = stop;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = content.indexOf('*/', i + 2);
      const stop = end === -1 ? content.length : end + 2;
      out.push({
        text: content.slice(i + 2, end === -1 ? content.length : end),
        line,
        column: i - lineStart + 3,
        offset: i + 2,
      });
      i = stop;
      continue;
    }
    i += 1;
  }
  return out;
}

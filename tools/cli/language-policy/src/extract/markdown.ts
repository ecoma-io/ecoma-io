import type { ExtractedString } from './shared';

export type { ExtractedString } from './shared';

const FRONTMATTER_DELIMITER = /^---\s*$/;
const FENCE = /^\s*(?:```|~~~)/;
const HEADING = /^\s*#{1,6}\s/;
const HTML_TAG_LINE = /^\s*</;
const HTML_COMMENT_OPEN = /<!--/;
const HTML_COMMENT_CLOSE = /--!?>/;
const INLINE_CODE = /`[^`\n]*`/g;

/**
 * Trích prose markdown thành các khối phân tách bằng dòng trắng để kiểm định:
 * frontmatter, code fence, heading, HTML comment và dòng chỉ toàn tag bị bỏ,
 * inline code bị strip, marker của list/blockquote/table được giữ lại để văn
 * bản của chúng vẫn được kiểm. Mỗi khối báo dòng đầu tiên của nó.
 * @param content - Nội dung markdown.
 * @returns Các khối prose kèm vị trí 1-based bên trong `content`.
 */
export function extractMarkdownProse(content: string): ExtractedString[] {
  const lines = content.split('\n');
  const out: ExtractedString[] = [];
  let offset = 0;
  let inFrontmatter = false;
  let inFence = false;
  let inHtmlComment = false;
  let block: string[] = [];
  let blockLine = 0;
  let blockOffset = 0;
  const flush = (): void => {
    if (block.length > 0) {
      out.push({
        text: block.join('\n'),
        line: blockLine,
        column: 1,
        offset: blockOffset,
      });
    }
    block = [];
    blockLine = 0;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) break;
    if (i === 0 && FRONTMATTER_DELIMITER.test(line)) {
      inFrontmatter = true;
      flush();
      offset += line.length + 1;
      continue;
    }
    if (inFrontmatter) {
      if (FRONTMATTER_DELIMITER.test(line) || /^\.\.\.\s*$/.test(line)) {
        inFrontmatter = false;
      }
      offset += line.length + 1;
      continue;
    }
    if (FENCE.test(line)) {
      inFence = !inFence;
      flush();
      offset += line.length + 1;
      continue;
    }
    if (inFence) {
      offset += line.length + 1;
      continue;
    }
    if (inHtmlComment) {
      if (HTML_COMMENT_CLOSE.test(line)) inHtmlComment = false;
      offset += line.length + 1;
      continue;
    }
    if (HTML_COMMENT_OPEN.test(line) && !HTML_COMMENT_CLOSE.test(line)) {
      inHtmlComment = true;
      flush();
      offset += line.length + 1;
      continue;
    }
    if (line.trim() === '' || HEADING.test(line) || HTML_TAG_LINE.test(line)) {
      flush();
      offset += line.length + 1;
      continue;
    }
    if (block.length === 0) {
      blockLine = i + 1;
      blockOffset = offset;
    }
    block.push(line.replace(INLINE_CODE, ' '));
    offset += line.length + 1;
  }
  flush();
  return out;
}

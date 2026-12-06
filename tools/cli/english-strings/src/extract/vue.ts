import type { ExtractedString } from './shared';
import { compileTemplate, parse as parseSfc } from '@vue/compiler-sfc';
import { extractTsStrings } from './ts';

export type { ExtractedString } from './shared';

const NODE_TEXT = 2;
const NODE_ATTRIBUTE = 6;

interface Position {
  line: number;
  column: number;
  offset: number;
}

interface BlockLike {
  content: string;
  loc: { start: Position };
}

// Structural subset of the Vue template AST this walk needs: TEXT nodes and
// static attribute values carry runtime strings; directives, comments and
// interpolations do not.
interface WalkNode {
  type: number;
  loc?: { start: Position };
  content?: string;
  children?: readonly WalkNode[];
  props?: readonly WalkNode[];
  value?: { loc?: { start: Position }; content?: string };
}

// Vue SFC block loc.start points at the first character of the block content,
// so a position measured inside the content maps onto the file by a constant
// offset (line 1 keeps a column shift, later lines shift line only).
function mapPosition(at: Position, base: Position): Position {
  return {
    line: base.line + at.line - 1,
    column: at.line === 1 ? base.column + at.column - 1 : at.column,
    offset: base.offset + at.offset,
  };
}

function collectFromBlock(
  strings: ExtractedString[],
  block: BlockLike | null | undefined,
): void {
  if (!block) return;
  for (const extracted of extractTsStrings(block.content)) {
    const at = mapPosition(extracted, block.loc.start);
    strings.push({
      text: extracted.text,
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
}

function visitNode(
  node: WalkNode,
  base: Position,
  strings: ExtractedString[],
): void {
  if (node.type === NODE_TEXT && node.loc) {
    const at = mapPosition(node.loc.start, base);
    strings.push({
      text: node.content ?? '',
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
  if (node.type === NODE_ATTRIBUTE && node.value?.loc) {
    // The attribute value loc spans the quoted literal, so shift one column
    // to name the first content character.
    const at = mapPosition(
      { ...node.value.loc.start, column: node.value.loc.start.column + 1 },
      base,
    );
    strings.push({
      text: node.value.content ?? '',
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
  for (const child of node.children ?? []) visitNode(child, base, strings);
  for (const prop of node.props ?? []) visitNode(prop, base, strings);
}

/**
 * Extract runtime strings from a Vue SFC: script and script setup blocks via
 * the TS extractor, template TEXT nodes and static attribute values via the
 * template AST, all reported at real file positions. Template comments and
 * interpolation expressions are not runtime strings and are skipped.
 * @param content - Full SFC source text.
 * @returns Literal contents with 1-based positions inside `content`.
 */
export function extractVueStrings(content: string): ExtractedString[] {
  let descriptor;
  try {
    descriptor = parseSfc(content, { filename: 'component.vue' }).descriptor;
  } catch {
    return [];
  }
  const strings: ExtractedString[] = [];
  collectFromBlock(strings, descriptor.script);
  collectFromBlock(strings, descriptor.scriptSetup);
  const template = descriptor.template;
  if (template) {
    let ast;
    try {
      ast = compileTemplate({
        source: template.content,
        filename: 'template.vue',
        id: 'english-strings',
      }).ast;
    } catch {
      ast = undefined;
    }
    if (ast) visitNode(ast as WalkNode, template.loc.start, strings);
  }
  return strings;
}

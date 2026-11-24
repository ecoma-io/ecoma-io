/**
 * Shell parser adapter dùng web-tree-sitter + grammar bash.
 *
 * Duyệt cây AST và chỉ chấp nhận cấu trúc an toàn: một danh sách lệnh phẳng
 * (mỗi `command` là một chuỗi argv với word/quoting đơn giản). Mọi construct
 * khác (pipeline, subshell, command substitution, heredoc, expansion biến,
 * redirection ra ngoài phạm vi xử lý) trả `opaque`, và policy phía trên sẽ
 * block (fail-closed).
 *
 * Khẳng định thiết kế: quoted string là leaf, dấu `&&`, `;`, `|` bên trong
 * commit message không bị coi là separator.
 */

import { fileURLToPath } from 'node:url';

import { Parser, Language } from 'web-tree-sitter';

import type { EnvAssignment, ParseOutcome, SimpleCommand } from './ir.ts';

type CommandExtract =
  | { ok: true; argv: string[]; envAssignments: EnvAssignment[] }
  | { ok: false; reason: string };

let parserPromise: Promise<Parser> | undefined;

async function getParser(): Promise<Parser> {
  parserPromise ??= (async () => {
    await Parser.init();
    const wasmPath = fileURLToPath(
      new URL(
        '../../../../../node_modules/tree-sitter-bash/tree-sitter-bash.wasm',
        import.meta.url,
      ),
    );
    const lang = await Language.load(wasmPath);
    const parser = new Parser();
    parser.setLanguage(lang);
    return parser;
  })();
  return parserPromise;
}

function extractWord(node: {
  type: string;
  text: string;
  namedChildren: { type: string }[];
  children: { type: string }[];
}): string | undefined {
  if (node.type === 'word') {
    // Unquoted word chứa backslash: bash collapse escape trước khi exec
    // (`co\mm\it` → `commit`) hoặc coi `\`+newline là continuation ghép word
    // (`co\<nl>mm` → `comm`); tree-sitter giữ text thô và có thể tách word
    // khác hẳn bash. Hai bên bất đồng nên không tin được (fail-closed
    // upstream).
    if (node.text.includes('\\')) return undefined;
    return node.text;
  }
  if (node.type === 'string' || node.type === 'raw_string') {
    const text = node.text;
    if (node.type === 'raw_string') {
      return text.startsWith("'") && text.endsWith("'") && text.length >= 2
        ? text.slice(1, -1)
        : undefined;
    }
    // double quotes chỉ an toàn khi không chứa expansion
    if (node.namedChildren.some((c) => c.type !== 'string_content'))
      return undefined;
    return text.startsWith('"') && text.endsWith('"') && text.length >= 2
      ? text.slice(1, -1)
      : undefined;
  }
  return undefined;
}

function extractCommand(node: {
  type: string;
  text: string;
  namedChildren: Array<{
    type: string;
    text: string;
    namedChildren: Array<{ type: string; text: string }>;
    children: Array<{ type: string }>;
  }>;
}): CommandExtract {
  const argv: string[] = [];
  const envAssignments: EnvAssignment[] = [];

  // Backslash-newline trong text thô của lệnh: shell ghép các đoạn thành MỘT
  // word (`co\<nl>mm\<nl>it` → `commit`) trong khi tree-sitter tách thành nhiều
  // word riêng, policy sẽ thấy argv khác argv thật. Không phân tích được.
  if (node.text.includes('\\\n')) {
    return {
      ok: false,
      reason: 'line continuation inside command (bash joins words differently)',
    };
  }

  for (const child of node.namedChildren) {
    if (child.type === 'command_name') {
      const first = child.namedChildren[0];
      if (!first) return { ok: false, reason: 'empty command name' };
      const word = extractWord(
        first as unknown as Parameters<typeof extractWord>[0],
      );
      if (word === undefined)
        return {
          ok: false,
          reason: `command name is not a plain word (${child.type})`,
        };
      argv.push(word);
      continue;
    }
    if (child.type === 'variable_assignment') {
      // Chỉ chấp nhận gán đứng trước lệnh với value là word thường.
      const valueNode = child.namedChildren.find((c) => c.type === 'word');
      if (!valueNode)
        return { ok: false, reason: 'variable assignment with complex value' };
      envAssignments.push({
        name: child.namedChildren[0]?.text ?? '',
        value: valueNode.text,
      });
      continue;
    }
    if (
      child.type === 'word' ||
      child.type === 'string' ||
      child.type === 'raw_string' ||
      child.type === 'concatenation'
    ) {
      const word =
        child.type === 'concatenation'
          ? concatenate(child.namedChildren)
          : extractWord(child);
      if (word === undefined)
        return {
          ok: false,
          reason: `argument is not a plain word (${child.type})`,
        };
      argv.push(word);
      continue;
    }
    return {
      ok: false,
      reason: `unsupported construct in command: ${child.type}`,
    };
  }

  return argv.length > 0
    ? { ok: true, argv, envAssignments }
    : { ok: false, reason: 'empty command' };
}

function concatenate(
  parts: Array<{ type: string; text: string }>,
): string | undefined {
  let result = '';
  for (const part of parts) {
    if (part.type === 'word') {
      result += part.text;
    } else if (part.type === 'string' || part.type === 'raw_string') {
      const inner = extractWord(
        part as unknown as Parameters<typeof extractWord>[0],
      );
      if (inner === undefined) return undefined;
      result += inner;
    } else {
      return undefined;
    }
  }
  return result;
}

const FLAT_TOP_LEVEL = new Set(['command', 'variable_assignment']);

export async function parseBash(input: string): Promise<ParseOutcome> {
  let parser: Parser;
  try {
    parser = await getParser();
  } catch (error) {
    return {
      status: 'error',
      reason: `parser init failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const tree = parser.parse(input);
  if (tree === null) {
    return { status: 'error', reason: 'parser returned no tree' };
  }
  const root = tree.rootNode;

  if (root.hasError) {
    return { status: 'error', reason: 'bash syntax error' };
  }

  // tree-sitter nuốt `\r` (coi như whitespace): text thô của input chứa \r
  // nhưng AST không thấy. Bash với IFS mặc định cũng bỏ \r, nhưng token kiểu
  // `push\r` (IFS đổi hoặc shell khác) thì khác nên fail-closed.
  // eslint-disable-next-line no-control-regex -- bắt control char là mục đích
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(input)) {
    return {
      status: 'opaque',
      reason: 'input contains control characters (excluding newline/tab)',
    };
  }

  const commands: SimpleCommand[] = [];

  // Node không tên (`&` background, `;`...) phải được tính: sự hiện diện của nó
  // ngoài dấu kết thúc dự kiến nghĩa là opaque.
  const anonymous = root.children.filter((c) => !c.isNamed);
  if (anonymous.length > 0) {
    return {
      status: 'opaque',
      reason: `anonymous syntax node: ${anonymous.map((n) => n.type).join(',')}`,
    };
  }

  for (const node of root.namedChildren) {
    if (node.type === 'comment') continue;

    if (!FLAT_TOP_LEVEL.has(node.type)) {
      // list/pipeline/subshell/redirected_statement...: chỉ opaque, kể cả
      // `redirected_statement` với body là command vì redirect thay đổi ngữ
      // nghĩa (đặc biệt heredoc).
      return {
        status: 'opaque',
        reason: `unsupported top-level construct: ${node.type}`,
      };
    }

    if (node.type === 'variable_assignment') {
      // Gán biến đứng độc lập (không có lệnh): dòng sau có thể dùng $VAR mà
      // không thể theo dõi, nên opaque.
      return {
        status: 'opaque',
        reason: 'standalone variable assignment (indirection risk)',
      };
    }

    const extracted = extractCommand(node);
    if (!extracted.ok) return { status: 'opaque', reason: extracted.reason };
    commands.push({
      argv: extracted.argv,
      envAssignments: extracted.envAssignments,
    });
  }

  if (commands.length === 0) {
    return { status: 'opaque', reason: 'no commands parsed' };
  }

  return { status: 'ok', commands };
}

import type { Rule } from 'eslint';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MarkdownLanguage } from '@eslint/markdown';

interface LinkLikeNode {
  url?: string;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const MARKDOWN_TARGET = /\.(md|mdx)$/i;

// Cùng parser và dialect với eslint.config.ts để slug fragment khớp những gì
// GitHub render; instance dùng chung được vì parse không giữ state giữa lần gọi.
const language = new MarkdownLanguage({ mode: 'gfm' });

// mdast url giữ percent-encoding từ source; decode để resolve đúng path có
// khoảng trắng và để fragment so khớp dạng text.
function decodeUrl(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

// GitHub slug: lowercase, bỏ punctuation (giữ letter/number/mark/underscore/
// hyphen), mỗi khoảng trắng thành một hyphen; chữ số Unicode giữ nguyên.
function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

// GitHub ghép slug từ toàn bộ text của heading, gồm cả code span
// (vd `### \`--flag\`` -> slug "--flag").
function headingText(node: MdastNode): string {
  if (node.type === 'text' || node.type === 'inlineCode') {
    return node.value ?? '';
  }
  return (node.children ?? []).map(headingText).join('');
}

function headingSlugs(content: string): Set<string> {
  const result = language.parse(
    // path/physicalPath chỉ để/eslint core contract; parse frontmatter không
    // phụ thuộc đường dẫn.
    { body: content, path: 'target.md', physicalPath: 'target.md', bom: false },
    { languageOptions: { frontmatter: 'yaml' } },
  );
  if (!result.ok) return new Set<string>();
  const slugs = new Set<string>();
  // Cast sang node type cục bộ: mdast RootContent thuộc cây rộng hơn những gì
  // walk cần (type + children).
  const stack: MdastNode[] = [...(result.ast.children as MdastNode[])];
  while (stack.length > 0) {
    const node = stack.pop() as MdastNode;
    if (node.type === 'heading') {
      slugs.add(slugify(headingText(node)));
    }
    stack.push(...(node.children ?? []));
  }
  return slugs;
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require relative link, image, and definition targets to exist, and cross-file fragments to match a heading of the target document.',
    },
    schema: [],
    messages: {
      deadTarget: 'Relative link target does not exist: {{target}}',
      deadFragment:
        'Link fragment "#{{fragment}}" does not exist in {{target}}',
    },
  },
  create(context) {
    // Một target được nhiều link trỏ tới là common; parse đúng một lần mỗi file.
    const slugCache = new Map<string, Set<string>>();
    return {
      'link, image, definition'(node: unknown) {
        const url = (node as LinkLikeNode).url;
        if (typeof url !== 'string' || url === '') return;
        // Anchor cùng file là phạm vi của markdown/no-missing-link-fragments.
        if (url.startsWith('#')) return;
        if (SCHEME.test(url)) return;
        if (url.startsWith('//')) return;

        // Tách '#' trên url thô rồi decode từng phần: decode trước sẽ cắt nhầm
        // '%23' trong tên file (vd a%23b.md) thành ranh giới fragment.
        const hashIndex = url.indexOf('#');
        const targetPath = decodeUrl(
          hashIndex === -1 ? url : url.slice(0, hashIndex),
        );
        const fragment =
          hashIndex === -1 ? null : decodeUrl(url.slice(hashIndex + 1));
        // Link mở đầu bằng '/' là repo-root-relative (GitHub convention),
        // không phải tuyệt đối trên đĩa; strip '/' trước resolve vì
        // resolve() bỏ qua base khi tham số thứ hai là absolute path.
        const base = targetPath.startsWith('/')
          ? process.cwd()
          : dirname(context.filename);
        const absolute = resolve(base, targetPath.replace(/^\/+/, ''));

        if (!existsSync(absolute)) {
          context.report({
            node: node as Rule.Node,
            messageId: 'deadTarget',
            data: { target: targetPath },
          });
          return;
        }
        if (fragment === null || fragment === '') return;
        // GitHub chỉ định nghĩa fragment-theo-heading cho mục tiêu markdown;
        // target khác (svg #gh-dark-mode-only, code #L12) mang fragment là
        // anchor của platform, không soi heading để tránh false positive.
        if (!MARKDOWN_TARGET.test(absolute)) return;

        let slugs = slugCache.get(absolute);
        if (slugs === undefined) {
          try {
            slugs = headingSlugs(readFileSync(absolute, 'utf8'));
          } catch {
            // Target biến mất giữa existsSync và read (hoặc là directory):
            // bỏ qua thay vì report sai.
            return;
          }
          slugCache.set(absolute, slugs);
        }
        if (!slugs.has(fragment)) {
          context.report({
            node: node as Rule.Node,
            messageId: 'deadFragment',
            data: { fragment, target: targetPath },
          });
        }
      },
    };
  },
};

export default rule;

import type { Rule } from 'eslint';

const TEST_METHODS = new Set(['describe', 'it', 'test']);

// Kiểu node cho việc đi ngược chuỗi callee, rút ra từ NodeListener vì types
// estree của `eslint` không export trực tiếp để import.
type CallExpressionNode = NonNullable<
  Parameters<NonNullable<Rule.NodeListener['CallExpression']>>[0]
>;

type CalleeNode = CallExpressionNode['callee'];

export interface TestTitle {
  method: string;
  argument: CallExpressionNode['arguments'][number];
  text: string;
}

function methodName(node: CalleeNode): string | null {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed) {
    return methodName(node.object);
  }
  if (node.type === 'CallExpression') return methodName(node.callee);
  return null;
}

// Trả về title tĩnh của tham số đầu describe/it/test: literal hoặc phần văn
// bản của template literal. Null khi callee ngoài tập phương thức hoặc tham
// số không suy đoán được (biến, spread, expression).
export function testTitleOf(call: CallExpressionNode): TestTitle | null {
  const method = methodName(call.callee);
  if (method === null || !TEST_METHODS.has(method)) return null;

  const firstArgument = call.arguments[0];
  if (firstArgument === undefined) return null;
  if (
    firstArgument.type === 'Literal' &&
    typeof firstArgument.value === 'string'
  ) {
    return { method, argument: firstArgument, text: firstArgument.value };
  }
  if (firstArgument.type === 'TemplateLiteral') {
    // Chỉ văn bản tĩnh của quasis; phần expression không suy đoán được.
    // Join bằng space để hai quasis không dính thành một token giả.
    return {
      method,
      argument: firstArgument,
      text: firstArgument.quasis
        .map((quasi) => quasi.value.cooked ?? quasi.value.raw)
        .join(' '),
    };
  }
  return null;
}

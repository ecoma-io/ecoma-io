import type { Rule } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';

function propertyName(prop: AST.JSONProperty): string | null {
  if (prop.key.type === 'JSONIdentifier') return prop.key.name;
  return typeof prop.key.value === 'string' ? prop.key.value : null;
}

export function propertiesNamed(
  object: AST.JSONObjectExpression,
  name: string,
): AST.JSONProperty[] {
  return object.properties.filter((prop) => propertyName(prop) === name);
}

// Any rule using lastProperty must define a "duplicateKey" message in its
// meta: JSON.parse and Nx consume the last occurrence of a repeated key, so
// every earlier one is reported and the last one is returned for validation.
export function lastProperty(
  context: Rule.RuleContext,
  object: AST.JSONObjectExpression,
  name: string,
): AST.JSONProperty | undefined {
  const matches = propertiesNamed(object, name);
  for (const prop of matches.slice(0, -1)) {
    context.report({
      node: prop,
      messageId: 'duplicateKey',
      data: { key: name },
    });
  }
  return matches.at(-1);
}

import * as ts from 'typescript';

export function contentDeclaresSymbol(
  content: string,
  fileName: string,
  symbol: string,
): boolean {
  if (
    !fileName.endsWith('.ts') &&
    !fileName.endsWith('.mts') &&
    !fileName.endsWith('.cts')
  ) {
    return new RegExp(`\\b${escapeRegExp(symbol)}\\b`).test(content);
  }
  return declaredNames(content, fileName).has(symbol);
}

export function declaredNames(content: string, fileName: string): Set<string> {
  const source = ts.createSourceFile(
    fileName,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const names = new Set<string>();
  const addMember = (
    owner: string,
    member:
      | ts.MethodDeclaration
      | ts.MethodSignature
      | ts.GetAccessorDeclaration
      | ts.SetAccessorDeclaration,
  ): void => {
    if (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) {
      names.add(`${owner}.${member.name.text}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      (ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name !== undefined
    ) {
      names.add(node.name.text);
    }
    if (
      (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
      node.name !== undefined
    ) {
      for (const member of node.members) {
        if (
          ts.isMethodDeclaration(member) ||
          ts.isMethodSignature(member) ||
          ts.isGetAccessorDeclaration(member) ||
          ts.isSetAccessorDeclaration(member)
        ) {
          addMember(node.name.text, member);
        }
      }
    }
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          names.add(declaration.name.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

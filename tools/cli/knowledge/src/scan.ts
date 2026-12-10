import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  parseSemanticId,
  type SemanticIdKind,
} from '@workspace/business-primitives';
import * as ts from 'typescript';

export interface ScannedSemanticId {
  readonly id: string;
  readonly context: string;
  readonly kind: SemanticIdKind;
  readonly name: string;
  readonly path: string;
  readonly symbol: string;
}

const ignoredDirectory = /^(node_modules|dist|out-tsc|coverage|\.cache)$/;
const ignoredFile = /(\.test|\.spec|\.d)\.(ts|mts|cts)$/;

export function scanSemanticIds(
  root: string,
  directories: readonly string[] = ['libs/contexts', 'libs/foundation'],
): ScannedSemanticId[] {
  const found = new Map<string, ScannedSemanticId>();
  for (const directory of directories) {
    const absolute = join(root, directory);
    if (!existsSync(absolute)) {
      continue;
    }
    for (const file of walk(absolute)) {
      const relativeFile = relative(root, file).split('\\').join('/');
      for (const scanned of scanFile(file, relativeFile)) {
        found.set(`${scanned.id}|${scanned.path}|${scanned.symbol}`, scanned);
      }
    }
  }
  return [...found.values()].sort((left, right) =>
    left.id === right.id
      ? left.path.localeCompare(right.path)
      : left.id.localeCompare(right.id),
  );
}

export function fileDeclaresSymbol(file: string, symbol: string): boolean {
  if (!existsSync(file)) {
    return false;
  }
  const content = readFileSync(file, 'utf8');
  if (
    !file.endsWith('.ts') &&
    !file.endsWith('.mts') &&
    !file.endsWith('.cts')
  ) {
    return new RegExp(`\\b${escapeRegExp(symbol)}\\b`).test(content);
  }
  return declaredNames(content, file).has(symbol);
}

export function declaredNames(content: string, file: string): Set<string> {
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const names = new Set<string>();
  const addMember = (
    owner: string,
    member:
      | ts.MethodDeclaration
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

function scanFile(file: string, relativeFile: string): ScannedSemanticId[] {
  const content = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const scanned: ScannedSemanticId[] = [];

  const collect = (initializer: ts.Expression | undefined, symbol: string) => {
    if (initializer === undefined || !ts.isCallExpression(initializer)) {
      return;
    }
    const callee = initializer.expression;
    if (!ts.isIdentifier(callee) || callee.text !== 'semanticId') {
      return;
    }
    const [context, kind, name] = initializer.arguments;
    if (
      context === undefined ||
      kind === undefined ||
      name === undefined ||
      !ts.isStringLiteral(context) ||
      !ts.isStringLiteral(kind) ||
      !ts.isStringLiteral(name)
    ) {
      return;
    }
    const id = `${context.text}:${kind.text}:${name.text}`;
    const parsed = parseSemanticId(id);
    if (parsed === undefined) {
      return;
    }
    scanned.push({
      id,
      context: parsed.context,
      kind: parsed.kind,
      name: parsed.name,
      path: relativeFile,
      symbol,
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name !== undefined) {
      for (const member of node.members) {
        if (
          ts.isPropertyDeclaration(member) &&
          ts.isIdentifier(member.name) &&
          member.name.text === 'semanticId'
        ) {
          collect(member.initializer, node.name.text);
        }
      }
    }
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          collect(declaration.initializer, declaration.name.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return scanned;
}

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectory.test(entry.name)) {
        files.push(...walk(join(directory, entry.name)));
      }
      continue;
    }
    if (/\.(ts|mts|cts)$/.test(entry.name) && !ignoredFile.test(entry.name)) {
      files.push(join(directory, entry.name));
    }
  }
  return files;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

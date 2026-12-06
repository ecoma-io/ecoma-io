// The `tree-sitter` package ships its API as `declare module` inside a
// global-script .d.ts, which ES-module imports cannot consume (TS2306 under
// every interop flag), and at runtime the package does `module.exports =
// Parser`. This shim restates the API subset this project uses with matching
// shape: default export for the class, named exports for types. The
// tsconfig.lib/spec paths remap the specifier here; runtime still resolves
// the real package.

export interface Point {
  row: number;
  column: number;
}

export interface SyntaxNode {
  readonly type: string;
  readonly text: string;
  readonly children: SyntaxNode[];
  readonly startPosition: Point;
  readonly startIndex: number;
}

export interface Tree {
  readonly rootNode: SyntaxNode;
}

export default class Parser {
  setLanguage(language: { language: unknown }): void;
  parse(input: string): Tree;
}

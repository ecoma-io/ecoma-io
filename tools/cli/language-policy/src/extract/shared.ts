/**
 * A string literal found in a source file, with a 1-based line/column and a
 * 0-based offset measured inside the exact text passed to the extractor.
 * Vue needs the offset to remap positions onto the full SFC file.
 */
export interface ExtractedString {
  text: string;
  line: number;
  column: number;
  offset: number;
}

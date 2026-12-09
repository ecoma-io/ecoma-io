import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

import { isPlainObject } from './canonical';
import { ArtifactError } from './errors';
import { parseEmbeddedMetadata, parseSidecarMetadata } from './schemas';
import type { EmbeddedMetadata, SidecarMetadata } from './types';

export type SidecarReadResult =
  | { state: 'missing' }
  | { state: 'invalid'; reason: string }
  | { state: 'valid'; sidecar: SidecarMetadata };

export function readEmbeddedMetadata(
  htmlBytes: Uint8Array,
): EmbeddedMetadata | undefined {
  const dom = new JSDOM(new TextDecoder().decode(htmlBytes));
  const element = dom.window.document.querySelector(
    'script[type="application/json"][id="va-metadata"]',
  );
  if (element === null) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(element.textContent);
  } catch {
    return undefined;
  }
  return parseEmbeddedMetadata(parsed);
}

export function readSidecarFile(sidecarPath: string): SidecarReadResult {
  let raw: string;
  try {
    raw = readFileSync(sidecarPath, 'utf8');
  } catch (error) {
    if (isPlainObject(error) && error.code === 'ENOENT') {
      return { state: 'missing' };
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new ArtifactError(
      `cannot read sidecar file ${sidecarPath}: ${reason}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      state: 'invalid',
      reason: `sidecar is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const sidecar = parseSidecarMetadata(parsed);
  if (sidecar === undefined) {
    return {
      state: 'invalid',
      reason: 'sidecar does not match the visual artifacts sidecar schema',
    };
  }
  return { state: 'valid', sidecar };
}

export function requireReadableFile(path: string, label: string): Uint8Array {
  try {
    return readFileSync(path);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ArtifactError(`cannot read ${label} ${path}: ${reason}`);
  }
}

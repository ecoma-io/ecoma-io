import { JSDOM } from 'jsdom';

import {
  HTML_CSP_MISMATCH,
  HTML_CSP_PLACEMENT,
  HTML_DATA_BLOCK_URL,
  HTML_EXTERNAL_REF,
  HTML_METADATA_MISMATCH,
  HTML_METADATA_MISSING,
  HTML_NOSCRIPT,
  HTML_PAYLOAD_MISSING,
  HTML_RESTRICTED_ELEMENT,
  HTML_SCRIPT_EXTERNAL,
  HTML_SINK,
} from '../domain/codes';
import { CANONICAL_CSP, PINNED_RUNTIME_MARK_LINE } from '../domain/html';
import { parseEmbeddedMetadata } from '../domain/schemas';
import type {
  EmbeddedMetadata,
  Finding,
  OutputValidator,
  RenderedOutput,
} from '../domain/types';

const EXTERNAL_REF_ATTRIBUTES = [
  'src',
  'href',
  'poster',
  'action',
  'srcset',
  'imagesrcset',
  'imagesizes',
  'xlink:href',
  'data',
  'background',
  'formaction',
  'ping',
] as const;

const NON_EXECUTABLE_SCRIPT_TYPES = new Set([
  'application/json',
  'application/ld+json',
  'importmap',
  'speculationrules',
]);

const RESTRICTED_ELEMENTS = new Set([
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'portal',
]);

const ANIMATION_VALUE_ATTRIBUTES = ['to', 'from', 'values', 'by'] as const;
const ANIMATION_HREF_TARGETS = new Set(['href', 'xlink:href']);
const SPECULATIONRULES_TYPE = 'speculationrules';

const INLINE_SCRIPT_SINK_PATTERNS: {
  label: string;
  pattern: RegExp;
  pinnedRuntimeExempt?: boolean;
}[] = [
  { label: 'fetch call', pattern: /\bfetch\s*\(/ },
  { label: 'XMLHttpRequest use', pattern: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket use', pattern: /\bWebSocket\b/ },
  { label: 'Worker construction', pattern: /\bWorker\b/ },
  { label: 'dynamic import call', pattern: /\bimport\s*\(/ },
  { label: 'eval call', pattern: /\beval\s*\(/ },
  { label: 'Function constructor use', pattern: /\bFunction\s*\(/ },
  {
    label: 'string-argument timer',
    pattern: /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/,
  },
  {
    label: 'document.write call',
    pattern: /\bdocument\s*\.\s*write(?:ln)?\s*\(/,
  },
  {
    label: 'innerHTML write',
    pattern: /\binnerHTML\s*[:=](?!=)/,
    pinnedRuntimeExempt: true,
  },
  { label: 'outerHTML write', pattern: /\bouterHTML\s*[:=](?!=)/ },
  { label: 'insertAdjacentHTML call', pattern: /\binsertAdjacentHTML\s*\(/ },
  { label: 'sendBeacon call', pattern: /\bsendBeacon\b/ },
  { label: 'javascript URL', pattern: /\bjavascript\s*:/i },
  {
    label: 'quoted member access',
    pattern:
      /\[\s*['"`](?:fetch|eval|Function|constructor|call|bind|apply|location|write|sendBeacon|setTimeout|setInterval|import|open|assign|replace|href)['"`]\s*\]/i,
  },
  {
    label: 'unqualified write call',
    pattern: /(?<!\.)\bwrite(?:ln)?\s*\(/,
  },
  {
    label: 'remote module import',
    pattern: /\b(?:import|from)\s*['"]https?:\/\//i,
  },
  { label: 'window.open call', pattern: /\bwindow\s*\.\s*open\s*\(/ },
  { label: 'open call', pattern: /(?<!\.)\bopen\s*\(/ },
  { label: 'location assignment', pattern: /\blocation\s*=(?!=)/ },
  {
    label: 'location.href assignment',
    pattern: /\blocation\s*\.\s*href\s*=(?!=)/,
  },
  {
    label: 'location navigation call',
    pattern: /\blocation\s*\.\s*(?:assign|replace)\s*\(/,
  },
  {
    label: 'String.fromCharCode call',
    pattern: /\bString\s*\.\s*fromCharCode\s*\(/,
  },
  { label: 'atob call', pattern: /\batob\s*\(/ },
  { label: 'unescape call', pattern: /\bunescape\s*\(/ },
];

const ON_HANDLER_PATTERN = /^on[a-z]+$/i;
const JAVASCRIPT_URL_PATTERN = /^\s*javascript\s*:/i;
const DATA_URL_PATTERN = /^\s*data:/i;
const CSS_URL_PATTERN = /url\s*\(\s*['"]?\s*([^'")]+?)\s*['"]?\s*\)/gi;
const CSS_IMPORT_PATTERN = /@import\s+['"]([^'"]+)['"]/gi;
const CSS_COMMENT_PATTERN = /\/\*[\s\S]*?\*\//gu;
const CSS_HEX_ESCAPE_PATTERN = /\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?/gu;
const CSS_LITERAL_ESCAPE_PATTERN = /\\([\s\S])/gu;
const JS_ESCAPE_PATTERN =
  /\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/gu;
const JS_BLOCK_COMMENT_PATTERN = /\/\*[\s\S]*?\*\//gu;
const DATA_BLOCK_URL_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'http URL', pattern: /https?:\/\//i },
  { label: 'protocol-relative URL', pattern: /['"]\/\// },
];

function finding(code: string, message: string, path?: string): Finding {
  return path === undefined
    ? { code, severity: 'error', message }
    : { code, severity: 'error', path, message };
}

function isImageElement(localName: string): boolean {
  return localName === 'img' || localName === 'image';
}

function externalRefAllowed(
  localName: string,
  attribute: string,
  value: string,
): boolean {
  if (!DATA_URL_PATTERN.test(value)) {
    return false;
  }
  return (
    isImageElement(localName) &&
    (attribute === 'src' ||
      attribute === 'href' ||
      attribute === 'srcset' ||
      attribute === 'xlink:href')
  );
}

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/iu;

export function isCitationAnchor(element: Element): boolean {
  if (element.localName !== 'a') {
    return false;
  }
  if ((element.getAttribute('target') ?? '').trim() !== '_blank') {
    return false;
  }
  const rel = (element.getAttribute('rel') ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/u);
  return rel.includes('noopener') && rel.includes('noreferrer');
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

function decodeCssEscapes(css: string): string {
  return css
    .replace(CSS_HEX_ESCAPE_PATTERN, (_match, hex: string) => {
      const codePoint = parseInt(hex, 16);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';
    })
    .replace(CSS_LITERAL_ESCAPE_PATTERN, '$1');
}

function normalizeCss(css: string): string {
  return decodeCssEscapes(css.replace(CSS_COMMENT_PATTERN, ''));
}

function decodeJsEscapes(text: string): string {
  return text.replace(
    JS_ESCAPE_PATTERN,
    (
      _match: string,
      brace: string | undefined,
      short: string | undefined,
      hex: string | undefined,
    ) => {
      const code = Number.parseInt(brace ?? short ?? hex ?? '', 16);
      return Number.isFinite(code) && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    },
  );
}

function scriptScanVariants(text: string): string[] {
  const decoded = decodeJsEscapes(text);

  return [text, decoded, decoded.replace(JS_BLOCK_COMMENT_PATTERN, '')];
}

function scriptSinkLabels(text: string): string[] {
  const labels = new Set<string>();
  for (const variant of scriptScanVariants(text)) {
    const markIndex = variant.indexOf(PINNED_RUNTIME_MARK_LINE);
    const segments =
      markIndex < 0
        ? [{ content: variant, pinned: false }]
        : [
            { content: variant.slice(0, markIndex), pinned: false },
            { content: variant.slice(markIndex), pinned: true },
          ];
    for (const segment of segments) {
      for (const sink of INLINE_SCRIPT_SINK_PATTERNS) {
        if (segment.pinned && sink.pinnedRuntimeExempt === true) {
          continue;
        }
        if (sink.pattern.test(segment.content)) {
          labels.add(sink.label);
        }
      }
    }
  }
  return [...labels];
}

function dataBlockExternalUrlLabels(text: string): string[] {
  const candidates = [text.replace(/\\/gu, '')];
  try {
    candidates.push(JSON.stringify(JSON.parse(text)));
  } catch {
    /* Empty */
  }
  candidates.push(decodeJsEscapes(text).replace(/\\/gu, ''));
  const labels = new Set<string>();
  for (const candidate of candidates) {
    for (const entry of DATA_BLOCK_URL_PATTERNS) {
      if (entry.pattern.test(candidate)) {
        labels.add(entry.label);
      }
    }
  }

  return [...labels];
}

function isDataBlockScript(element: Element): boolean {
  const type = element.getAttribute('type');
  if (type === null || type.trim() === '') {
    return false;
  }
  return NON_EXECUTABLE_SCRIPT_TYPES.has(type.trim().toLowerCase());
}

function pathFor(element: Element, attribute?: string): string {
  const base = `${element.localName}${element.id === '' ? '' : `#${element.id}`}`;
  return attribute === undefined ? base : `${base}[${attribute}]`;
}

function collectElements(root: ParentNode): Element[] {
  const elements = Array.from(root.querySelectorAll('*'));
  for (const template of Array.from(root.querySelectorAll('template'))) {
    elements.push(...collectElements(template.content));
  }
  return elements;
}

function cssReferenceViolations(css: string): string[] {
  const violations: string[] = [];
  const normalized = normalizeCss(css);
  for (const match of normalized.matchAll(CSS_URL_PATTERN)) {
    const value = (match[1] ?? '').trim();
    if (value !== '' && !DATA_URL_PATTERN.test(value)) {
      violations.push(value);
    }
  }
  for (const match of normalized.matchAll(CSS_IMPORT_PATTERN)) {
    const value = (match[1] ?? '').trim();
    if (value !== '' && !DATA_URL_PATTERN.test(value)) {
      violations.push(value);
    }
  }
  return violations;
}

function metadataDifferences(
  embedded: EmbeddedMetadata,
  expected: EmbeddedMetadata,
): string[] {
  const fields = [
    'schema_version',
    'artifact_type',
    'generator',
    'generator_version',
    'payload_schema_version',
  ] as const;
  return fields.filter((field) => embedded[field] !== expected[field]);
}

function validateDocument(
  document: Document,
  expectedMetadata: EmbeddedMetadata,
): Finding[] {
  const findings: Finding[] = [];
  const elements = collectElements(document);
  const scripts = elements.filter((element) => element.localName === 'script');

  const metadataElement = document.querySelector(
    'script[type="application/json"][id="va-metadata"]',
  );
  if (metadataElement === null) {
    findings.push(
      finding(
        HTML_METADATA_MISSING,
        'embedded metadata element script#va-metadata is missing',
        'script#va-metadata',
      ),
    );
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(metadataElement.textContent);
    } catch {
      parsed = undefined;
    }
    if (parsed === undefined) {
      findings.push(
        finding(
          HTML_METADATA_MISSING,
          'embedded metadata is not valid JSON',
          pathFor(metadataElement),
        ),
      );
    } else {
      const embedded = parseEmbeddedMetadata(parsed);
      if (embedded === undefined) {
        findings.push(
          finding(
            HTML_METADATA_MISSING,
            'embedded metadata does not match the visual artifacts metadata schema',
            pathFor(metadataElement),
          ),
        );
      } else {
        const differences = metadataDifferences(embedded, expectedMetadata);
        if (differences.length > 0) {
          findings.push(
            finding(
              HTML_METADATA_MISMATCH,
              `embedded metadata does not match the expected metadata (fields: ${differences.join(', ')})`,
              pathFor(metadataElement),
            ),
          );
        }
      }
    }
  }

  const payloadElement = document.querySelector(
    'script[type="application/json"][id="va-payload"]',
  );
  if (payloadElement === null) {
    findings.push(
      finding(
        HTML_PAYLOAD_MISSING,
        'embedded payload element script#va-payload is missing',
        'script#va-payload',
      ),
    );
  } else {
    try {
      JSON.parse(payloadElement.textContent);
    } catch {
      findings.push(
        finding(
          HTML_PAYLOAD_MISSING,
          'embedded payload is not valid JSON',
          pathFor(payloadElement),
        ),
      );
    }
  }

  const cspMetas = Array.from(document.querySelectorAll('meta')).filter(
    (meta) =>
      (meta.getAttribute('http-equiv') ?? '').trim().toLowerCase() ===
      'content-security-policy',
  );
  if (cspMetas.length === 0) {
    findings.push(
      finding(
        HTML_CSP_MISMATCH,
        'missing Content-Security-Policy meta element',
        'meta[http-equiv]',
      ),
    );
  }
  for (const meta of cspMetas) {
    if (
      normalizeWhitespace(meta.getAttribute('content') ?? '') !== CANONICAL_CSP
    ) {
      findings.push(
        finding(
          HTML_CSP_MISMATCH,
          'Content-Security-Policy meta does not match the canonical CSP',
          pathFor(meta, 'content'),
        ),
      );
    }
    if (meta.closest('head') === null) {
      findings.push(
        finding(
          HTML_CSP_PLACEMENT,
          'Content-Security-Policy meta is only honored inside head',
          pathFor(meta),
        ),
      );
    }
  }

  for (const script of scripts) {
    if (script.hasAttribute('src')) {
      findings.push(
        finding(
          HTML_SCRIPT_EXTERNAL,
          'external script references are not allowed',
          pathFor(script, 'src'),
        ),
      );
    }
  }

  for (const element of elements) {
    if (RESTRICTED_ELEMENTS.has(element.localName)) {
      findings.push(
        finding(
          HTML_RESTRICTED_ELEMENT,
          `restricted element ${element.localName} is not allowed`,
          pathFor(element),
        ),
      );
    }
  }

  for (const element of elements) {
    if (element.localName === 'noscript') {
      findings.push(
        finding(
          HTML_NOSCRIPT,
          'noscript elements are not allowed: browser parsers treat the content as raw text, so it escapes validator inspection',
          pathFor(element),
        ),
      );
    }
  }

  for (const element of elements) {
    const localName = element.localName;
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (
        !EXTERNAL_REF_ATTRIBUTES.includes(
          name as (typeof EXTERNAL_REF_ATTRIBUTES)[number],
        )
      ) {
        continue;
      }
      if (localName === 'script' && name === 'src') {
        continue;
      }
      const value = attribute.value.trim();
      if (value === '' || JAVASCRIPT_URL_PATTERN.test(value)) {
        continue;
      }
      if (
        name === 'href' &&
        HTTP_URL_PATTERN.test(value) &&
        isCitationAnchor(element)
      ) {
        continue;
      }
      if (name === 'srcset' || name === 'imagesrcset') {
        const isDescriptor = /^\d+(?:\.\d+)?[wx]$/u;
        const hasExternalCandidate = value
          .split(/\s+/u)
          .map((token) => token.replace(/,+$/u, ''))
          .some(
            (token) =>
              token !== '' &&
              !isDescriptor.test(token) &&
              !externalRefAllowed(localName, name, token),
          );
        if (hasExternalCandidate) {
          findings.push(
            finding(
              HTML_EXTERNAL_REF,
              `external reference is not allowed in srcset: ${value}`,
              pathFor(element, attribute.name),
            ),
          );
        }
        continue;
      }
      if (!externalRefAllowed(localName, name, value)) {
        findings.push(
          finding(
            HTML_EXTERNAL_REF,
            `external reference is not allowed: ${value}`,
            pathFor(element, attribute.name),
          ),
        );
      }
    }
    if (
      (localName === 'animate' || localName === 'set') &&
      ANIMATION_HREF_TARGETS.has(
        (element.getAttribute('attributeName') ?? '').trim(),
      )
    ) {
      for (const name of ANIMATION_VALUE_ATTRIBUTES) {
        const value = (element.getAttribute(name) ?? '').trim();
        if (value === '' || JAVASCRIPT_URL_PATTERN.test(value)) {
          continue;
        }
        if (!externalRefAllowed(localName, name, value)) {
          findings.push(
            finding(
              HTML_EXTERNAL_REF,
              `external reference is not allowed in ${localName} ${name}: ${value}`,
              pathFor(element, name),
            ),
          );
        }
      }
    }
    if (localName === 'style') {
      for (const violation of cssReferenceViolations(element.textContent)) {
        findings.push(
          finding(
            HTML_EXTERNAL_REF,
            `external reference is not allowed in style: ${violation}`,
            pathFor(element),
          ),
        );
      }
    }
    for (const violation of cssReferenceViolations(
      element.getAttribute('style') ?? '',
    )) {
      findings.push(
        finding(
          HTML_EXTERNAL_REF,
          `external reference is not allowed in style attribute: ${violation}`,
          pathFor(element, 'style'),
        ),
      );
    }
  }

  for (const script of scripts) {
    const type = (script.getAttribute('type') ?? '').trim().toLowerCase();
    if (type !== SPECULATIONRULES_TYPE && type !== 'importmap') {
      continue;
    }
    for (const label of dataBlockExternalUrlLabels(script.textContent)) {
      findings.push(
        finding(
          HTML_DATA_BLOCK_URL,
          `${type} data block must not contain an external URL (${label})`,
          pathFor(script),
        ),
      );
    }
  }

  for (const script of scripts) {
    if (isDataBlockScript(script)) {
      continue;
    }
    for (const label of scriptSinkLabels(script.textContent)) {
      findings.push(
        finding(
          HTML_SINK,
          `inline script uses a restricted browser API (${label})`,
          pathFor(script),
        ),
      );
    }
  }

  for (const meta of Array.from(document.querySelectorAll('meta'))) {
    if (
      (meta.getAttribute('http-equiv') ?? '').trim().toLowerCase() === 'refresh'
    ) {
      findings.push(
        finding(
          HTML_SINK,
          'meta refresh is not allowed',
          pathFor(meta, 'http-equiv'),
        ),
      );
    }
  }

  for (const element of elements) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (ON_HANDLER_PATTERN.test(name)) {
        findings.push(
          finding(
            HTML_SINK,
            `inline event handler attribute is not allowed: ${attribute.name}`,
            pathFor(element, attribute.name),
          ),
        );
        continue;
      }
      if (JAVASCRIPT_URL_PATTERN.test(attribute.value)) {
        findings.push(
          finding(
            HTML_SINK,
            `javascript URL is not allowed: ${attribute.value.trim()}`,
            pathFor(element, attribute.name),
          ),
        );
      }
    }
  }

  return findings;
}

export const htmlOutputValidator: OutputValidator = {
  formatId: 'html',
  validate(
    output: RenderedOutput,
    expectedMetadata: EmbeddedMetadata,
  ): Finding[] {
    const dom = new JSDOM(new TextDecoder().decode(output.bytes));
    return validateDocument(dom.window.document, expectedMetadata);
  },
};

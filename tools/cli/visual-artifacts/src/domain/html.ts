export const CANONICAL_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

export const PINNED_RUNTIME_MARK_LINE = '// va-pinned-runtime';

export function escapeHtmlText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
}

export function escapeHtmlAttr(text: string): string {
  return escapeHtmlText(text)
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isHttpUrl(ref: string): boolean {
  return /^https?:\/\/\S+$/iu.test(ref);
}

export function citationAnchorHtml(kind: string, ref: string): string {
  const text = escapeHtmlText(ref);
  if (kind !== 'url' || !isHttpUrl(ref)) {
    return `<code>${text}</code>`;
  }
  return `<a class="va-cite-link" href="${escapeHtmlAttr(ref)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
}

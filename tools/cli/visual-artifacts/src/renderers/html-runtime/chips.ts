export const CHIPS_RUNTIME_JS = `VA.chip = function (label, tone) {
  var classes = tone === undefined ? 'va-chip' : 'va-chip va-chip-' + tone;
  return VA.el('span', classes, label);
};
VA.provenanceGlyphs = { verified: '●', derived: '◐', authored: '○' };
VA.provenanceDescriptions = {
  verified: 'read directly from git or gh',
  derived: 'computed from verified facts',
  authored: 'written by the reviewing agent'
};
VA.provenanceChip = function (provenance) {
  var kind = provenance === undefined || provenance === null ? 'verified' : provenance.kind;
  var glyphText = VA.provenanceGlyphs[kind];
  var description = VA.provenanceDescriptions[kind];
  var chip = VA.el('span', 'va-chip va-prov va-prov-' + kind);
  var glyph = VA.el('span', 'va-prov-glyph', glyphText === undefined ? '○' : glyphText);
  glyph.setAttribute('aria-hidden', 'true');
  chip.appendChild(glyph);
  chip.appendChild(VA.el('span', 'va-prov-label', kind));
  chip.setAttribute('title', description === undefined ? '' : description);
  return chip;
};`;
